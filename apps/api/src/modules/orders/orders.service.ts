import { pool } from '../../db/index.js';
import { convertQuantity } from '../units/units.service.js';

const httpError=(message:string,status=400)=>Object.assign(new Error(message),{status});
export interface OrderLineInput{productVariantId:string;quantity:number}

export async function getOrderOptions(actorId:string,permissions:string[]){
  const isSalesman=permissions.includes('orders:read:own')&&!permissions.includes('orders:read:any');
  const customers=await pool.query(`SELECT c.id,c.code,c.name,c.customer_type AS "customerType",c.state,c.state_code AS "stateCode"
    FROM customers c ${isSalesman?'JOIN customer_salesmen cs ON cs.customer_id=c.id AND cs.salesman_user_id=$1':''}
    WHERE c.is_active=true ORDER BY c.name`,isSalesman?[actorId]:[]);
  const products=await pool.query(`SELECT pv.id,pv.code,pv.name,pv.pack_weight_g AS "packWeightG",pv.selling_price_paise AS "sellingPricePaise",
    pv.gst_rate_bps AS "gstRateBps",pv.hsn_code AS "hsnCode",pv.inventory_item_id AS "inventoryItemId",i.base_unit_id AS "baseUnitId",
    pf.name AS "familyName" FROM product_variants pv JOIN inventory_items i ON i.id=pv.inventory_item_id
    JOIN product_families pf ON pf.id=pv.family_id WHERE pv.is_active=true AND i.is_active=true ORDER BY pf.name,pv.pack_weight_g`);
  return {customers:customers.rows,products:products.rows};
}

export async function listSalesOrders(actorId:string,permissions:string[]){
  const canReadAny=permissions.includes('orders:read:any');
  const result=await pool.query(`SELECT o.id,o.order_number AS "orderNumber",o.customer_id AS "customerId",c.name AS "customerName",c.state,
    o.salesman_user_id AS "salesmanUserId",u.full_name AS "salesmanName",o.status,o.notes,o.submitted_at AS "submittedAt",
    o.rejection_reason AS "rejectionReason",o.required_by AS "requiredBy",COALESCE(SUM(l.line_total_paise),0)::bigint AS "subtotalPaise",
    COALESCE(json_agg(json_build_object('id',l.id,'productVariantId',l.product_variant_id,'productName',pv.name,'productCode',pv.code,
      'quantity',l.quantity::text,'quantityBase',l.quantity_base::text,'unitPricePaise',l.unit_price_paise,'lineTotalPaise',l.line_total_paise) ORDER BY l.line_no) FILTER(WHERE l.id IS NOT NULL),'[]'::json) AS lines,
    COALESCE((SELECT SUM(sr.quantity_base) FROM stock_reservations sr WHERE sr.order_id=o.id AND sr.status='active'),0)::text AS "reservedQuantity",
    inv.id AS "invoiceId",inv.invoice_number AS "invoiceNumber",inv.total_paise AS "invoiceTotalPaise"
    FROM sales_orders o JOIN customers c ON c.id=o.customer_id JOIN users u ON u.id=o.salesman_user_id
    LEFT JOIN sales_order_lines l ON l.order_id=o.id LEFT JOIN product_variants pv ON pv.id=l.product_variant_id
    LEFT JOIN invoices inv ON inv.order_id=o.id ${canReadAny?'':'WHERE o.salesman_user_id=$1'}
    GROUP BY o.id,c.name,c.state,u.full_name,inv.id ORDER BY o.created_at DESC LIMIT 250`,canReadAny?[]:[actorId]);
  return result.rows;
}

