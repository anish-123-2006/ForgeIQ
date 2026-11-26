import { pool } from '../../db/index.js';
import { convertQuantity } from '../units/units.service.js';

const httpError = (message: string, status = 400) => Object.assign(new Error(message), { status });
export interface BomComponentInput { inventoryItemId: string; quantity: number; unitId: string }

async function validateComponents(client: any, components: BomComponentInput[]) {
  if (!components.length) throw httpError('A BOM version must contain at least one component.');
  const unique = new Set<string>();
  const prepared: Array<{ itemId: string; quantity: number; unitId: string; componentType: 'material'|'packaging' }> = [];
  for (const component of components) {
    if (unique.has(component.inventoryItemId)) throw httpError('A BOM can contain an inventory item only once. Combine its required quantity into one line.');
    unique.add(component.inventoryItemId);
    if (!Number.isFinite(component.quantity) || component.quantity <= 0) throw httpError('BOM component quantities must be greater than zero.');
    const item = await client.query(`SELECT id,item_type,base_unit_id,is_active FROM inventory_items WHERE id=$1`, [component.inventoryItemId]);
    if (!item.rows[0]?.is_active) throw httpError('BOM components must reference active inventory items.');
    if (!['raw_material','packaging'].includes(item.rows[0].item_type)) throw httpError('BOM components must be raw materials or packaging items.');
    // This verifies unit dimension and conversion path. The version keeps the entered unit/quantity for a human-readable BOM.
    await convertQuantity(client, component.quantity, component.unitId, item.rows[0].base_unit_id);
    prepared.push({ itemId: component.inventoryItemId, quantity: component.quantity, unitId: component.unitId,
      componentType: item.rows[0].item_type === 'packaging' ? 'packaging' : 'material' });
  }
  return prepared;
}

export async function listBoms() {
  const result = await pool.query(`SELECT h.id,h.code,h.name,h.description,h.is_active AS "isActive",
    v.id AS "activeVersionId",v.version_no AS "activeVersionNo",v.expected_good_output::text AS "expectedGoodOutput",
    v.batch_quantity::text AS "batchQuantity",v.effective_from AS "effectiveFrom",v.status AS "versionStatus",
    pv.id AS "productVariantId",pv.code AS "variantCode",pv.name AS "variantName",pf.name AS "familyName",
    COALESCE((SELECT json_agg(json_build_object('id',c.id,'itemId',c.inventory_item_id,'itemCode',i.code,'itemName',i.name,
      'quantity',c.quantity::text,'unitId',c.unit_id,'unitCode',u.code,'componentType',c.component_type) ORDER BY c.line_no)
      FROM bom_components c JOIN inventory_items i ON i.id=c.inventory_item_id JOIN units u ON u.id=c.unit_id WHERE c.bom_version_id=v.id),'[]'::json) AS components,
    COALESCE((SELECT json_agg(json_build_object('id',bv.id,'versionNo',bv.version_no,'status',bv.status,'expectedGoodOutput',bv.expected_good_output::text,
      'batchQuantity',bv.batch_quantity::text,'effectiveFrom',bv.effective_from,'effectiveTo',bv.effective_to,'createdAt',bv.created_at,
      'components',COALESCE((SELECT json_agg(json_build_object('itemId',bc.inventory_item_id,'itemCode',bi.code,'itemName',bi.name,
        'quantity',bc.quantity::text,'unitCode',bu.code,'componentType',bc.component_type) ORDER BY bc.line_no)
        FROM bom_components bc JOIN inventory_items bi ON bi.id=bc.inventory_item_id JOIN units bu ON bu.id=bc.unit_id WHERE bc.bom_version_id=bv.id),'[]'::json)) ORDER BY bv.version_no DESC)
      FROM bom_versions bv WHERE bv.bom_header_id=h.id),'[]'::json) AS versions
    FROM bom_headers h JOIN product_variants pv ON pv.id=h.product_variant_id JOIN product_families pf ON pf.id=pv.family_id
    LEFT JOIN bom_versions v ON v.bom_header_id=h.id AND v.status='active'
    ORDER BY h.name`);
  return result.rows;
}

