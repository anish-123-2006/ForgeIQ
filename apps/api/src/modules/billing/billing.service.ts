import { pool } from '../../db/index.js';
import { addPaiseSafely, calculateTaxPaise, formatFinancialYear } from './billing.rules.js';

const httpError=(message:string,status=400)=>Object.assign(new Error(message),{status});

export async function listInvoices(){
  const result=await pool.query(`SELECT i.id,i.invoice_number AS "invoiceNumber",i.order_id AS "orderId",i.customer_id AS "customerId",
    c.name AS "customerName",c.state,i.invoice_date AS "invoiceDate",i.financial_year AS "financialYear",i.factory_snapshot AS "factorySnapshot",
    i.customer_snapshot AS "customerSnapshot",i.tax_snapshot AS "taxSnapshot",i.taxable_paise AS "taxablePaise",
    i.cgst_paise AS "cgstPaise",i.sgst_paise AS "sgstPaise",i.igst_paise AS "igstPaise",i.total_paise AS "totalPaise",i.status,
    d.dispatch_number AS "dispatchNumber",d.dispatched_at AS "dispatchedAt",cn.credit_note_number AS "creditNoteNumber",
    COALESCE(json_agg(json_build_object('id',il.id,'productCode',il.product_code,'productName',il.product_name,'hsnCode',il.hsn_code,
      'quantity',il.quantity::text,'quantityBase',il.quantity_base::text,'unitPricePaise',il.unit_price_paise,'taxablePaise',il.taxable_paise,'gstRateBps',il.gst_rate_bps)
      ORDER BY il.created_at) FILTER (WHERE il.id IS NOT NULL),'[]'::json) AS lines
    FROM invoices i JOIN customers c ON c.id=i.customer_id LEFT JOIN invoice_lines il ON il.invoice_id=i.id
    LEFT JOIN dispatches d ON d.invoice_id=i.id LEFT JOIN credit_notes cn ON cn.invoice_id=i.id
    GROUP BY i.id,c.name,c.state,d.dispatch_number,d.dispatched_at,cn.credit_note_number ORDER BY i.created_at DESC LIMIT 250`);
  return result.rows;
}

