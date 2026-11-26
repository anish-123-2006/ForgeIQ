import { pool } from '../../db/index.js';
import { convertQuantity } from '../units/units.service.js';

function httpError(message: string, status = 400) { return Object.assign(new Error(message), { status }); }
function moneyFromQuantity(quantity: number, ratePaise: number) {
  const result = Math.round(quantity * ratePaise);
  if (!Number.isSafeInteger(result) || result < 0) throw httpError('Purchase line total exceeds the supported monetary range.');
  return result;
}

export interface PurchaseLineInput {
  inventoryItemId: string;
  orderedQuantity: number;
  purchaseUnitId: string;
  unitRatePaise: number;
}

export async function listPurchases() {
  const result = await pool.query(`SELECT p.id,p.purchase_number AS "purchaseNumber",p.supplier_id AS "supplierId",s.name AS "supplierName",
    p.supplier_invoice_number AS "supplierInvoiceNumber",p.purchase_date AS "purchaseDate",p.notes,p.status,p.subtotal_paise AS "subtotalPaise",
    p.created_at AS "createdAt",p.posted_at AS "postedAt",
    COALESCE(json_agg(json_build_object('id',pl.id,'itemId',pl.inventory_item_id,'itemCode',i.code,'itemName',i.name,
      'orderedQuantity',pl.ordered_quantity,'unitId',pl.purchase_unit_id,'unitCode',u.code,'unitRatePaise',pl.unit_rate_paise,
      'lineTotalPaise',pl.line_total_paise) ORDER BY pl.line_number) FILTER (WHERE pl.id IS NOT NULL),'[]'::json) AS lines,
    gr.id AS "receiptId",gr.receipt_number AS "receiptNumber",gr.status AS "receiptStatus",gr.posted_at AS "receiptPostedAt"
    FROM purchases p JOIN suppliers s ON s.id=p.supplier_id
    LEFT JOIN purchase_lines pl ON pl.purchase_id=p.id
    LEFT JOIN inventory_items i ON i.id=pl.inventory_item_id
    LEFT JOIN units u ON u.id=pl.purchase_unit_id
    LEFT JOIN goods_receipts gr ON gr.purchase_id=p.id
    GROUP BY p.id,s.name,gr.id ORDER BY p.created_at DESC LIMIT 200`);
  return result.rows;
}

export async function createPurchase(actorUserId: string, input: {
  supplierId: string; supplierInvoiceNumber?: string | null; purchaseDate?: string; notes?: string; lines: PurchaseLineInput[];
}) {
  if (!input.lines.length) throw httpError('A purchase must contain at least one line.');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const supplier = await client.query('SELECT id FROM suppliers WHERE id=$1 AND is_active=true FOR SHARE', [input.supplierId]);
    if (!supplier.rowCount) throw httpError('Select an active supplier.', 400);

    const seq = await client.query("SELECT nextval('forgeiq_purchase_number_seq') AS n");
    const purchaseNumber = `PUR-${new Date().getFullYear()}-${String(seq.rows[0].n).padStart(5,'0')}`;
    const prepared: Array<{ itemId: string; qty: number; unitId: string; rate: number; total: number }> = [];
    let subtotal = 0;

    for (const line of input.lines) {
      if (!Number.isFinite(line.orderedQuantity) || line.orderedQuantity <= 0) throw httpError('Ordered quantity must be greater than zero.');
      if (!Number.isSafeInteger(line.unitRatePaise) || line.unitRatePaise < 0) throw httpError('Unit rate must be a non-negative integer number of paise.');
      const item = await client.query(`SELECT i.id,i.item_type,i.base_unit_id,u.dimension
        FROM inventory_items i JOIN units u ON u.id=i.base_unit_id WHERE i.id=$1 AND i.is_active=true FOR SHARE OF i`, [line.inventoryItemId]);
      if (!item.rows[0]) throw httpError('A purchase line references an inactive or unknown inventory item.');
      if (!['raw_material','packaging'].includes(item.rows[0].item_type)) throw httpError('Purchases can receive raw materials and packaging items; finished goods must be created through production.');
      const baseQuantity = await convertQuantity(client, line.orderedQuantity, line.purchaseUnitId, item.rows[0].base_unit_id);
      if (!Number.isFinite(baseQuantity) || baseQuantity <= 0) throw httpError('The converted base quantity is invalid.');
      const lineTotal = moneyFromQuantity(line.orderedQuantity, line.unitRatePaise);
      subtotal += lineTotal;
      if (!Number.isSafeInteger(subtotal)) throw httpError('Purchase subtotal exceeds the supported monetary range.');
      prepared.push({itemId:line.inventoryItemId,qty:line.orderedQuantity,unitId:line.purchaseUnitId,rate:line.unitRatePaise,total:lineTotal});
    }

    const inserted = await client.query(`INSERT INTO purchases(purchase_number,supplier_id,supplier_invoice_number,purchase_date,notes,status,subtotal_paise,created_by)
      VALUES($1,$2,$3,$4,$5,'draft',$6,$7) RETURNING id,purchase_number AS "purchaseNumber",status,subtotal_paise AS "subtotalPaise"`,
    [purchaseNumber,input.supplierId,input.supplierInvoiceNumber??null,input.purchaseDate??new Date().toISOString().slice(0,10),input.notes??'',subtotal,actorUserId]);
    const purchase = inserted.rows[0];
    let lineNumber = 1;
    for (const line of prepared) {
      await client.query(`INSERT INTO purchase_lines(purchase_id,line_number,inventory_item_id,ordered_quantity,purchase_unit_id,unit_rate_paise,line_total_paise)
        VALUES($1,$2,$3,$4,$5,$6,$7)`,[purchase.id,lineNumber++,line.itemId,line.qty,line.unitId,line.rate,line.total]);
    }
    await client.query(`INSERT INTO audit_events(actor_user_id,action,target_type,target_id,metadata)
      VALUES($1,'purchases.draft_created','purchase',$2,$3::jsonb)`,[actorUserId,purchase.id,JSON.stringify({purchaseNumber,lineCount:prepared.length,subtotalPaise:subtotal})]);
    await client.query('COMMIT');
    return purchase;
  } catch(error) { await client.query('ROLLBACK'); throw error; }
  finally { client.release(); }
}

