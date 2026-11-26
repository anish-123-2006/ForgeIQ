import { pool } from '../../db/index.js';
import { convertQuantity } from '../units/units.service.js';
import { exceedsTolerance, percentageVariance } from './production.rules.js';

const httpError = (message: string, status = 400) => Object.assign(new Error(message), { status });
export interface ActualMaterialLine { inventoryItemId: string; actualQuantity: number; actualUnitId: string }

export async function listProductionRuns() {
  const result = await pool.query(`SELECT r.id,r.run_number AS "runNumber",r.status,r.batch_count::text AS "batchCount",
    r.expected_output::text AS "expectedOutput",r.good_output::text AS "goodOutput",r.tolerance_pct::text AS "tolerancePct",
    r.created_at AS "createdAt",r.posted_at AS "postedAt",pv.name AS "productName",pv.code AS "productCode",
    h.code AS "bomCode",v.version_no AS "bomVersionNo",u.full_name AS "createdByName",
    COALESCE((SELECT json_agg(json_build_object('id',l.id,'itemId',l.inventory_item_id,'itemCode',i.code,'itemName',i.name,
      'actualQuantity',l.actual_quantity::text,'actualUnitId',l.actual_unit_id,'actualBaseQuantity',l.actual_base_quantity::text,
      'componentType',l.component_type) ORDER BY i.name) FROM production_run_lines l JOIN inventory_items i ON i.id=l.inventory_item_id WHERE l.production_run_id=r.id),'[]'::json) AS lines,
    COALESCE((SELECT json_agg(json_build_object('id',e.id,'type',e.exception_type,'expected',e.expected_value::text,'actual',e.actual_value::text,
      'variancePct',e.variance_pct::text,'severity',e.severity,'status',e.status,'reason',e.reason) ORDER BY e.created_at)
      FROM production_exceptions e WHERE e.production_run_id=r.id),'[]'::json) AS exceptions
    FROM production_runs r JOIN product_variants pv ON pv.id=r.product_variant_id JOIN bom_versions v ON v.id=r.bom_version_id
    JOIN bom_headers h ON h.id=v.bom_header_id LEFT JOIN users u ON u.id=r.created_by
    ORDER BY r.created_at DESC LIMIT 100`);
  return result.rows;
}