export async function createSalesOrder(actorId:string,permissions:string[],input:{customerId:string;idempotencyKey:string;notes?:string;requiredBy?:string;lines:OrderLineInput[];offlineCreatedAt?:string;offlineClientMetadata?:Record<string,unknown>}){
  if(!input.lines.length) throw httpError('An order must contain at least one product.');
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    const prior=await client.query(`SELECT id,order_number AS "orderNumber",status,required_by AS "requiredBy" FROM sales_orders WHERE salesman_user_id=$1 AND idempotency_key=$2`,[actorId,input.idempotencyKey]);
    if(prior.rows[0]){
      if(input.offlineCreatedAt) await client.query(`INSERT INTO offline_sync_events(actor_user_id,idempotency_key,sales_order_id,client_created_at,client_metadata)
        VALUES($1,$2,$3,$4,$5::jsonb) ON CONFLICT(actor_user_id,idempotency_key) DO NOTHING`,[actorId,input.idempotencyKey,prior.rows[0].id,input.offlineCreatedAt,JSON.stringify(input.offlineClientMetadata??{})]);
      await client.query('COMMIT');return {...prior.rows[0],duplicate:true};
    }
    const customer=await client.query('SELECT id,name FROM customers WHERE id=$1 AND is_active=true FOR SHARE',[input.customerId]);
    if(!customer.rows[0]) throw httpError('Select an active customer.',400);
    const isSalesman=permissions.includes('orders:read:own')&&!permissions.includes('orders:read:any');
    if(isSalesman){
      const assigned=await client.query('SELECT 1 FROM customer_salesmen WHERE customer_id=$1 AND salesman_user_id=$2',[input.customerId,actorId]);
      if(!assigned.rowCount) throw httpError('This customer is not assigned to your salesman account.',403);
    }
    const packUnit=await client.query("SELECT id FROM units WHERE code='pkt' AND is_active=true");
    if(!packUnit.rows[0]) throw httpError('Packet unit is missing. Run the unit seed command first.',500);
    const prepared=[] as Array<{variantId:string;itemId:string;qty:number;baseQty:number;price:number;total:number;priceSource:string}>;
    let subtotal=0;
    for(const line of input.lines){
      if(!Number.isInteger(line.quantity)||line.quantity<=0) throw httpError('Order quantity must be a positive whole number of packs.');
      const variant=await client.query(`SELECT pv.id,pv.inventory_item_id,pv.selling_price_paise,i.is_active,i.base_unit_id
        FROM product_variants pv JOIN inventory_items i ON i.id=pv.inventory_item_id WHERE pv.id=$1 AND pv.is_active=true FOR SHARE OF pv,i`,[line.productVariantId]);
      if(!variant.rows[0]?.is_active) throw httpError('An order line references an inactive product variant.');
      const custom=await client.query(`SELECT pli.unit_price_paise FROM customer_price_lists cpl JOIN price_lists pl ON pl.id=cpl.price_list_id
        JOIN price_list_items pli ON pli.price_list_id=pl.id WHERE cpl.customer_id=$1 AND pli.product_variant_id=$2 AND pl.is_active=true
        AND cpl.valid_from<=CURRENT_DATE AND (cpl.valid_to IS NULL OR cpl.valid_to>=CURRENT_DATE)
        AND (pl.valid_from IS NULL OR pl.valid_from<=CURRENT_DATE) AND (pl.valid_to IS NULL OR pl.valid_to>=CURRENT_DATE)
        ORDER BY cpl.valid_from DESC LIMIT 1`,[input.customerId,line.productVariantId]);
      // A sales quantity is expressed in packets, then normalized to the finished item's base unit.
      const baseQty=await convertQuantity(client,line.quantity,packUnit.rows[0].id,variant.rows[0].base_unit_id);
      if(!Number.isFinite(baseQty)||baseQty<=0) throw httpError('The product pack unit cannot be converted to its inventory base unit.');
      const fallback=custom.rows[0]?.unit_price_paise??variant.rows[0].selling_price_paise;
      const price=Number(fallback);const total=line.quantity*price;
      if(!Number.isSafeInteger(total)||!Number.isSafeInteger(subtotal+total)) throw httpError('Order total exceeds the supported monetary range.');
      subtotal+=total;prepared.push({variantId:line.productVariantId,itemId:variant.rows[0].inventory_item_id,qty:line.quantity,baseQty,price,total,priceSource:custom.rowCount?'customer_price_list':'variant_default'});
    }
    const seq=await client.query("SELECT nextval('forgeiq_order_number_seq') AS n");
    const orderNumber=`SO-${new Date().getFullYear()}-${String(seq.rows[0].n).padStart(5,'0')}`;
    const order=await client.query(`INSERT INTO sales_orders(order_number,customer_id,salesman_user_id,status,idempotency_key,notes,required_by)
      VALUES($1,$2,$3,'submitted',$4,$5,$6) ON CONFLICT(salesman_user_id,idempotency_key) DO NOTHING
      RETURNING id,order_number AS "orderNumber",status,customer_id AS "customerId",required_by AS "requiredBy"`,
    [orderNumber,input.customerId,actorId,input.idempotencyKey,input.notes??'',input.requiredBy??null]);
    if(!order.rowCount){
      const priorAfterConflict=await client.query(`SELECT id,order_number AS "orderNumber",status,customer_id AS "customerId",required_by AS "requiredBy"
        FROM sales_orders WHERE salesman_user_id=$1 AND idempotency_key=$2`,[actorId,input.idempotencyKey]);
      if (!priorAfterConflict.rows[0]) throw httpError('The order idempotency conflict could not be resolved. Retry synchronization.', 409);
      if(input.offlineCreatedAt) await client.query(`INSERT INTO offline_sync_events(actor_user_id,idempotency_key,sales_order_id,client_created_at,client_metadata)
        VALUES($1,$2,$3,$4,$5::jsonb) ON CONFLICT(actor_user_id,idempotency_key) DO NOTHING`,[actorId,input.idempotencyKey,priorAfterConflict.rows[0].id,input.offlineCreatedAt,JSON.stringify(input.offlineClientMetadata??{})]);
      await client.query('COMMIT');return {...priorAfterConflict.rows[0],duplicate:true};
    }
    for(let i=0;i<prepared.length;i++){
      const line=prepared[i]!;
      await client.query(`INSERT INTO sales_order_lines(order_id,line_no,product_variant_id,inventory_item_id,quantity,quantity_base,unit_price_paise,line_total_paise,price_source)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,[order.rows[0].id,i+1,line.variantId,line.itemId,line.qty,line.baseQty,line.price,line.total,line.priceSource]);
    }
    await client.query(`INSERT INTO order_status_history(order_id,from_status,to_status,changed_by,reason) VALUES($1,NULL,'submitted',$2,'Order submitted by salesman')`,[order.rows[0].id,actorId]);
    if(input.offlineCreatedAt) await client.query(`INSERT INTO offline_sync_events(actor_user_id,idempotency_key,sales_order_id,client_created_at,client_metadata)
      VALUES($1,$2,$3,$4,$5::jsonb) ON CONFLICT(actor_user_id,idempotency_key) DO NOTHING`,[actorId,input.idempotencyKey,order.rows[0].id,input.offlineCreatedAt,JSON.stringify(input.offlineClientMetadata??{})]);
    await client.query(`INSERT INTO audit_events(actor_user_id,action,target_type,target_id,metadata) VALUES($1,'sales.order_submitted','sales_order',$2,$3::jsonb)`,
      [actorId,order.rows[0].id,JSON.stringify({orderNumber,customerId:input.customerId,lineCount:prepared.length,subtotalPaise:subtotal,idempotencyKey:input.idempotencyKey,offlineOrigin:Boolean(input.offlineCreatedAt)})]);
    await client.query('COMMIT');return {...order.rows[0],subtotalPaise:subtotal};
  }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
}

export async function approveSalesOrder(actorId:string,orderId:string){
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    const order=await client.query(`SELECT id,order_number,status FROM sales_orders WHERE id=$1 FOR UPDATE`,[orderId]);
    if(!order.rows[0]) throw httpError('Sales order not found.',404);
    if(order.rows[0].status!=='submitted') throw httpError('Only submitted orders can be approved.',409);
    const lines=await client.query(`SELECT id,inventory_item_id,quantity::text,quantity_base::text FROM sales_order_lines WHERE order_id=$1 ORDER BY inventory_item_id`,[orderId]);
    const itemIds=[...new Set(lines.rows.map((l:any)=>l.inventory_item_id))].sort();
    for(const id of itemIds) await client.query('SELECT id FROM inventory_items WHERE id=$1 FOR UPDATE',[id]);
    for(const line of lines.rows){
      const onHand=await client.query('SELECT COALESCE(SUM(quantity_base),0)::text AS qty FROM stock_movements WHERE inventory_item_id=$1',[line.inventory_item_id]);
      const reserved=await client.query(`SELECT COALESCE(SUM(quantity_base),0)::text AS qty FROM stock_reservations WHERE inventory_item_id=$1 AND status='active'`,[line.inventory_item_id]);
      const available=Number(onHand.rows[0].qty)-Number(reserved.rows[0].qty);
      if(Number(line.quantity_base)>available+0.000001) throw httpError(`Insufficient finished-goods stock: ${available} available, ${line.quantity_base} required in base units.`,409);
      await client.query(`INSERT INTO stock_reservations(order_id,order_line_id,inventory_item_id,quantity_base,status) VALUES($1,$2,$3,$4,'active')`,
        [orderId,line.id,line.inventory_item_id,line.quantity_base]);
    }
    await client.query(`UPDATE sales_orders SET status='approved',approved_by=$2,approved_at=now(),updated_at=now() WHERE id=$1`,[orderId,actorId]);
    await client.query(`INSERT INTO order_status_history(order_id,from_status,to_status,changed_by,reason) VALUES($1,'submitted','approved',$2,'Stock verified and reserved')`,[orderId,actorId]);
    await client.query(`INSERT INTO audit_events(actor_user_id,action,target_type,target_id,metadata) VALUES($1,'sales.order_approved','sales_order',$2,$3::jsonb)`,
      [actorId,orderId,JSON.stringify({orderNumber:order.rows[0].order_number,reservedLineCount:lines.rowCount})]);
    await client.query('COMMIT');return {orderId,status:'approved',reservedLineCount:lines.rowCount};
  }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
}

export async function rejectSalesOrder(actorId:string,orderId:string,reason:string){
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    const order=await client.query('SELECT id,order_number,status FROM sales_orders WHERE id=$1 FOR UPDATE',[orderId]);
    if(!order.rows[0]) throw httpError('Sales order not found.',404);
    if(!['submitted','approved'].includes(order.rows[0].status)) throw httpError('This order cannot be rejected in its current status.',409);
    await client.query(`UPDATE stock_reservations SET status='released',updated_at=now() WHERE order_id=$1 AND status='active'`,[orderId]);
    await client.query(`UPDATE sales_orders SET status='rejected',rejected_by=$2,rejected_at=now(),rejection_reason=$3,updated_at=now() WHERE id=$1`,[orderId,actorId,reason]);
    await client.query(`INSERT INTO order_status_history(order_id,from_status,to_status,changed_by,reason) VALUES($1,$2,'rejected',$3,$4)`,[orderId,order.rows[0].status,actorId,reason]);
    await client.query(`INSERT INTO audit_events(actor_user_id,action,target_type,target_id,metadata) VALUES($1,'sales.order_rejected','sales_order',$2,$3::jsonb)`,
      [actorId,orderId,JSON.stringify({orderNumber:order.rows[0].order_number,reason})]);
    await client.query('COMMIT');return {orderId,status:'rejected'};
  }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
}

export async function getSalesmanCustomerAssignments(){
  const result=await pool.query(`SELECT c.id AS "customerId",c.code AS "customerCode",c.name AS "customerName",u.id AS "salesmanUserId",u.full_name AS "salesmanName",u.email
    FROM customer_salesmen cs JOIN customers c ON c.id=cs.customer_id JOIN users u ON u.id=cs.salesman_user_id ORDER BY c.name,u.full_name`);
  const candidates=await pool.query(`SELECT id,full_name AS "fullName",email FROM users WHERE is_active=true AND id IN (SELECT ur.user_id FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE r.key='salesman') ORDER BY full_name`);
  const customers=await pool.query('SELECT id,code,name FROM customers WHERE is_active=true ORDER BY name');
  return {assignments:result.rows,salesmen:candidates.rows,customers:customers.rows};
}

export async function setSalesmanCustomerAssignment(actorId:string,customerId:string,salesmanUserId:string,assigned:boolean){
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    const salesman=await client.query(`SELECT u.id FROM users u JOIN user_roles ur ON ur.user_id=u.id JOIN roles r ON r.id=ur.role_id
      WHERE u.id=$1 AND u.is_active=true AND r.key='salesman'`,[salesmanUserId]);
    const customer=await client.query('SELECT id FROM customers WHERE id=$1 AND is_active=true',[customerId]);
    if(!salesman.rowCount||!customer.rowCount) throw httpError('Select an active salesman and customer.');
    if(assigned) await client.query(`INSERT INTO customer_salesmen(customer_id,salesman_user_id,assigned_by) VALUES($1,$2,$3) ON CONFLICT DO NOTHING`,[customerId,salesmanUserId,actorId]);
    else await client.query('DELETE FROM customer_salesmen WHERE customer_id=$1 AND salesman_user_id=$2',[customerId,salesmanUserId]);
    await client.query(`INSERT INTO audit_events(actor_user_id,action,target_type,target_id,metadata) VALUES($1,$2,'customer_salesman_access',$3,$4::jsonb)`,
      [actorId,assigned?'salesman.customer_assigned':'salesman.customer_unassigned',`${customerId}:${salesmanUserId}`,JSON.stringify({customerId,salesmanUserId})]);
    await client.query('COMMIT');return {customerId,salesmanUserId,assigned};
  }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
}