export async function createInvoice(actorUserId:string,orderId:string){
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    const order=await client.query(`SELECT o.id,o.order_number,o.status,o.customer_id,c.name AS customer_name,c.state,c.state_code,c.gstin,c.billing_address,c.email,c.phone
      FROM sales_orders o JOIN customers c ON c.id=o.customer_id WHERE o.id=$1 FOR UPDATE OF o`,[orderId]);
    if(!order.rows[0]) throw httpError('Sales order not found.',404);
    if(order.rows[0].status!=='approved') throw httpError('Only approved orders can be invoiced.',409);
    const orderLines=await client.query(`SELECT l.id,l.product_variant_id,l.inventory_item_id,l.quantity::text,l.quantity_base::text,l.unit_price_paise,l.line_total_paise,
      pv.code,pv.name,pv.hsn_code,pv.gst_rate_bps FROM sales_order_lines l JOIN product_variants pv ON pv.id=l.product_variant_id
      WHERE l.order_id=$1 ORDER BY l.line_no`,[orderId]);
    if(!orderLines.rowCount) throw httpError('The approved order has no invoice lines.',409);
    const reservations=await client.query(`SELECT order_line_id,quantity_base::text FROM stock_reservations WHERE order_id=$1 AND status='active'`,[orderId]);
    const reservationByLine=new Map(reservations.rows.map((r:any)=>[r.order_line_id,Number(r.quantity_base)]));
    for(const line of orderLines.rows){
      const reservedBase=reservationByLine.get(line.id);
      if(reservedBase===undefined||Math.abs(reservedBase-Number(line.quantity_base))>0.000001){
        throw httpError('Approved order does not have an exact active stock reservation for every line.',409);
      }
    }
    const settings=await client.query(`SELECT * FROM factory_settings WHERE id=1 FOR UPDATE`);
    if(!settings.rows[0]) throw httpError('Factory settings are missing. Run the database seed command first.',500);
    const f=settings.rows[0];
    const businessClock=await client.query("SELECT to_char((now() AT TIME ZONE 'Asia/Kolkata')::date,'YYYY-MM-DD') AS invoice_date");
    const invoiceDateText=String(businessClock.rows[0].invoice_date);
    const invoiceDateForYear=new Date(`${invoiceDateText}T00:00:00.000Z`);
    const fy=formatFinancialYear(invoiceDateForYear,Number(f.financial_year_start_month));
    const sequence=Number(f.next_invoice_sequence);const invoiceNumber=`${f.invoice_prefix}/${fy}/${String(sequence).padStart(5,'0')}`;
    let taxable=0,cgst=0,sgst=0,igst=0;
    const prepared=orderLines.rows.map((line:any)=>{
      const lineTaxable=Number(line.line_total_paise);if(!Number.isSafeInteger(lineTaxable))throw httpError('Invoice line amount is invalid.');
      taxable=addPaiseSafely(taxable,lineTaxable);
      const rate=Number(line.gst_rate_bps??f.gst_rate_bps);
      const intra=String(order.rows[0].state_code??'')===String(f.state_code);
      if(intra){
        const configuredTotal=Number(f.gst_rate_bps);
        const cgstRate=configuredTotal>0?Math.round(rate*Number(f.cgst_rate_bps)/configuredTotal):Math.round(rate/2);
        const sgstRate=rate-cgstRate;
        const c=calculateTaxPaise(lineTaxable,cgstRate);const s=calculateTaxPaise(lineTaxable,sgstRate);
        cgst=addPaiseSafely(cgst,c);sgst=addPaiseSafely(sgst,s);
      } else igst=addPaiseSafely(igst,calculateTaxPaise(lineTaxable,rate));
      return {...line,quantity:Number(line.quantity),quantityBase:Number(line.quantity_base),taxablePaise:lineTaxable,gstRateBps:rate};
    });
    const total=addPaiseSafely(addPaiseSafely(taxable,cgst),addPaiseSafely(sgst,igst));
    const factorySnapshot={factoryName:f.factory_name,gstin:f.gstin,address:f.address,city:f.city,state:f.state,stateCode:f.state_code};
    const customerSnapshot={name:order.rows[0].customer_name,state:order.rows[0].state,stateCode:order.rows[0].state_code,gstin:order.rows[0].gstin,
      billingAddress:order.rows[0].billing_address,email:order.rows[0].email,phone:order.rows[0].phone};
    const taxSnapshot={intraState:String(order.rows[0].state_code??'')===String(f.state_code),gstRateBps:prepared[0]?.gstRateBps??Number(f.gst_rate_bps),
      cgstRateBps:Number(f.cgst_rate_bps),sgstRateBps:Number(f.sgst_rate_bps),igstRateBps:Number(f.igst_rate_bps),note:'Exercise tax configuration; no government filing integration.'};
    const invoice=await client.query(`INSERT INTO invoices(invoice_number,order_id,customer_id,invoice_date,financial_year,factory_snapshot,customer_snapshot,tax_snapshot,
      taxable_paise,cgst_paise,sgst_paise,igst_paise,total_paise,status,created_by)
      VALUES($1,$2,$3,$4::date,$5,$6::jsonb,$7::jsonb,$8::jsonb,$9,$10,$11,$12,$13,'issued',$14)
      RETURNING id,invoice_number AS "invoiceNumber",taxable_paise AS "taxablePaise",cgst_paise AS "cgstPaise",sgst_paise AS "sgstPaise",igst_paise AS "igstPaise",total_paise AS "totalPaise",financial_year AS "financialYear"`,
    [invoiceNumber,orderId,order.rows[0].customer_id,invoiceDateText,fy,JSON.stringify(factorySnapshot),JSON.stringify(customerSnapshot),JSON.stringify(taxSnapshot),taxable,cgst,sgst,igst,total,actorUserId]);
    for(const line of prepared){
      await client.query(`INSERT INTO invoice_lines(invoice_id,order_line_id,product_variant_id,inventory_item_id,product_code,product_name,hsn_code,quantity,quantity_base,unit_price_paise,taxable_paise,gst_rate_bps)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,[invoice.rows[0].id,line.id,line.product_variant_id,line.inventory_item_id,line.code,line.name,line.hsn_code,line.quantity,line.quantityBase,line.unit_price_paise,line.taxablePaise,line.gstRateBps]);
    }
    await client.query(`UPDATE factory_settings SET next_invoice_sequence=next_invoice_sequence+1,updated_at=now() WHERE id=1`);
    await client.query(`UPDATE sales_orders SET status='invoiced',updated_at=now() WHERE id=$1`,[orderId]);
    await client.query(`INSERT INTO order_status_history(order_id,from_status,to_status,changed_by,reason) VALUES($1,'approved','invoiced',$2,$3)`,[orderId,actorUserId,`Invoice ${invoiceNumber} generated`]);
    await client.query(`INSERT INTO audit_events(actor_user_id,action,target_type,target_id,metadata) VALUES($1,'billing.invoice_issued','invoice',$2,$3::jsonb)`,
      [actorUserId,invoice.rows[0].id,JSON.stringify({invoiceNumber,orderId,orderNumber:order.rows[0].order_number,financialYear:fy,taxablePaise:taxable,totalPaise:total})]);
    await client.query('COMMIT');return invoice.rows[0];
  }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
}

export async function createDispatch(actorUserId:string,invoiceId:string,notes=''){
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    const invoice=await client.query(`SELECT i.id,i.invoice_number,i.order_id,i.status,o.status AS order_status FROM invoices i JOIN sales_orders o ON o.id=i.order_id WHERE i.id=$1 FOR UPDATE OF i,o`,[invoiceId]);
    if(!invoice.rows[0]) throw httpError('Invoice not found.',404);
    if(invoice.rows[0].status!=='issued'||invoice.rows[0].order_status!=='invoiced') throw httpError('Only an issued, invoiced order can be dispatched.',409);
    const lines=await client.query(`SELECT il.id AS invoice_line_id,il.inventory_item_id,il.quantity::text AS quantity,il.quantity_base::text AS quantity_base,i.base_unit_id,i.name
      FROM invoice_lines il JOIN inventory_items i ON i.id=il.inventory_item_id WHERE il.invoice_id=$1 ORDER BY il.inventory_item_id`,[invoiceId]);
    const itemIds=[...new Set(lines.rows.map((line:any)=>line.inventory_item_id))].sort();
    for(const id of itemIds) await client.query('SELECT id FROM inventory_items WHERE id=$1 FOR UPDATE',[id]);
    const requiredByItem=new Map<string,{quantity:number;name:string}>();
    for(const line of lines.rows){
      const current=requiredByItem.get(line.inventory_item_id)??{quantity:0,name:line.name};
      current.quantity+=Number(line.quantity_base);requiredByItem.set(line.inventory_item_id,current);
    }
    for(const [itemId,required] of requiredByItem){
      const reserved=await client.query(`SELECT COALESCE(SUM(quantity_base),0)::text AS qty FROM stock_reservations WHERE order_id=$1 AND inventory_item_id=$2 AND status='active'`,[invoice.rows[0].order_id,itemId]);
      const available=await client.query(`SELECT COALESCE(SUM(quantity_base),0)::text AS qty FROM stock_movements WHERE inventory_item_id=$1`,[itemId]);
      if(Number(reserved.rows[0].qty)+0.000001<required.quantity) throw httpError(`The reservation for ${required.name} is missing or incomplete.`,409);
      if(Number(available.rows[0].qty)+0.000001<required.quantity) throw httpError(`Insufficient physical stock for ${required.name}.`,409);
    }
    const seq=await client.query("SELECT nextval('forgeiq_dispatch_number_seq') AS n");const dispatchNumber=`DSP-${new Date().getFullYear()}-${String(seq.rows[0].n).padStart(5,'0')}`;
    const dispatch=await client.query(`INSERT INTO dispatches(dispatch_number,invoice_id,dispatched_by,notes) VALUES($1,$2,$3,$4) RETURNING id,dispatch_number AS "dispatchNumber"`,[dispatchNumber,invoiceId,actorUserId,notes]);
    for(const line of lines.rows){
      const baseQty=Number(line.quantity_base);
      const lineInsert=await client.query(`INSERT INTO dispatch_lines(dispatch_id,invoice_line_id,inventory_item_id,quantity_base,base_unit_id)
        VALUES($1,$2,$3,$4,$5) RETURNING id`,[dispatch.rows[0].id,line.invoice_line_id,line.inventory_item_id,baseQty,line.base_unit_id]);
      await client.query(`INSERT INTO stock_movements(inventory_item_id,movement_type,quantity_base,base_unit_id,source_type,source_id,source_line_id,actor_user_id,note)
        VALUES($1,'dispatch',$2,$3,'dispatch',$4,$5,$6,$7)`,[line.inventory_item_id,-baseQty,line.base_unit_id,dispatch.rows[0].id,lineInsert.rows[0].id,actorUserId,`Dispatch for ${invoice.rows[0].invoice_number}`]);
    }
    await client.query(`UPDATE stock_reservations SET status='consumed',updated_at=now() WHERE order_id=$1 AND status='active'`,[invoice.rows[0].order_id]);
    await client.query(`UPDATE sales_orders SET status='dispatched',updated_at=now() WHERE id=$1`,[invoice.rows[0].order_id]);
    await client.query(`INSERT INTO order_status_history(order_id,from_status,to_status,changed_by,reason) VALUES($1,'invoiced','dispatched',$2,$3)`,[invoice.rows[0].order_id,actorUserId,`Dispatch ${dispatchNumber} posted`]);
    await client.query(`INSERT INTO audit_events(actor_user_id,action,target_type,target_id,metadata) VALUES($1,'billing.dispatch_posted','dispatch',$2,$3::jsonb)`,
      [actorUserId,dispatch.rows[0].id,JSON.stringify({dispatchNumber,invoiceId,invoiceNumber:invoice.rows[0].invoice_number,lineCount:lines.rowCount})]);
    await client.query('COMMIT');return {dispatchId:dispatch.rows[0].id,dispatchNumber,status:'dispatched',movementCount:lines.rowCount};
  }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
}

export async function issueCreditNote(actorUserId:string,invoiceId:string,reason:string){
  if(!reason.trim()) throw httpError('A reason is required for a credit note.');
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    const invoice=await client.query(`SELECT i.*,o.status AS order_status FROM invoices i JOIN sales_orders o ON o.id=i.order_id WHERE i.id=$1 FOR UPDATE OF i,o`,[invoiceId]);
    if(!invoice.rows[0]) throw httpError('Invoice not found.',404);
    if(invoice.rows[0].status!=='issued') throw httpError('Only an issued invoice can be credited.',409);
    const existing=await client.query('SELECT id FROM credit_notes WHERE invoice_id=$1',[invoiceId]);if(existing.rowCount) throw httpError('A credit note already exists for this invoice.',409);
    const seq=await client.query("SELECT nextval('forgeiq_credit_note_seq') AS n");const number=`CN-${new Date().getFullYear()}-${String(seq.rows[0].n).padStart(5,'0')}`;
    const note=await client.query(`INSERT INTO credit_notes(credit_note_number,invoice_id,reason,taxable_paise,cgst_paise,sgst_paise,igst_paise,total_paise,created_by)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id,credit_note_number AS "creditNoteNumber"`,
      [number,invoiceId,reason.trim(),invoice.rows[0].taxable_paise,invoice.rows[0].cgst_paise,invoice.rows[0].sgst_paise,invoice.rows[0].igst_paise,invoice.rows[0].total_paise,actorUserId]);
    await client.query(`UPDATE invoices SET status='credited' WHERE id=$1`,[invoiceId]);
    if(invoice.rows[0].order_status!=='dispatched'){
      await client.query(`UPDATE stock_reservations SET status='released',updated_at=now() WHERE order_id=$1 AND status='active'`,[invoice.rows[0].order_id]);
      await client.query(`UPDATE sales_orders SET status='cancelled',updated_at=now() WHERE id=$1`,[invoice.rows[0].order_id]);
      await client.query(`INSERT INTO order_status_history(order_id,from_status,to_status,changed_by,reason) VALUES($1,$2,'cancelled',$3,$4)`,
        [invoice.rows[0].order_id,invoice.rows[0].order_status,actorUserId,`Cancelled by credit note ${number}`]);
    }
    await client.query(`INSERT INTO audit_events(actor_user_id,action,target_type,target_id,metadata) VALUES($1,'billing.credit_note_issued','credit_note',$2,$3::jsonb)`,
      [actorUserId,note.rows[0].id,JSON.stringify({creditNoteNumber:number,invoiceId,reason,dispatched:invoice.rows[0].order_status==='dispatched'})]);
    await client.query('COMMIT');return {...note.rows[0],totalPaise:Number(invoice.rows[0].total_paise),inventoryReturnRequired:invoice.rows[0].order_status==='dispatched'};
  }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
}
