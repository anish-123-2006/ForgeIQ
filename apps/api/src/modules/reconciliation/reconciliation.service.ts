import { pool } from '../../db/index.js';
const httpError = (message: string, status = 400) => Object.assign(new Error(message), { status });
type ReconciliationLine = { checkType: string; subjectType: string; subjectId?: string|null; subjectLabel: string; expected: number; actual: number; unit: string; evidence?: Record<string, unknown>; tolerance?: number };

function classify(line: ReconciliationLine) {
  const difference = line.actual - line.expected;
  const tolerance = line.tolerance ?? 0.000001;
  return { ...line, difference, status: Math.abs(difference) <= tolerance ? 'matched' : 'variance' };
}

export async function runReconciliation(actorUserId: string, periodFrom?: string, periodTo?: string) {
  if (periodFrom && periodTo && periodFrom > periodTo) throw httpError('Period start must not be after period end.');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
    const lines: ReturnType<typeof classify>[] = [];
    // Purchase receipt -> stock movement completeness, by receipt line.
    const receipts = await client.query(`SELECT grl.id,grl.inventory_item_id,i.name AS item_name,grl.base_quantity::text AS expected,
      COALESCE((SELECT SUM(sm.quantity_base) FROM stock_movements sm WHERE sm.source_type='goods_receipt' AND sm.source_line_id=grl.id::text),0)::text AS actual,
      u.code AS unit,gr.receipt_number
      FROM goods_receipt_lines grl JOIN goods_receipts gr ON gr.id=grl.goods_receipt_id
      JOIN inventory_items i ON i.id=grl.inventory_item_id JOIN units u ON u.id=i.base_unit_id
      WHERE gr.status='posted' AND ($1::date IS NULL OR gr.posted_at::date >= $1::date) AND ($2::date IS NULL OR gr.posted_at::date <= $2::date)`, [periodFrom ?? null, periodTo ?? null]);
    for (const row of receipts.rows) lines.push(classify({ checkType:'purchase_receipt_stock',subjectType:'goods_receipt_line',subjectId:row.id,
      subjectLabel:`${row.receipt_number} · ${row.item_name}`,expected:Number(row.expected),actual:Number(row.actual),unit:row.unit,evidence:{receiptNumber:row.receipt_number,itemId:row.inventory_item_id} }));

    // Production input and output effects are reconciled net of any compensating reversal.
    // A reversed run should have a net ledger effect of zero, not appear as a fresh issue/output.
    const production = await client.query(`SELECT l.id,l.inventory_item_id,i.name AS item_name,l.actual_base_quantity::text AS quantity,
      u.code AS unit,r.run_number,r.status,
      CASE WHEN r.status='reversed' THEN 0 ELSE -l.actual_base_quantity END::text AS expected,
      (COALESCE((SELECT SUM(sm.quantity_base) FROM stock_movements sm
        WHERE sm.source_type='production_run' AND sm.source_id=r.id::text AND sm.source_line_id=l.id::text
          AND sm.movement_type='production_issue'),0)
       + COALESCE((SELECT SUM(rv.quantity_base) FROM stock_movements rv
        WHERE rv.source_type='production_run_reversal' AND rv.source_id=r.id::text
          AND rv.source_line_id IN (SELECT original.id::text FROM stock_movements original
            WHERE original.source_type='production_run' AND original.source_id=r.id::text
              AND original.source_line_id=l.id::text AND original.movement_type='production_issue')),0))::text AS movement
      FROM production_run_lines l JOIN production_runs r ON r.id=l.production_run_id JOIN inventory_items i ON i.id=l.inventory_item_id
      JOIN units u ON u.id=i.base_unit_id WHERE r.status IN ('posted','reversed')
      AND ($1::date IS NULL OR r.posted_at::date >= $1::date) AND ($2::date IS NULL OR r.posted_at::date <= $2::date)`, [periodFrom ?? null, periodTo ?? null]);
    for (const row of production.rows) lines.push(classify({ checkType:'production_issue_ledger',subjectType:'production_run_line',subjectId:row.id,
      subjectLabel:`${row.run_number} · ${row.item_name}`,expected:Number(row.expected),actual:Number(row.movement),unit:row.unit,
      evidence:{runNumber:row.run_number,runStatus:row.status,itemId:row.inventory_item_id} }));

    const productionOutput = await client.query(`SELECT r.id,r.run_number,r.status,r.good_output::text AS good_output,
      pv.name AS product_name,i.id AS inventory_item_id,u.code AS unit,
      CASE WHEN r.status='reversed' THEN 0 ELSE r.good_output END::text AS expected,
      (COALESCE((SELECT SUM(sm.quantity_base) FROM stock_movements sm
        WHERE sm.source_type='production_run' AND sm.source_id=r.id::text AND sm.source_line_id='output'
          AND sm.movement_type='production_output'),0)
       + COALESCE((SELECT SUM(rv.quantity_base) FROM stock_movements rv
        WHERE rv.source_type='production_run_reversal' AND rv.source_id=r.id::text
          AND rv.source_line_id IN (SELECT original.id::text FROM stock_movements original
            WHERE original.source_type='production_run' AND original.source_id=r.id::text
              AND original.source_line_id='output' AND original.movement_type='production_output')),0))::text AS movement
      FROM production_runs r JOIN product_variants pv ON pv.id=r.product_variant_id
      JOIN inventory_items i ON i.id=pv.inventory_item_id JOIN units u ON u.id=i.base_unit_id
      WHERE r.status IN ('posted','reversed')
      AND ($1::date IS NULL OR r.posted_at::date >= $1::date) AND ($2::date IS NULL OR r.posted_at::date <= $2::date)`, [periodFrom ?? null, periodTo ?? null]);
    for (const row of productionOutput.rows) lines.push(classify({ checkType:'production_output_ledger',subjectType:'production_run',subjectId:row.id,
      subjectLabel:`${row.run_number} · ${row.product_name} output`,expected:Number(row.expected),actual:Number(row.movement),unit:row.unit,
      evidence:{runNumber:row.run_number,runStatus:row.status,itemId:row.inventory_item_id,goodOutput:Number(row.good_output)} }));

    // Dispatch line -> outbound stock movement.
    const dispatch = await client.query(`SELECT dl.id,dl.inventory_item_id,i.name AS item_name,dl.quantity_base::text AS expected,u.code AS unit,d.dispatch_number,
      COALESCE((SELECT SUM(sm.quantity_base) FROM stock_movements sm WHERE sm.source_type='dispatch' AND sm.source_id=d.id::text AND sm.source_line_id=dl.id::text),0)::text AS actual
      FROM dispatch_lines dl JOIN dispatches d ON d.id=dl.dispatch_id JOIN inventory_items i ON i.id=dl.inventory_item_id
      JOIN units u ON u.id=dl.base_unit_id WHERE ($1::date IS NULL OR d.dispatched_at::date >= $1::date) AND ($2::date IS NULL OR d.dispatched_at::date <= $2::date)`, [periodFrom ?? null, periodTo ?? null]);
    for (const row of dispatch.rows) lines.push(classify({ checkType:'dispatch_stock_issue',subjectType:'dispatch_line',subjectId:row.id,
      subjectLabel:`${row.dispatch_number} · ${row.item_name}`,expected:-Number(row.expected),actual:Number(row.actual),unit:row.unit,evidence:{dispatchNumber:row.dispatch_number,itemId:row.inventory_item_id} }));

    // Invoice arithmetic: the sum of stored tax components must equal the immutable total.
    const invoices = await client.query(`SELECT id,invoice_number,taxable_paise,cgst_paise,sgst_paise,igst_paise,total_paise
      FROM invoices WHERE ($1::date IS NULL OR invoice_date >= $1::date) AND ($2::date IS NULL OR invoice_date <= $2::date)`, [periodFrom ?? null, periodTo ?? null]);
    for (const row of invoices.rows) lines.push(classify({ checkType:'invoice_tax_total',subjectType:'invoice',subjectId:row.id,subjectLabel:row.invoice_number,
      expected:Number(row.taxable_paise)+Number(row.cgst_paise)+Number(row.sgst_paise)+Number(row.igst_paise),actual:Number(row.total_paise),unit:'paise',
      evidence:{taxablePaise:Number(row.taxable_paise),cgstPaise:Number(row.cgst_paise),sgstPaise:Number(row.sgst_paise),igstPaise:Number(row.igst_paise)} }));

    // Payment receipt reconciliation: receipt = allocations + unapplied balance.
    const payments = await client.query(`SELECT p.id,p.payment_number,p.amount_paise,
      COALESCE(SUM(pa.amount_paise),0)::bigint AS allocated
      FROM payments p LEFT JOIN payment_allocations pa ON pa.payment_id=p.id LEFT JOIN payment_reversals pr ON pr.payment_id=p.id
      WHERE pr.id IS NULL AND ($1::date IS NULL OR p.payment_date >= $1::date) AND ($2::date IS NULL OR p.payment_date <= $2::date)
      GROUP BY p.id,p.payment_number,p.amount_paise`, [periodFrom ?? null, periodTo ?? null]);
    for (const row of payments.rows) lines.push(classify({ checkType:'payment_allocation_total',subjectType:'payment',subjectId:row.id,subjectLabel:row.payment_number,
      expected:Number(row.amount_paise),actual:Number(row.allocated)+Math.max(0,Number(row.amount_paise)-Number(row.allocated)),unit:'paise',
      evidence:{receiptPaise:Number(row.amount_paise),allocatedPaise:Number(row.allocated),unappliedPaise:Math.max(0,Number(row.amount_paise)-Number(row.allocated)),overAllocatedPaise:Math.max(0,Number(row.allocated)-Number(row.amount_paise))} }));

    // Inventory availability check: active reservations must never exceed posted on-hand quantity.
    const inventory = await client.query(`SELECT i.id,i.name,u.code AS unit,COALESCE(m.on_hand,0)::text AS on_hand,COALESCE(r.reserved,0)::text AS reserved
      FROM inventory_items i JOIN units u ON u.id=i.base_unit_id
      LEFT JOIN (SELECT inventory_item_id,SUM(quantity_base) on_hand FROM stock_movements GROUP BY inventory_item_id) m ON m.inventory_item_id=i.id
      LEFT JOIN (SELECT inventory_item_id,SUM(quantity_base) reserved FROM stock_reservations WHERE status='active' GROUP BY inventory_item_id) r ON r.inventory_item_id=i.id
      WHERE i.is_active=true`);
    for (const row of inventory.rows) lines.push(classify({ checkType:'reservation_availability',subjectType:'inventory_item',subjectId:row.id,
      subjectLabel:row.name,expected:Number(row.reserved),actual:Math.min(Number(row.reserved),Number(row.on_hand)),unit:row.unit,
      evidence:{onHand:Number(row.on_hand),reserved:Number(row.reserved),available:Number(row.on_hand)-Number(row.reserved)} }));

    const matched = lines.filter((line) => line.status === 'matched').length;
    const variances = lines.length - matched;
    const seq = await client.query("SELECT nextval('forgeiq_reconciliation_number_seq') AS n");
    const runNumber = `REC-${new Date().getFullYear()}-${String(seq.rows[0].n).padStart(5,'0')}`;
    const summary = { generatedLines: lines.length, matchedLines: matched, varianceLines: variances,
      checks: [...new Set(lines.map((line) => line.checkType))] };
    const run = await client.query(`INSERT INTO reconciliation_runs(run_number,period_from,period_to,status,total_lines,matched_lines,variance_lines,summary,created_by)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9) RETURNING id,run_number AS "runNumber",status,created_at AS "createdAt"`,
    [runNumber,periodFrom ?? null,periodTo ?? null,variances?'completed_with_variances':'completed',lines.length,matched,variances,JSON.stringify(summary),actorUserId]);
    for (const line of lines) {
      await client.query(`INSERT INTO reconciliation_lines(reconciliation_run_id,check_type,subject_type,subject_id,subject_label,expected_value,actual_value,difference_value,value_unit,status,evidence)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb)`,
      [run.rows[0].id,line.checkType,line.subjectType,line.subjectId,line.subjectLabel,line.expected,line.actual,line.difference,line.unit,line.status,JSON.stringify(line.evidence ?? {})]);
    }
    await client.query(`INSERT INTO audit_events(actor_user_id,action,target_type,target_id,metadata)
      VALUES($1,'audit.reconciliation_run_created','reconciliation_run',$2,$3::jsonb)`,
    [actorUserId,run.rows[0].id,JSON.stringify({runNumber,periodFrom:periodFrom??null,periodTo:periodTo??null,...summary})]);
    await client.query('COMMIT');
    return { ...run.rows[0], summary, lines };
  } catch (error) { await client.query('ROLLBACK'); throw error; }
  finally { client.release(); }
}

