import { pool } from '../../db/index.js';
import { convertQuantity } from '../units/units.service.js';

const httpError = (message: string, status = 400) => Object.assign(new Error(message), { status });

export async function listInventorySummary() {
  const result = await pool.query(`
    SELECT i.id,i.code,i.name,i.item_type AS "itemType",u.id AS "baseUnitId",u.code AS "baseUnitCode",
      COALESCE(m.on_hand,0)::text AS "onHand",COALESCE(r.reserved,0)::text AS reserved,
      (COALESCE(m.on_hand,0)-COALESCE(r.reserved,0))::text AS available,
      COALESCE(rl.threshold_quantity,0)::text AS "reorderLevel",
      CASE WHEN (COALESCE(m.on_hand,0)-COALESCE(r.reserved,0)) <= COALESCE(rl.threshold_quantity,0) THEN true ELSE false END AS "lowStock"
    FROM inventory_items i JOIN units u ON u.id=i.base_unit_id
    LEFT JOIN (SELECT inventory_item_id,SUM(quantity_base) AS on_hand FROM stock_movements GROUP BY inventory_item_id) m ON m.inventory_item_id=i.id
    LEFT JOIN (SELECT inventory_item_id,SUM(quantity_base) AS reserved FROM stock_reservations WHERE status='active' GROUP BY inventory_item_id) r ON r.inventory_item_id=i.id
    LEFT JOIN stock_reorder_levels rl ON rl.inventory_item_id=i.id
    WHERE i.is_active=true ORDER BY i.item_type,i.name`);
  return result.rows;
}

export async function listInventoryMovements(itemId: string) {
  const item = await pool.query(`SELECT i.id,i.code,i.name,u.code AS "baseUnitCode" FROM inventory_items i JOIN units u ON u.id=i.base_unit_id WHERE i.id=$1`, [itemId]);
  if (!item.rowCount) throw httpError('Inventory item not found.', 404);
  const [movements, balance] = await Promise.all([
    pool.query(`SELECT sm.id,sm.movement_type AS "movementType",sm.quantity_base::text AS quantity,
      sm.source_type AS "sourceType",sm.source_id AS "sourceId",sm.source_line_id AS "sourceLineId",sm.note,
      sm.created_at AS "createdAt",sm.ledger_sequence AS "ledgerSequence",actor.full_name AS "actorName",unit.code AS "baseUnitCode"
      FROM stock_movements sm LEFT JOIN users actor ON actor.id=sm.actor_user_id
      JOIN units unit ON unit.id=sm.base_unit_id
      WHERE sm.inventory_item_id=$1 ORDER BY sm.ledger_sequence DESC LIMIT 500`, [itemId]),
    pool.query(`SELECT COALESCE(SUM(quantity_base),0)::text AS "onHand" FROM stock_movements WHERE inventory_item_id=$1`, [itemId]),
  ]);
  return { item: item.rows[0], movements: movements.rows, onHand: balance.rows[0].onHand };
}

export interface AdjustmentLineInput {
  inventoryItemId: string;
  countedQuantity: number;
  countedUnitId: string;
}

export async function createStockAdjustment(actorUserId: string, reason: string, lines: AdjustmentLineInput[]) {
  if (!reason.trim()) throw httpError('A reason is required for a physical count adjustment.');
  if (!lines.length) throw httpError('Add at least one inventory item to count.');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const ids = lines.map((line) => line.inventoryItemId);
    if (new Set(ids).size !== ids.length) throw httpError('An inventory item can appear only once in an adjustment.');
    const prepared: Array<{ itemId: string; counted: number; system: number; delta: number; unitId: string }> = [];
    for (const line of lines) {
      if (!Number.isFinite(line.countedQuantity) || line.countedQuantity < 0) throw httpError('Physical count must be zero or a positive quantity.');
      const item = await client.query(`SELECT i.id,i.base_unit_id,i.is_active FROM inventory_items i WHERE i.id=$1`, [line.inventoryItemId]);
      if (!item.rows[0]?.is_active) throw httpError('Select active inventory items only.');
      const countedBase = line.countedQuantity === 0 ? 0 : await convertQuantity(client, line.countedQuantity, line.countedUnitId, item.rows[0].base_unit_id);
      const current = await client.query(`SELECT COALESCE(SUM(quantity_base),0)::text AS balance FROM stock_movements WHERE inventory_item_id=$1`, [line.inventoryItemId]);
      const system = Number(current.rows[0].balance);
      prepared.push({ itemId: line.inventoryItemId, counted: countedBase, system, delta: countedBase - system, unitId: item.rows[0].base_unit_id });
    }
    if (!prepared.some((line) => Math.abs(line.delta) > 0.0000005)) throw httpError('The physical count matches the system balances; no adjustment is required.');
    const seq = await client.query("SELECT nextval('forgeiq_adjustment_number_seq') AS n");
    const number = `ADJ-${new Date().getFullYear()}-${String(seq.rows[0].n).padStart(5, '0')}`;
    const adjustment = await client.query(`INSERT INTO stock_adjustments(adjustment_number,status,reason,created_by)
      VALUES($1,'draft',$2,$3) RETURNING id,adjustment_number AS "adjustmentNumber",status,created_at AS "createdAt"`, [number, reason.trim(), actorUserId]);
    for (const line of prepared) {
      await client.query(`INSERT INTO stock_adjustment_lines(adjustment_id,inventory_item_id,system_quantity,counted_quantity,difference_quantity,base_unit_id)
        VALUES($1,$2,$3,$4,$5,$6)`, [adjustment.rows[0].id, line.itemId, line.system, line.counted, line.delta, line.unitId]);
    }
    await client.query(`INSERT INTO audit_events(actor_user_id,action,target_type,target_id,metadata)
      VALUES($1,'inventory.adjustment_created','stock_adjustment',$2,$3::jsonb)`, [actorUserId, adjustment.rows[0].id, JSON.stringify({ adjustmentNumber: number, lineCount: prepared.length, reason })]);
    await client.query('COMMIT');
    return adjustment.rows[0];
  } catch (error) { await client.query('ROLLBACK'); throw error; }
  finally { client.release(); }
}

