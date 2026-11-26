import { pool } from '../../db/index.js';
import { fifoIssueCost, lastPurchaseRate, movingAverageRate, type LedgerCostEvent } from './costing.rules.js';

const httpError = (message: string, status = 400) => Object.assign(new Error(message), { status });
export interface OverheadInput { code: string; description: string; amountPaise: number }

async function valueConsumption(client: any, itemId: string, quantity: number, runId: string, postedAt: string, method: string) {
  const item = await client.query('SELECT id,name,base_unit_id,standard_cost_paise FROM inventory_items WHERE id=$1', [itemId]);
  if (!item.rows[0]) throw httpError('A production cost line references a missing inventory item.', 409);
  const history = await client.query(`SELECT sm.quantity_base::text AS quantity,
      CASE WHEN grl.unit_rate_paise IS NOT NULL
        THEN grl.unit_rate_paise::numeric * grl.received_quantity / NULLIF(grl.base_quantity,0)
        ELSE i.standard_cost_paise END AS rate_paise,
      sm.movement_type AS movement_type,sm.source_type AS source_type,sm.source_id AS source_id,sm.created_at AS created_at
    FROM stock_movements sm JOIN inventory_items i ON i.id=sm.inventory_item_id
    LEFT JOIN goods_receipt_lines grl ON sm.source_type='goods_receipt' AND grl.id::text=sm.source_line_id
    WHERE sm.inventory_item_id=$1 AND sm.created_at <= $2::timestamptz
      AND NOT (sm.source_type='production_run' AND sm.source_id=$3)
    ORDER BY sm.ledger_sequence`, [itemId, postedAt, runId]);
  const events: LedgerCostEvent[] = history.rows.map((row: any) => ({
    quantity: Number(row.quantity),
    ratePaise: row.rate_paise === null ? null : Number(row.rate_paise),
  }));
  const available = events.reduce((sum, event) => sum + event.quantity, 0);
  if (available + 0.000001 < quantity) throw httpError(`Not enough valued inventory for ${item.rows[0].name}; costed issue is ${quantity}, pre-run balance is ${available}.`, 409);

  let rate = 0;
  let amount = 0;
  if (method === 'weighted_average') {
    // Keep fractional paise in the valuation rate (e.g. 4312.5 paise/kg).
    // Round only the extended line amount so weighted-average costing is not biased.
    rate = movingAverageRate(events);
    amount = Math.round(quantity * rate);
  } else if (method === 'fifo') {
    const fifo = fifoIssueCost(events, quantity);
    amount = fifo.amountPaise;
    rate = fifo.unitRatePaise;
  } else if (method === 'last_purchase_price') {
    rate = lastPurchaseRate(events);
    amount = Math.round(quantity * rate);
  } else {
    throw httpError(`Unsupported costing method: ${method}.`, 409);
  }
  if (!Number.isSafeInteger(amount) || amount < 0) throw httpError('Calculated production cost exceeds the supported integer-paise range.', 409);
  return { item: item.rows[0], ratePaise: rate, amountPaise: amount, evidence: { method, priorMovementCount: history.rowCount, priorBalance: available } };
}