export async function receivePurchase(actorUserId: string, purchaseId: string, input: {
  notes?: string; lines: Array<{ purchaseLineId: string; receivedQuantity: number; receivedUnitId: string }>;
}) {
  const client=await pool.connect();
  try {
    await client.query('BEGIN');
    const purchase=await client.query('SELECT id,purchase_number,status FROM purchases WHERE id=$1 FOR UPDATE',[purchaseId]);
    if(!purchase.rows[0]) throw httpError('Purchase not found.',404);
    if(purchase.rows[0].status!=='draft') throw httpError(`Only a draft purchase can be received. Current status: ${purchase.rows[0].status}.`,409);
    const lines=await client.query(`SELECT pl.id,pl.inventory_item_id,pl.ordered_quantity::text AS ordered_quantity,pl.purchase_unit_id,
      pl.unit_rate_paise,i.base_unit_id
      FROM purchase_lines pl JOIN inventory_items i ON i.id=pl.inventory_item_id WHERE pl.purchase_id=$1 ORDER BY pl.line_number`,[purchaseId]);
    if(input.lines.length!==lines.rows.length) throw httpError('Provide one received quantity for every purchase line.');
    const byLine=new Map(input.lines.map(line=>[line.purchaseLineId,line]));
    if(byLine.size!==input.lines.length) throw httpError('Duplicate purchase line in receipt.');

    const prepared=[];
    for(const line of lines.rows){
      const received=byLine.get(line.id);
      if(!received) throw httpError('Receipt lines must match the purchase lines.');
      if(!Number.isFinite(received.receivedQuantity)||received.receivedQuantity<=0) throw httpError('Received quantity must be greater than zero.');
      const receivedBase=await convertQuantity(client,received.receivedQuantity,received.receivedUnitId,line.base_unit_id);
      const orderedBase=await convertQuantity(client,Number(line.ordered_quantity),line.purchase_unit_id,line.base_unit_id);
      if(receivedBase-orderedBase>Math.max(0.000001,orderedBase*0.000001)) throw httpError('Received quantity cannot exceed the ordered quantity for this purchase line.');
      prepared.push({lineId:line.id,itemId:line.inventory_item_id,qty:received.receivedQuantity,unitId:received.receivedUnitId,baseQty:receivedBase,rate:Number(line.unit_rate_paise)});
    }

    const seq=await client.query("SELECT nextval('forgeiq_receipt_number_seq') AS n");
    const receiptNumber=`GRN-${new Date().getFullYear()}-${String(seq.rows[0].n).padStart(5,'0')}`;
    const receipt=await client.query(`INSERT INTO goods_receipts(receipt_number,purchase_id,status,received_by,notes)
      VALUES($1,$2,'received',$3,$4) RETURNING id,receipt_number AS "receiptNumber",status`,[receiptNumber,purchaseId,actorUserId,input.notes??'']);
    for(const line of prepared){
      await client.query(`INSERT INTO goods_receipt_lines(goods_receipt_id,purchase_line_id,inventory_item_id,received_quantity,received_unit_id,base_quantity,unit_rate_paise)
        VALUES($1,$2,$3,$4,$5,$6,$7)`,[receipt.rows[0].id,line.lineId,line.itemId,line.qty,line.unitId,line.baseQty,line.rate]);
    }
    await client.query("UPDATE purchases SET status='received',updated_at=now() WHERE id=$1",[purchaseId]);
    await client.query(`INSERT INTO audit_events(actor_user_id,action,target_type,target_id,metadata)
      VALUES($1,'purchases.goods_received','goods_receipt',$2,$3::jsonb)`,[actorUserId,receipt.rows[0].id,JSON.stringify({purchaseId,purchaseNumber:purchase.rows[0].purchase_number,receiptNumber,lineCount:prepared.length})]);
    await client.query('COMMIT');
    return receipt.rows[0];
  }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
}