export async function listReconciliationRuns() {
  const result = await pool.query(`SELECT r.id,r.run_number AS "runNumber",r.period_from AS "periodFrom",r.period_to AS "periodTo",r.status,
    r.total_lines AS "totalLines",r.matched_lines AS "matchedLines",r.variance_lines AS "varianceLines",r.summary,r.created_at AS "createdAt",u.full_name AS "createdBy"
    FROM reconciliation_runs r LEFT JOIN users u ON u.id=r.created_by ORDER BY r.created_at DESC LIMIT 100`);
  return result.rows;
}

export async function getReconciliationRun(runId: string) {
  const run = await pool.query(`SELECT id,run_number AS "runNumber",period_from AS "periodFrom",period_to AS "periodTo",status,
    total_lines AS "totalLines",matched_lines AS "matchedLines",variance_lines AS "varianceLines",summary,created_at AS "createdAt"
    FROM reconciliation_runs WHERE id=$1`, [runId]);
  if (!run.rowCount) throw httpError('Reconciliation run not found.', 404);
  const lines = await pool.query(`SELECT id,check_type AS "checkType",subject_type AS "subjectType",subject_id AS "subjectId",subject_label AS "subjectLabel",
    expected_value::text AS expected,actual_value::text AS actual,difference_value::text AS difference,value_unit AS unit,status,evidence
    FROM reconciliation_lines WHERE reconciliation_run_id=$1 ORDER BY status DESC,check_type,subject_label`, [runId]);
  return { ...run.rows[0], lines: lines.rows };
}