export async function calculateProductionCost(actorUserId: string, runId: string, overheads: OverheadInput[]) {
  const seenCodes = new Set<string>();
  let overheadTotal = 0;
  for (const overhead of overheads) {
    const code = overhead.code.trim().toLowerCase();
    if (!/^[a-z0-9_-]{2,32}$/.test(code)) throw httpError('Overhead code must use 2–32 letters, numbers, underscores or hyphens.');
    if (seenCodes.has(code)) throw httpError('Overhead codes must be unique within a production cost.');
    seenCodes.add(code);
    if (!Number.isSafeInteger(overhead.amountPaise) || overhead.amountPaise < 0) throw httpError(`Overhead ${code} must be a non-negative integer number of paise.`);
    overheadTotal += overhead.amountPaise;
  }
  if (!Number.isSafeInteger(overheadTotal)) throw httpError('Overhead total exceeds the supported integer-paise range.');

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const run = await client.query(`SELECT r.id,r.run_number,r.status,r.good_output::text AS good_output,r.posted_at,
      r.product_variant_id,pv.selling_price_paise
      FROM production_runs r JOIN product_variants pv ON pv.id=r.product_variant_id WHERE r.id=$1 FOR UPDATE OF r`, [runId]);
    if (!run.rows[0]) throw httpError('Production run not found.', 404);
    if (run.rows[0].status !== 'posted') throw httpError('Costing is available only for a posted production run.', 409);
    const existing = await client.query('SELECT id FROM production_costs WHERE production_run_id=$1', [runId]);
    if (existing.rowCount) throw httpError('A cost snapshot already exists for this production run. Cost snapshots are immutable.', 409);
    const settings = await client.query('SELECT costing_method FROM factory_settings WHERE id=1');
    const method = String(settings.rows[0]?.costing_method ?? 'weighted_average');
    const lines = await client.query(`SELECT l.id,l.inventory_item_id,l.actual_base_quantity::text AS quantity,l.component_type,
      i.name,i.base_unit_id,u.code AS unit_code
      FROM production_run_lines l JOIN inventory_items i ON i.id=l.inventory_item_id JOIN units u ON u.id=i.base_unit_id
      WHERE l.production_run_id=$1 ORDER BY l.inventory_item_id`, [runId]);
    if (!lines.rowCount) throw httpError('Production run has no consumption lines.', 409);
    const output = Number(run.rows[0].good_output);
    if (!Number.isFinite(output) || output <= 0) throw httpError('A positive good output is required to calculate unit cost.', 409);

    let materialTotal = 0;
    let packagingTotal = 0;
    const costLines: Array<{ kind: string; itemId: string | null; description: string; quantity: number | null; unitId: string | null; rate: number | null; amount: number; evidence: Record<string, unknown> }> = [];
    for (const line of lines.rows) {
      const quantity = Number(line.quantity);
      const valuation = await valueConsumption(client, line.inventory_item_id, quantity, runId, run.rows[0].posted_at, method);
      if (line.component_type === 'packaging') packagingTotal += valuation.amountPaise;
      else materialTotal += valuation.amountPaise;
      costLines.push({ kind: line.component_type === 'packaging' ? 'packaging' : 'material', itemId: line.inventory_item_id,
        description: line.name, quantity, unitId: line.base_unit_id, rate: valuation.ratePaise, amount: valuation.amountPaise, evidence: valuation.evidence });
    }
    for (const overhead of overheads) {
      costLines.push({ kind: 'overhead', itemId: null, description: overhead.description.trim() || overhead.code, quantity: null,
        unitId: null, rate: null, amount: overhead.amountPaise, evidence: { code: overhead.code.trim().toLowerCase() } });
    }
    const total = materialTotal + packagingTotal + overheadTotal;
    if (![materialTotal, packagingTotal, total].every(Number.isSafeInteger)) throw httpError('Production cost total exceeds the supported integer-paise range.', 409);
    const unitCost = total / output;
    const snapshot = { method, outputQuantity: output, materialCostPaise: materialTotal, packagingCostPaise: packagingTotal,
      overheadCostPaise: overheadTotal, totalCostPaise: total, costPerOutputPaise: unitCost,
      sellingPricePaise: Number(run.rows[0].selling_price_paise), lines: costLines };
    const cost = await client.query(`INSERT INTO production_costs(production_run_id,valuation_method,output_quantity,material_cost_paise,packaging_cost_paise,
      overhead_cost_paise,total_cost_paise,cost_per_output_paise,selling_price_paise,calculation_snapshot,created_by)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11)
      RETURNING id,production_run_id AS "productionRunId",valuation_method AS "valuationMethod",output_quantity AS "outputQuantity",
      material_cost_paise AS "materialCostPaise",packaging_cost_paise AS "packagingCostPaise",overhead_cost_paise AS "overheadCostPaise",
      total_cost_paise AS "totalCostPaise",cost_per_output_paise AS "costPerOutputPaise",selling_price_paise AS "sellingPricePaise",created_at AS "createdAt"`,
    [runId, method, output, materialTotal, packagingTotal, overheadTotal, total, unitCost, run.rows[0].selling_price_paise, JSON.stringify(snapshot), actorUserId]);
    for (const line of costLines) {
      await client.query(`INSERT INTO production_cost_lines(production_cost_id,line_kind,inventory_item_id,description,quantity_base,base_unit_id,unit_rate_paise,amount_paise,valuation_method,evidence)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb)`,
      [cost.rows[0].id, line.kind, line.itemId, line.description, line.quantity, line.unitId, line.rate, line.amount, line.kind === 'overhead' ? null : method, JSON.stringify(line.evidence)]);
    }
    await client.query(`INSERT INTO audit_events(actor_user_id,action,target_type,target_id,metadata)
      VALUES($1,'costing.production_cost_created','production_cost',$2,$3::jsonb)`,
    [actorUserId, cost.rows[0].id, JSON.stringify({ runId, runNumber: run.rows[0].run_number, method, totalCostPaise: total, costPerOutputPaise: unitCost })]);
    await client.query('COMMIT');
    return { ...cost.rows[0], lines: costLines };
  } catch (error) { await client.query('ROLLBACK'); throw error; }
  finally { client.release(); }
}