export async function createProductionRun(actorUserId: string, input: {
  bomVersionId: string; batchCount: number; goodOutput: number; notes?: string; actualLines: ActualMaterialLine[];
}) {
  if (!Number.isFinite(input.batchCount) || input.batchCount <= 0) throw httpError('Batch count must be greater than zero.');
  if (!Number.isFinite(input.goodOutput) || input.goodOutput < 0) throw httpError('Good output must be zero or greater.');
  if (!input.actualLines.length) throw httpError('Enter actual material and packaging consumption.');
  const client=await pool.connect();
  try {
    await client.query('BEGIN');
    const bom=await client.query(`SELECT v.id,v.version_no,v.batch_quantity::text AS batch_quantity,v.expected_good_output::text AS expected_output,
      v.status,h.id AS header_id,h.code AS bom_code,pv.id AS variant_id,pv.name AS variant_name,pv.inventory_item_id AS output_item_id,
      oi.base_unit_id AS output_unit_id,s.variance_tolerance_pct::text AS tolerance_pct
      FROM bom_versions v JOIN bom_headers h ON h.id=v.bom_header_id JOIN product_variants pv ON pv.id=h.product_variant_id
      JOIN inventory_items oi ON oi.id=pv.inventory_item_id CROSS JOIN factory_settings s
      WHERE v.id=$1 AND v.status='active' AND h.is_active=true AND pv.is_active=true AND oi.is_active=true FOR SHARE OF v,h,pv,oi`,[input.bomVersionId]);
    if(!bom.rows[0]) throw httpError('Select an active BOM version and active product variant.',409);
    const components=await client.query(`SELECT c.inventory_item_id,c.quantity::text AS quantity,c.unit_id,c.component_type,i.id AS item_id,i.code AS item_code,i.name,i.base_unit_id,i.is_active,
      iu.code AS unit_code,bu.code AS base_unit_code
      FROM bom_components c JOIN inventory_items i ON i.id=c.inventory_item_id JOIN units iu ON iu.id=c.unit_id JOIN units bu ON bu.id=i.base_unit_id
      WHERE c.bom_version_id=$1 ORDER BY c.line_no`,[input.bomVersionId]);
    if(!components.rowCount) throw httpError('The active BOM has no components.');
    if(input.actualLines.length!==components.rows.length) throw httpError('Provide actual consumption for every BOM component.');
    const actualById=new Map(input.actualLines.map(line=>[line.inventoryItemId,line]));
    if(actualById.size!==input.actualLines.length) throw httpError('Duplicate inventory item in actual consumption.');
    const prepared=[] as Array<{itemId:string;qty:number;unitId:string;baseQty:number;componentType:string;expectedBase:number;name:string;baseUnitId:string}>;
    for(const component of components.rows){
      if(!component.is_active) throw httpError(`BOM component ${component.name} is inactive.`);
      const actual=actualById.get(component.inventory_item_id);
      if(!actual) throw httpError(`Actual consumption is missing for ${component.name}.`);
      if(!Number.isFinite(actual.actualQuantity)||actual.actualQuantity<=0) throw httpError(`Actual quantity for ${component.name} must be positive.`);
      const actualBase=await convertQuantity(client,actual.actualQuantity,actual.actualUnitId,component.base_unit_id);
      const perBatchBase=await convertQuantity(client,Number(component.quantity),component.unit_id,component.base_unit_id);
      prepared.push({itemId:component.inventory_item_id,qty:actual.actualQuantity,unitId:actual.actualUnitId,baseQty:actualBase,
        componentType:component.component_type,expectedBase:perBatchBase*input.batchCount,name:component.name,baseUnitId:component.base_unit_id});
    }
    const expectedOutput=Number(bom.rows[0].expected_output)*input.batchCount;
    if(input.goodOutput<=0) throw httpError('Record at least one good finished unit before creating a production run.');
    const seq=await client.query("SELECT nextval('forgeiq_production_run_seq') AS n");
    const runNumber=`RUN-${new Date().getFullYear()}-${String(seq.rows[0].n).padStart(5,'0')}`;
    const snapshot={bomCode:bom.rows[0].bom_code,bomVersionNo:Number(bom.rows[0].version_no),productVariantId:bom.rows[0].variant_id,
      productName:bom.rows[0].variant_name,batchCount:input.batchCount,expectedOutput,components:components.rows.map((c:any)=>({inventoryItemId:c.inventory_item_id,itemCode:c.item_code,
        name:c.name,quantity:Number(c.quantity),unitId:c.unit_id,unitCode:c.unit_code,componentType:c.component_type}))};
    const run=await client.query(`INSERT INTO production_runs(run_number,product_variant_id,bom_version_id,bom_snapshot,batch_count,expected_output,good_output,tolerance_pct,notes,created_by)
      VALUES($1,$2,$3,$4::jsonb,$5,$6,$7,$8,$9,$10) RETURNING id,run_number AS "runNumber",status,expected_output AS "expectedOutput"`,
    [runNumber,bom.rows[0].variant_id,input.bomVersionId,JSON.stringify(snapshot),input.batchCount,expectedOutput,input.goodOutput,bom.rows[0].tolerance_pct,input.notes??'',actorUserId]);
    for(const line of prepared){
      await client.query(`INSERT INTO production_run_lines(production_run_id,inventory_item_id,actual_quantity,actual_unit_id,actual_base_quantity,component_type)
        VALUES($1,$2,$3,$4,$5,$6)`,[run.rows[0].id,line.itemId,line.qty,line.unitId,line.baseQty,line.componentType]);
    }
    await client.query(`INSERT INTO audit_events(actor_user_id,action,target_type,target_id,metadata) VALUES($1,'production.run_draft_created','production_run',$2,$3::jsonb)`,
      [actorUserId,run.rows[0].id,JSON.stringify({runNumber,bomVersionId:input.bomVersionId,batchCount:input.batchCount,expectedOutput,goodOutput:input.goodOutput})]);
    await client.query('COMMIT');return run.rows[0];
  }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
}

