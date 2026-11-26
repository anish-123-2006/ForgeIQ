import { pool } from '../../db/index.js';
import { convertQuantity } from '../units/units.service.js';
import { calculatePlanQuantities } from './planning.rules.js';

const httpError = (message: string, status = 400) => Object.assign(new Error(message), { status });
type JsonRow = Record<string, unknown>;

export async function createProductionPlan(actorUserId: string, input: { requiredBy?: string; includeSubmittedDemand: boolean }) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ');

    // Demand is grouped by product variant. Approved orders may already have
    // reservations; those quantities are counted as covered, not demanded twice.
    const demandResult = await client.query(`
      SELECT l.product_variant_id AS "productVariantId",l.inventory_item_id AS "inventoryItemId",
        pv.code AS "productCode",pv.name AS "productName",pv.pack_weight_g AS "packWeightG",
        COALESCE(SUM(l.quantity_base) FILTER (WHERE o.status='approved'),0)::text AS "approvedDemand",
        COALESCE(SUM(l.quantity_base) FILTER (WHERE o.status='submitted'),0)::text AS "submittedDemand",
        COALESCE(SUM(sr.quantity_base) FILTER (WHERE o.status='approved' AND sr.status='active'),0)::text AS "reservedForDemand",
        COALESCE(json_agg(DISTINCT o.id) FILTER (WHERE o.status='approved'),'[]'::json) AS "approvedOrderIds",
        COALESCE(json_agg(DISTINCT o.id) FILTER (WHERE o.status='submitted'),'[]'::json) AS "submittedOrderIds"
      FROM sales_orders o
      JOIN sales_order_lines l ON l.order_id=o.id
      JOIN product_variants pv ON pv.id=l.product_variant_id
      LEFT JOIN stock_reservations sr ON sr.order_line_id=l.id AND sr.status='active'
      WHERE o.status IN ('approved','submitted') AND pv.is_active=true
        AND ($1::date IS NULL OR o.required_by IS NULL OR o.required_by <= $1::date)
      GROUP BY l.product_variant_id,l.inventory_item_id,pv.code,pv.name,pv.pack_weight_g
      ORDER BY pv.name`, [input.requiredBy ?? null]);

    const planLines: Array<{
      productVariantId: string; inventoryItemId: string; bomVersionId: string | null;
      approvedDemand: number; submittedDemand: number; includedDemand: number; reservedForDemand: number;
      onHand: number; totalReserved: number; available: number; uncoveredDemand: number; net: number;
      batches: number; outputPerBatch: number | null; surplus: number; status: string;
      materials: JsonRow[]; orderIds: string[];
      productCode: string; productName: string; packWeightG: number;
    }> = [];

    for (const demand of demandResult.rows) {
      const approvedDemand = Number(demand.approvedDemand);
      const submittedDemand = Number(demand.submittedDemand);
      const reservedForDemand = Number(demand.reservedForDemand);
      const [stock, activeBom] = await Promise.all([
        client.query(`SELECT COALESCE((SELECT SUM(quantity_base) FROM stock_movements WHERE inventory_item_id=$1),0)::text AS "onHand",
          COALESCE((SELECT SUM(quantity_base) FROM stock_reservations WHERE inventory_item_id=$1 AND status='active'),0)::text AS reserved`, [demand.inventoryItemId]),
        client.query(`SELECT v.id,v.expected_good_output::text AS "expectedGoodOutput",v.batch_quantity::text AS "batchQuantity",v.version_no AS "versionNo",
          h.code AS "bomCode" FROM bom_headers h JOIN bom_versions v ON v.bom_header_id=h.id
          WHERE h.product_variant_id=$1 AND h.is_active=true AND v.status='active'
          ORDER BY v.effective_from DESC NULLS LAST,v.version_no DESC LIMIT 1`, [demand.productVariantId]),
      ]);
      const onHand = Number(stock.rows[0].onHand);
      const totalReserved = Number(stock.rows[0].reserved);
      const activeBomRow = activeBom.rows[0] ?? null;
      // The shared rule is exercised by unit tests and used here for the plan snapshot.
      const quantityPlan = calculatePlanQuantities({ approvedDemand, submittedDemand, includeSubmittedDemand: input.includeSubmittedDemand,
        reservedForDemand, onHand, totalReserved, expectedGoodOutputPerBatch: activeBomRow ? Number(activeBomRow.expectedGoodOutput) : 1 });
      const { includedDemand, available, uncoveredDemand } = quantityPlan;
      const net = quantityPlan.netProductionQuantity;
      const orderIds = [...new Set([
        ...(Array.isArray(demand.approvedOrderIds) ? demand.approvedOrderIds : []),
        ...(input.includeSubmittedDemand && Array.isArray(demand.submittedOrderIds) ? demand.submittedOrderIds : []),
      ].map(String))];

      if (net <= 0) {
        planLines.push({ productVariantId: demand.productVariantId, inventoryItemId: demand.inventoryItemId, bomVersionId: activeBom.rows[0]?.id ?? null,
          approvedDemand, submittedDemand, includedDemand, reservedForDemand, onHand, totalReserved, available, uncoveredDemand, net,
          batches: 0, outputPerBatch: activeBom.rows[0] ? Number(activeBom.rows[0].expectedGoodOutput) : null, surplus: 0,
          status: 'ready', materials: [], orderIds,
          productCode: demand.productCode, productName: demand.productName, packWeightG: Number(demand.packWeightG) });
        continue;
      }

      if (!activeBom.rows[0]) {
        planLines.push({ productVariantId: demand.productVariantId, inventoryItemId: demand.inventoryItemId, bomVersionId: null,
          approvedDemand, submittedDemand, includedDemand, reservedForDemand, onHand, totalReserved, available, uncoveredDemand, net,
          batches: 0, outputPerBatch: null, surplus: 0, status: 'no_active_bom', materials: [], orderIds,
          productCode: demand.productCode, productName: demand.productName, packWeightG: Number(demand.packWeightG) });
        continue;
      }

      const bom = activeBom.rows[0];
      const outputPerBatch = Number(bom.expectedGoodOutput);
      if (!(outputPerBatch > 0)) throw httpError(`Active BOM ${bom.bomCode} has an invalid expected output.`, 409);
      const batches = quantityPlan.recommendedBatches;
      const surplus = quantityPlan.expectedSurplus;
      const components = await client.query(`SELECT c.inventory_item_id AS "inventoryItemId",i.code AS "itemCode",i.name AS "itemName",
        c.quantity::text AS quantity,c.unit_id AS "unitId",u.code AS "unitCode",i.base_unit_id AS "baseUnitId",bu.code AS "baseUnitCode",
        c.component_type AS "componentType",
        COALESCE((SELECT SUM(sm.quantity_base) FROM stock_movements sm WHERE sm.inventory_item_id=i.id),0)::text AS "onHand",
        COALESCE((SELECT SUM(sr.quantity_base) FROM stock_reservations sr WHERE sr.inventory_item_id=i.id AND sr.status='active'),0)::text AS reserved
        FROM bom_components c JOIN inventory_items i ON i.id=c.inventory_item_id
        JOIN units u ON u.id=c.unit_id JOIN units bu ON bu.id=i.base_unit_id
        WHERE c.bom_version_id=$1 ORDER BY c.line_no`, [bom.id]);
      const materials: JsonRow[] = [];
      for (const component of components.rows) {
        const requiredDisplay = Number(component.quantity) * batches;
        let requiredBase: number | null = null;
        let conversionError: string | null = null;
        try {
          requiredBase = await convertQuantity(client, requiredDisplay, component.unitId, component.baseUnitId);
        } catch (error) {
          conversionError = (error as Error).message;
        }
        const componentOnHand = Number(component.onHand);
        const componentReserved = Number(component.reserved);
        const componentAvailable = Math.max(0, componentOnHand - componentReserved);
        materials.push({
          inventoryItemId: component.inventoryItemId,
          itemCode: component.itemCode,
          itemName: component.itemName,
          componentType: component.componentType,
          requiredQuantity: requiredDisplay,
          requiredUnitCode: component.unitCode,
          requiredBaseQuantity: requiredBase,
          baseUnitCode: component.baseUnitCode,
          onHand: componentOnHand,
          reserved: componentReserved,
          available: componentAvailable,
          shortage: requiredBase === null ? null : Math.max(0, requiredBase - componentAvailable),
          conversionError,
        });
      }
      planLines.push({ productVariantId: demand.productVariantId, inventoryItemId: demand.inventoryItemId, bomVersionId: bom.id,
        approvedDemand, submittedDemand, includedDemand, reservedForDemand, onHand, totalReserved, available, uncoveredDemand, net,
        batches, outputPerBatch, surplus, status: materials.some((m) => m.conversionError) ? 'unit_conversion_error' : 'ready', materials, orderIds,
        productCode: demand.productCode, productName: demand.productName, packWeightG: Number(demand.packWeightG) });
    }

    const linesWithShortage = planLines.filter((line) => line.net > 0).length;
    const linesMissingBom = planLines.filter((line) => line.status === 'no_active_bom').length;
    const requiredBy = input.requiredBy ?? null;
    const sequence = await client.query("SELECT nextval('forgeiq_production_plan_seq') AS n");
    const planNumber = `PLAN-${new Date().getFullYear()}-${String(sequence.rows[0].n).padStart(5, '0')}`;
    const summary = { productLines: planLines.length, linesWithShortage, linesMissingBom,
      recommendedBatches: planLines.reduce((total, line) => total + line.batches, 0),
      includeSubmittedDemand: input.includeSubmittedDemand, planningUnitPolicy: 'all quantities are shown per product variant and its inventory base unit; aggregate totals across variants are intentionally not summed' };
    const inputSnapshot = { requiredBy, includeSubmittedDemand: input.includeSubmittedDemand, demandSource: 'approved_orders',
      dueDatePolicy: requiredBy ? 'include_orders_with_no_due_date_or_due_on_or_before_horizon' : 'include_all_open_orders',
      submittedDemandPolicy: input.includeSubmittedDemand ? 'included_and_labelled' : 'excluded', reservationPolicy: 'approved_order_reservations_cover_their_own_demand_then_unreserved_stock_covers_remaining_demand' };
    const inserted = await client.query(`INSERT INTO production_plans(plan_number,required_by,include_submitted_demand,total_product_lines,lines_with_shortage,summary,input_snapshot,created_by)
      VALUES($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb,$8) RETURNING id,plan_number AS "planNumber",required_by AS "requiredBy",status,summary,created_at AS "createdAt"`,
    [planNumber, requiredBy, input.includeSubmittedDemand, planLines.length, linesWithShortage, JSON.stringify(summary), JSON.stringify(inputSnapshot), actorUserId]);
    const planId = inserted.rows[0].id;
    for (const line of planLines) {
      await client.query(`INSERT INTO production_plan_lines(production_plan_id,product_variant_id,inventory_item_id,bom_version_id,
        approved_demand,submitted_demand,included_demand,reserved_for_demand,on_hand_quantity,total_reserved_quantity,available_quantity,
        uncovered_demand,net_production_quantity,recommended_batches,expected_good_output_per_batch,expected_surplus,line_status,
        material_requirements,source_order_ids)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18::jsonb,$19::jsonb)`,
      [planId,line.productVariantId,line.inventoryItemId,line.bomVersionId,line.approvedDemand,line.submittedDemand,line.includedDemand,
        line.reservedForDemand,line.onHand,line.totalReserved,line.available,line.uncoveredDemand,line.net,line.batches,line.outputPerBatch,
        line.surplus,line.status,JSON.stringify(line.materials),JSON.stringify(line.orderIds)]);
    }
    await client.query(`INSERT INTO audit_events(actor_user_id,action,target_type,target_id,metadata)
      VALUES($1,'planning.recommendation_created','production_plan',$2,$3::jsonb)`,
    [actorUserId,planId,JSON.stringify({ planNumber, summary, includeSubmittedDemand: input.includeSubmittedDemand })]);
    await client.query('COMMIT');
    return { ...inserted.rows[0], summary, lines: planLines.map((line) => ({ ...line })) };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export async function listProductionPlans() {
  const result = await pool.query(`SELECT id,plan_number AS "planNumber",required_by AS "requiredBy",include_submitted_demand AS "includeSubmittedDemand",
    status,total_product_lines AS "totalProductLines",lines_with_shortage AS "linesWithShortage",summary,created_at AS "createdAt"
    FROM production_plans ORDER BY created_at DESC LIMIT 100`);
  return result.rows;
}