export async function postPurchase(actorUserId: string, purchaseId: string) {
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    const purchase=await client.query('SELECT id,purchase_number,status FROM purchases WHERE id=$1 FOR UPDATE',[purchaseId]);
    if(!purchase.rows[0]) throw httpError('Purchase not found.',404);
    if(purchase.rows[0].status!=='received') throw httpError('Only a received purchase can be posted. Create/confirm its goods receipt first.',409);
    const receipt=await client.query('SELECT id,receipt_number,status FROM goods_receipts WHERE purchase_id=$1 FOR UPDATE',[purchaseId]);
    if(!receipt.rows[0]||receipt.rows[0].status!=='received') throw httpError('A received goods receipt is required before posting.',409);
    const receiptLines=await client.query(`SELECT grl.id,grl.inventory_item_id,grl.base_quantity::text AS base_quantity,i.base_unit_id
      FROM goods_receipt_lines grl JOIN inventory_items i ON i.id=grl.inventory_item_id WHERE grl.goods_receipt_id=$1`,[receipt.rows[0].id]);
    if(!receiptLines.rowCount) throw httpError('The goods receipt has no lines.',409);
    // Coordinate receipt posting with production, physical-count adjustments and dispatch.
    const itemIds=[...new Set(receiptLines.rows.map((line:any)=>line.inventory_item_id))].sort();
    for(const itemId of itemIds) await client.query('SELECT id FROM inventory_items WHERE id=$1 FOR UPDATE',[itemId]);
    for(const line of receiptLines.rows){
      await client.query(`INSERT INTO stock_movements(inventory_item_id,movement_type,quantity_base,base_unit_id,source_type,source_id,source_line_id,actor_user_id,note)
        VALUES($1,'purchase_receipt',$2,$3,'goods_receipt',$4,$5,$6,$7)`,
      [line.inventory_item_id,line.base_quantity,line.base_unit_id,receipt.rows[0].id,line.id,actorUserId,`Posted from ${purchase.rows[0].purchase_number}`]);
    }
    await client.query("UPDATE goods_receipts SET status='posted',posted_at=now() WHERE id=$1",[receipt.rows[0].id]);
    await client.query("UPDATE purchases SET status='posted',posted_at=now(),updated_at=now() WHERE id=$1",[purchaseId]);
    await client.query(`INSERT INTO audit_events(actor_user_id,action,target_type,target_id,metadata)
      VALUES($1,'purchases.receipt_posted','purchase',$2,$3::jsonb)`,[actorUserId,purchaseId,JSON.stringify({purchaseNumber:purchase.rows[0].purchase_number,receiptId:receipt.rows[0].id,receiptNumber:receipt.rows[0].receipt_number,movementCount:receiptLines.rowCount})]);
    await client.query('COMMIT');
    return {purchaseId,receiptId:receipt.rows[0].id,movementsPosted:receiptLines.rowCount,status:'posted'};
  }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
}

export async function listStockSummary() {
  const result=await pool.query(`SELECT i.id,i.code,i.name,i.item_type AS "itemType",u.code AS "baseUnitCode",u.label AS "baseUnitLabel",
    COALESCE(SUM(sm.quantity_base),0)::text AS "onHand"
    FROM inventory_items i JOIN units u ON u.id=i.base_unit_id LEFT JOIN stock_movements sm ON sm.inventory_item_id=i.id
    WHERE i.is_active=true GROUP BY i.id,u.code,u.label ORDER BY i.item_type,i.name`);
  return result.rows;
}

export async function listStockMovements(itemId: string) {
  const item=await pool.query('SELECT id,code,name FROM inventory_items WHERE id=$1',[itemId]);
  if(!item.rows[0]) throw httpError('Inventory item not found.',404);
  const movements=await pool.query(`SELECT sm.id,sm.movement_type AS "movementType",sm.quantity_base::text AS quantity,
    u.code AS "baseUnitCode",sm.source_type AS "sourceType",sm.source_id AS "sourceId",sm.source_line_id AS "sourceLineId",
    sm.note,sm.created_at AS "createdAt",u2.full_name AS "actorName"
    FROM stock_movements sm JOIN units u ON u.id=sm.base_unit_id LEFT JOIN users u2 ON u2.id=sm.actor_user_id
    WHERE sm.inventory_item_id=$1 ORDER BY sm.created_at DESC,sm.id DESC LIMIT 500`,[itemId]);
  return {item:item.rows[0],movements:movements.rows};
}