export async function postProductionRun(actorUserId: string, runId: string) {
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    const run=await client.query(`SELECT r.*,pv.inventory_item_id AS output_item_id,i.base_unit_id AS output_unit_id
      FROM production_runs r JOIN product_variants pv ON pv.id=r.product_variant_id JOIN inventory_items i ON i.id=pv.inventory_item_id
      WHERE r.id=$1 FOR UPDATE OF r`,[runId]);
    if(!run.rows[0]) throw httpError('Production run not found.',404);
    if(run.rows[0].status!=='draft') throw httpError('Only draft production runs can be posted.',409);
    const lines=await client.query(`SELECT l.*,i.name,i.base_unit_id FROM production_run_lines l JOIN inventory_items i ON i.id=l.inventory_item_id
      WHERE l.production_run_id=$1 ORDER BY l.inventory_item_id`,[runId]);
    if(!lines.rowCount) throw httpError('Production run has no actual consumption lines.',409);
    // Stable lock order avoids deadlocks between concurrent runs consuming overlapping items.
    const lockIds=[...lines.rows.map((line:any)=>line.inventory_item_id),run.rows[0].output_item_id].filter((id:string,i:number,a:string[])=>a.indexOf(id)===i).sort();
    for(const id of lockIds) await client.query('SELECT id FROM inventory_items WHERE id=$1 FOR UPDATE',[id]);
    for(const line of lines.rows){
      const onHand=await client.query(`SELECT COALESCE(SUM(quantity_base),0)::text AS qty FROM stock_movements WHERE inventory_item_id=$1`,[line.inventory_item_id]);
      const reserved=await client.query(`SELECT COALESCE(SUM(quantity_base),0)::text AS qty FROM stock_reservations WHERE inventory_item_id=$1 AND status='active'`,[line.inventory_item_id]);
      const available=Number(onHand.rows[0].qty)-Number(reserved.rows[0].qty);
      if(Number(line.actual_base_quantity)>available+0.000001) throw httpError(`Insufficient available stock for ${line.name}: ${available} available, ${line.actual_base_quantity} required.`,409);
    }
    const packUnit=await client.query("SELECT id FROM units WHERE code='pkt' AND is_active=true");
    if(!packUnit.rows[0]) throw httpError('Packet unit is missing. Run the unit seed command first.',500);
    const outputBaseQuantity=await convertQuantity(client,Number(run.rows[0].good_output),packUnit.rows[0].id,run.rows[0].output_unit_id);
    if(!Number.isFinite(outputBaseQuantity)||outputBaseQuantity<=0) throw httpError('Finished output cannot be converted to the product inventory base unit.');
    const tol=Number(run.rows[0].tolerance_pct);
    const exceptions:Array<{type:string;expected:number;actual:number;variance:number|null;severity:string}> = [];
    const expectedOutput=Number(run.rows[0].expected_output),goodOutput=Number(run.rows[0].good_output);
    const yieldVariance=percentageVariance(expectedOutput,goodOutput);
    if(exceedsTolerance(yieldVariance,tol)) exceptions.push({type:'yield',expected:expectedOutput,actual:goodOutput,variance:yieldVariance,severity:Math.abs(yieldVariance)>=10?'critical':'warning'});
    const snapshot=run.rows[0].bom_snapshot as any;
    for(const line of lines.rows){
      const component=(snapshot.components as any[]).find((c:any)=>c.inventoryItemId===line.inventory_item_id);
      const expected=Number(component.quantity)*Number(run.rows[0].batch_count);
      const baseExpected=await convertQuantity(client,expected,component.unitId,line.base_unit_id);
      const actual=Number(line.actual_base_quantity);
      const variance=percentageVariance(baseExpected,actual);
      if(exceedsTolerance(variance,tol)) exceptions.push({type:`material:${component.itemCode}`,expected:baseExpected,actual,variance,severity:Math.abs(variance)>=10?'critical':'warning'});
      await client.query(`INSERT INTO stock_movements(inventory_item_id,movement_type,quantity_base,base_unit_id,source_type,source_id,source_line_id,actor_user_id,note)
        VALUES($1,'production_issue',$2,$3,'production_run',$4,$5,$6,$7)`,
      [line.inventory_item_id,-actual,line.base_unit_id,runId,line.id,actorUserId,`Actual issue for ${run.rows[0].run_number}`]);
    }
    // Packaging capacity is checked against configured carton -> packet conversion, but the benchmark input is not rewritten.
    const carton=snapshot.components.find((c:any)=>/carton/i.test(c.name));
    if(carton){
      const cartonLine=lines.rows.find((line:any)=>line.inventory_item_id===carton.inventoryItemId);
      if(cartonLine){
        const cap=await convertQuantity(client,Number(cartonLine.actual_quantity),cartonLine.actual_unit_id,
          (await client.query(`SELECT id FROM units WHERE code='pkt' AND is_active=true`)).rows[0]?.id ?? cartonLine.actual_unit_id).catch(()=>null);
        if(cap!==null && goodOutput>cap+0.000001) exceptions.push({type:'packaging_capacity',expected:cap,actual:goodOutput,variance:(goodOutput-cap)/Math.max(cap,1)*100,severity:'warning'});
      }
    }
    await client.query(`INSERT INTO stock_movements(inventory_item_id,movement_type,quantity_base,base_unit_id,source_type,source_id,source_line_id,actor_user_id,note)
      VALUES($1,'production_output',$2,$3,'production_run',$4,'output',$5,$6)`,
    [run.rows[0].output_item_id,outputBaseQuantity,run.rows[0].output_unit_id,runId,actorUserId,`Finished output from ${run.rows[0].run_number}`]);
    for(const exception of exceptions){
      const createdException = await client.query(`INSERT INTO production_exceptions(production_run_id,exception_type,expected_value,actual_value,variance_pct,severity)
        VALUES($1,$2,$3,$4,$5,$6) RETURNING id`,[runId,exception.type,exception.expected,exception.actual,exception.variance,exception.severity]);
      await client.query(`INSERT INTO production_exception_events(exception_id,from_status,to_status,comment,actor_user_id)
        VALUES($1,NULL,'open','Exception generated from verified production-run measurements.',$2)`,[createdException.rows[0].id,actorUserId]);
    }
    await client.query(`UPDATE production_runs SET status='posted',posted_by=$2,posted_at=now() WHERE id=$1`,[runId,actorUserId]);
    await client.query(`INSERT INTO audit_events(actor_user_id,action,target_type,target_id,metadata) VALUES($1,'production.run_posted','production_run',$2,$3::jsonb)`,
      [actorUserId,runId,JSON.stringify({runNumber:run.rows[0].run_number,materialMovements:lines.rowCount,goodOutput,exceptions:exceptions.map(e=>e.type)})]);
    await client.query('COMMIT');return {runId,runNumber:run.rows[0].run_number,status:'posted',materialMovements:lines.rowCount,goodOutput,outputBaseQuantity,exceptions};
  }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
}