export async function getProductionPlan(planId: string) {
  const plan = await pool.query(`SELECT id,plan_number AS "planNumber",required_by AS "requiredBy",include_submitted_demand AS "includeSubmittedDemand",
    status,total_product_lines AS "totalProductLines",lines_with_shortage AS "linesWithShortage",summary,input_snapshot AS "inputSnapshot",
    created_at AS "createdAt" FROM production_plans WHERE id=$1`, [planId]);
  if (!plan.rows[0]) throw httpError('Production plan not found.', 404);
  const lines = await pool.query(`SELECT pl.id,pl.product_variant_id AS "productVariantId",pl.inventory_item_id AS "inventoryItemId",
    pl.bom_version_id AS "bomVersionId",pl.approved_demand::text AS "approvedDemand",pl.submitted_demand::text AS "submittedDemand",
    pl.included_demand::text AS "includedDemand",pl.reserved_for_demand::text AS "reservedForDemand",
    pl.on_hand_quantity::text AS "onHand",pl.total_reserved_quantity::text AS "totalReserved",
    pl.available_quantity::text AS "available",pl.uncovered_demand::text AS "uncoveredDemand",
    pl.net_production_quantity::text AS "net",pl.recommended_batches::text AS "batches",
    pl.expected_good_output_per_batch::text AS "outputPerBatch",pl.expected_surplus::text AS "surplus",
    pl.line_status AS "status",pl.material_requirements AS "materials",pl.source_order_ids AS "orderIds",
    pv.code AS "productCode",pv.name AS "productName",pv.pack_weight_g AS "packWeightG",
    v.version_no AS "bomVersionNo"
    FROM production_plan_lines pl JOIN product_variants pv ON pv.id=pl.product_variant_id
    LEFT JOIN bom_versions v ON v.id=pl.bom_version_id WHERE pl.production_plan_id=$1 ORDER BY pv.name`, [planId]);
  return { ...plan.rows[0], lines: lines.rows };
}