export async function createBom(actorUserId: string, input: {
  code: string; name: string; productVariantId: string; description?: string; batchQuantity: number;
  expectedGoodOutput: number; effectiveFrom?: string | null; notes?: string; components: BomComponentInput[];
}) {
  if (!input.batchQuantity || input.batchQuantity <= 0 || !input.expectedGoodOutput || input.expectedGoodOutput <= 0) throw httpError('Batch quantity and expected output must be positive.');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const variant = await client.query(`SELECT pv.id,pv.name FROM product_variants pv WHERE pv.id=$1 AND pv.is_active=true FOR SHARE`, [input.productVariantId]);
    if (!variant.rows[0]) throw httpError('Select an active product variant.');
    const prepared = await validateComponents(client, input.components);
    const header = await client.query(`INSERT INTO bom_headers(code,name,product_variant_id,description,created_by)
      VALUES($1,$2,$3,$4,$5) RETURNING id,code,name`, [input.code.toUpperCase(), input.name, input.productVariantId, input.description ?? '', actorUserId]);
    const version = await client.query(`INSERT INTO bom_versions(bom_header_id,version_no,status,batch_quantity,expected_good_output,effective_from,notes,created_by)
      VALUES($1,1,'draft',$2,$3,$4,$5,$6) RETURNING id,version_no AS "versionNo",status`,
    [header.rows[0].id, input.batchQuantity, input.expectedGoodOutput, input.effectiveFrom ?? null, input.notes ?? '', actorUserId]);
    for (let index=0; index<prepared.length; index++) {
      const line = prepared[index]!;
      await client.query(`INSERT INTO bom_components(bom_version_id,line_no,inventory_item_id,quantity,unit_id,component_type)
        VALUES($1,$2,$3,$4,$5,$6)`, [version.rows[0].id, index+1, line.itemId, line.quantity, line.unitId, line.componentType]);
    }
    await client.query(`INSERT INTO audit_events(actor_user_id,action,target_type,target_id,metadata) VALUES($1,'bom.created','bom',$2,$3::jsonb)`,
      [actorUserId, header.rows[0].id, JSON.stringify({ code: input.code, productVariantId: input.productVariantId, versionNo: 1, componentCount: prepared.length })]);
    await client.query('COMMIT');
    return { ...header.rows[0], draftVersion: version.rows[0] };
  } catch (error) { await client.query('ROLLBACK'); throw error; }
  finally { client.release(); }
}

export async function createBomVersion(actorUserId: string, bomId: string, input: {
  batchQuantity: number; expectedGoodOutput: number; effectiveFrom?: string | null; notes?: string; components: BomComponentInput[];
}) {
  if (input.batchQuantity <= 0 || input.expectedGoodOutput <= 0) throw httpError('Batch quantity and expected output must be positive.');
  const client=await pool.connect();
  try {
    await client.query('BEGIN');
    const header=await client.query('SELECT id,code FROM bom_headers WHERE id=$1 AND is_active=true FOR UPDATE',[bomId]);
    if(!header.rows[0]) throw httpError('BOM not found or inactive.',404);
    const prepared=await validateComponents(client,input.components);
    const max=await client.query('SELECT COALESCE(MAX(version_no),0)+1 AS next FROM bom_versions WHERE bom_header_id=$1',[bomId]);
    const next=Number(max.rows[0].next);
    const version=await client.query(`INSERT INTO bom_versions(bom_header_id,version_no,status,batch_quantity,expected_good_output,effective_from,notes,created_by)
      VALUES($1,$2,'draft',$3,$4,$5,$6,$7) RETURNING id,version_no AS "versionNo",status`,
    [bomId,next,input.batchQuantity,input.expectedGoodOutput,input.effectiveFrom??null,input.notes??'',actorUserId]);
    for(let index=0;index<prepared.length;index++){
      const line=prepared[index]!;
      await client.query(`INSERT INTO bom_components(bom_version_id,line_no,inventory_item_id,quantity,unit_id,component_type) VALUES($1,$2,$3,$4,$5,$6)`,
      [version.rows[0].id,index+1,line.itemId,line.quantity,line.unitId,line.componentType]);
    }
    await client.query(`INSERT INTO audit_events(actor_user_id,action,target_type,target_id,metadata) VALUES($1,'bom.version_created','bom_version',$2,$3::jsonb)`,
    [actorUserId,version.rows[0].id,JSON.stringify({bomId,versionNo:next,componentCount:prepared.length})]);
    await client.query('COMMIT');return version.rows[0];
  }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
}

export async function activateBomVersion(actorUserId: string, bomId: string, versionId: string) {
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    await client.query('SELECT id FROM bom_headers WHERE id=$1 FOR UPDATE',[bomId]);
    const version=await client.query(`SELECT id,version_no FROM bom_versions WHERE id=$1 AND bom_header_id=$2 AND status='draft' FOR UPDATE`,[versionId,bomId]);
    if(!version.rows[0]) throw httpError('Only a draft version belonging to this BOM can be activated.',409);
    const lines=await client.query('SELECT COUNT(*)::int AS count FROM bom_components WHERE bom_version_id=$1',[versionId]);
    if(Number(lines.rows[0].count)===0) throw httpError('A BOM version needs at least one component before activation.');
    await client.query(`UPDATE bom_versions SET status='retired',effective_to=CURRENT_DATE,updated_at=now() WHERE bom_header_id=$1 AND status='active'`,[bomId]);
    await client.query(`UPDATE bom_versions SET status='active',activated_by=$2,activated_at=now(),effective_from=COALESCE(effective_from,CURRENT_DATE),updated_at=now() WHERE id=$1`,[versionId,actorUserId]);
    await client.query(`INSERT INTO audit_events(actor_user_id,action,target_type,target_id,metadata) VALUES($1,'bom.version_activated','bom_version',$2,$3::jsonb)`,
      [actorUserId,versionId,JSON.stringify({bomId,versionNo:version.rows[0].version_no})]);
    await client.query('COMMIT');return {bomId,versionId,versionNo:version.rows[0].version_no,status:'active'};
  }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
}