export async function updateProductionException(actorUserId:string,exceptionId:string,input:{reason?:string;acknowledge?:boolean}){
  const result=await pool.query(`UPDATE production_exceptions SET reason=CASE WHEN $2::boolean THEN $3 ELSE reason END,
    status=CASE WHEN $4::boolean THEN 'acknowledged' ELSE 'explained' END,reviewed_by=$5,reviewed_at=now()
    WHERE id=$1 AND status IN ('open','explained') RETURNING id,production_run_id AS "runId",exception_type AS type,status,reason`,
  [exceptionId,Object.hasOwn(input,'reason'),input.reason??null,Boolean(input.acknowledge),actorUserId]);
  if(!result.rowCount) throw httpError('Exception not found or cannot be updated in its current status.',404);
  await pool.query(`INSERT INTO audit_events(actor_user_id,action,target_type,target_id,metadata) VALUES($1,$2,'production_exception',$3,$4::jsonb)`,
    [actorUserId,input.acknowledge?'production.exception_acknowledged':'production.exception_explained',exceptionId,JSON.stringify({reason:input.reason??null})]);
  return result.rows[0];
}

export async function reverseProductionRun(actorUserId:string,runId:string,reason:string){
  if(!reason.trim()) throw httpError('A reversal reason is required.');
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    const run=await client.query(`SELECT id,run_number,status FROM production_runs WHERE id=$1 FOR UPDATE`,[runId]);
    if(!run.rows[0]) throw httpError('Production run not found.',404);
    if(run.rows[0].status!=='posted') throw httpError('Only a posted production run can be reversed.',409);
    const original=await client.query(`SELECT id,inventory_item_id,quantity_base::text AS quantity,base_unit_id,note
      FROM stock_movements WHERE source_type='production_run' AND source_id=$1 ORDER BY inventory_item_id,id`,[runId]);
    if(!original.rowCount) throw httpError('No original stock movements exist for this run.',409);
    const itemIds=[...new Set(original.rows.map((m:any)=>m.inventory_item_id))].sort();
    for(const itemId of itemIds) await client.query('SELECT id FROM inventory_items WHERE id=$1 FOR UPDATE',[itemId]);
    for(const movement of original.rows){
      const inverse=-Number(movement.quantity);
      if(inverse<0){
        const balance=await client.query('SELECT COALESCE(SUM(quantity_base),0)::text AS qty FROM stock_movements WHERE inventory_item_id=$1',[movement.inventory_item_id]);
        const reserved=await client.query(`SELECT COALESCE(SUM(quantity_base),0)::text AS qty FROM stock_reservations WHERE inventory_item_id=$1 AND status='active'`,[movement.inventory_item_id]);
        const remaining=Number(balance.rows[0].qty)+inverse;
        if(remaining+0.000001<Number(reserved.rows[0].qty)) throw httpError('This production run cannot be reversed because its finished stock is no longer available (it may have been reserved or dispatched).',409);
        if(remaining< -0.000001) throw httpError('This production run cannot be reversed because stock created by the run has already been consumed.',409);
      }
      await client.query(`INSERT INTO stock_movements(inventory_item_id,movement_type,quantity_base,base_unit_id,source_type,source_id,source_line_id,actor_user_id,note)
        VALUES($1,'reversal',$2,$3,'production_run_reversal',$4,$5,$6,$7)`,
      [movement.inventory_item_id,inverse,movement.base_unit_id,runId,movement.id,actorUserId,`Reversal of ${run.rows[0].run_number}: ${reason.trim()}`]);
    }
    await client.query(`UPDATE production_runs SET status='reversed' WHERE id=$1`,[runId]);
    await client.query(`INSERT INTO audit_events(actor_user_id,action,target_type,target_id,metadata) VALUES($1,'production.run_reversed','production_run',$2,$3::jsonb)`,
      [actorUserId,runId,JSON.stringify({runNumber:run.rows[0].run_number,reason:reason.trim(),reversalMovementCount:original.rowCount})]);
    await client.query('COMMIT');return {runId,runNumber:run.rows[0].run_number,status:'reversed',reversalMovementCount:original.rowCount};
  }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
}