export async function listStockAdjustments() {
  const result = await pool.query(`SELECT a.id,a.adjustment_number AS "adjustmentNumber",a.status,a.reason,a.created_at AS "createdAt",a.posted_at AS "postedAt",
    u.full_name AS "createdByName",COALESCE(json_agg(json_build_object('itemId',l.inventory_item_id,'itemCode',i.code,'itemName',i.name,
      'systemQuantity',l.system_quantity,'countedQuantity',l.counted_quantity,'differenceQuantity',l.difference_quantity,'unitCode',un.code))
      FILTER (WHERE l.id IS NOT NULL),'[]'::json) AS lines
    FROM stock_adjustments a LEFT JOIN users u ON u.id=a.created_by LEFT JOIN stock_adjustment_lines l ON l.adjustment_id=a.id
    LEFT JOIN inventory_items i ON i.id=l.inventory_item_id LEFT JOIN units un ON un.id=l.base_unit_id
    GROUP BY a.id,u.full_name ORDER BY a.created_at DESC LIMIT 100`);
  return result.rows;
}

export async function postStockAdjustment(actorUserId: string, adjustmentId: string) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const adjustment = await client.query(`SELECT id,adjustment_number,status,reason FROM stock_adjustments WHERE id=$1 FOR UPDATE`, [adjustmentId]);
    if (!adjustment.rows[0]) throw httpError('Stock adjustment not found.', 404);
    if (adjustment.rows[0].status !== 'draft') throw httpError('Only draft adjustments can be posted.', 409);
    const lines = await client.query(`SELECT l.id,l.inventory_item_id,l.system_quantity::text,l.counted_quantity::text,l.difference_quantity::text,l.base_unit_id,
      i.name FROM stock_adjustment_lines l JOIN inventory_items i ON i.id=l.inventory_item_id WHERE l.adjustment_id=$1 ORDER BY l.inventory_item_id`, [adjustmentId]);
    if (!lines.rowCount) throw httpError('Adjustment has no count lines.');
    for (const line of lines.rows) await client.query('SELECT id FROM inventory_items WHERE id=$1 FOR UPDATE', [line.inventory_item_id]);
    for (const line of lines.rows) {
      const current = await client.query(`SELECT COALESCE(SUM(quantity_base),0)::text AS balance FROM stock_movements WHERE inventory_item_id=$1`, [line.inventory_item_id]);
      if (Math.abs(Number(current.rows[0].balance) - Number(line.system_quantity)) > 0.000001) {
        throw httpError(`Stock changed for ${line.name} after the count was started. Refresh the count before posting.`, 409);
      }
      const reserved = await client.query(`SELECT COALESCE(SUM(quantity_base),0)::text AS qty FROM stock_reservations WHERE inventory_item_id=$1 AND status='active'`, [line.inventory_item_id]);
      if (Number(line.counted_quantity) < Number(reserved.rows[0].qty)) {
        throw httpError(`Counted stock for ${line.name} is below active sales reservations. Resolve reservations first.`, 409);
      }
      const delta = Number(line.difference_quantity);
      if (Math.abs(delta) <= 0.0000005) continue;
      await client.query(`INSERT INTO stock_movements(inventory_item_id,movement_type,quantity_base,base_unit_id,source_type,source_id,source_line_id,actor_user_id,note)
        VALUES($1,'adjustment',$2,$3,'stock_adjustment',$4,$5,$6,$7)`,
      [line.inventory_item_id, delta, line.base_unit_id, adjustmentId, line.id, actorUserId, adjustment.rows[0].reason]);
    }
    await client.query(`UPDATE stock_adjustments SET status='posted',posted_by=$2,posted_at=now() WHERE id=$1`, [adjustmentId, actorUserId]);
    await client.query(`INSERT INTO audit_events(actor_user_id,action,target_type,target_id,metadata)
      VALUES($1,'inventory.adjustment_posted','stock_adjustment',$2,$3::jsonb)`, [actorUserId, adjustmentId, JSON.stringify({ adjustmentNumber: adjustment.rows[0].adjustment_number, lines: lines.rows.length })]);
    await client.query('COMMIT');
    return { adjustmentId, adjustmentNumber: adjustment.rows[0].adjustment_number, status: 'posted', movementCount: lines.rows.filter((line: any) => Math.abs(Number(line.difference_quantity)) > 0.0000005).length };
  } catch (error) { await client.query('ROLLBACK'); throw error; }
  finally { client.release(); }
}