export async function listProductionCosts() {
  const result = await pool.query(`SELECT c.id,c.production_run_id AS "productionRunId",r.run_number AS "runNumber",pv.name AS "productName",
    c.valuation_method AS "valuationMethod",c.output_quantity::text AS "outputQuantity",c.material_cost_paise AS "materialCostPaise",
    c.packaging_cost_paise AS "packagingCostPaise",c.overhead_cost_paise AS "overheadCostPaise",c.total_cost_paise AS "totalCostPaise",
    c.cost_per_output_paise::text AS "costPerOutputPaise",c.selling_price_paise AS "sellingPricePaise",c.created_at AS "createdAt",
    COALESCE(json_agg(json_build_object('kind',l.line_kind,'itemId',l.inventory_item_id,'description',l.description,'quantity',l.quantity_base::text,
      'unitRatePaise',l.unit_rate_paise,'amountPaise',l.amount_paise,'evidence',l.evidence) ORDER BY l.created_at)
      FILTER(WHERE l.id IS NOT NULL),'[]'::json) AS lines
    FROM production_costs c JOIN production_runs r ON r.id=c.production_run_id JOIN product_variants pv ON pv.id=r.product_variant_id
    LEFT JOIN production_cost_lines l ON l.production_cost_id=c.id
    GROUP BY c.id,r.run_number,pv.name ORDER BY c.created_at DESC LIMIT 250`);
  return result.rows;
}

export async function getProductionCost(runId: string) {
  const result = await pool.query(`SELECT c.id,c.production_run_id AS "productionRunId",r.run_number AS "runNumber",c.valuation_method AS "valuationMethod",
    c.output_quantity::text AS "outputQuantity",c.material_cost_paise AS "materialCostPaise",c.packaging_cost_paise AS "packagingCostPaise",
    c.overhead_cost_paise AS "overheadCostPaise",c.total_cost_paise AS "totalCostPaise",c.cost_per_output_paise::text AS "costPerOutputPaise",
    c.selling_price_paise AS "sellingPricePaise",c.calculation_snapshot AS snapshot,c.created_at AS "createdAt",
    COALESCE(json_agg(json_build_object('kind',l.line_kind,'itemId',l.inventory_item_id,'description',l.description,'quantity',l.quantity_base::text,
      'unitRatePaise',l.unit_rate_paise,'amountPaise',l.amount_paise,'evidence',l.evidence) ORDER BY l.created_at)
      FILTER(WHERE l.id IS NOT NULL),'[]'::json) AS lines
    FROM production_costs c JOIN production_runs r ON r.id=c.production_run_id LEFT JOIN production_cost_lines l ON l.production_cost_id=c.id
    WHERE c.production_run_id=$1 GROUP BY c.id,r.run_number`, [runId]);
  if (!result.rowCount) throw httpError('Cost snapshot not found.', 404);
  return result.rows[0];
}
