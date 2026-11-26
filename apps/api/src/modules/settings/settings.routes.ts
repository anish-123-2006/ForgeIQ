import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../../db/index.js';
import { asyncHandler } from '../../lib/async-handler.js';
import { requireAuth, requirePermission } from '../../middleware/auth.js';

export const settingsRouter = Router();
settingsRouter.use(requireAuth);

async function loadSettings() {
  const [settings, reorder, items] = await Promise.all([
    pool.query(`SELECT id,factory_name AS "factoryName",gstin,address,city,state,state_code AS "stateCode",
      financial_year_start_month AS "financialYearStartMonth",invoice_prefix AS "invoicePrefix",next_invoice_sequence AS "nextInvoiceSequence",
      gst_rate_bps AS "gstRateBps",cgst_rate_bps AS "cgstRateBps",sgst_rate_bps AS "sgstRateBps",igst_rate_bps AS "igstRateBps",
      variance_tolerance_pct::text AS "varianceTolerancePct",costing_method AS "costingMethod",feature_flags AS "featureFlags",
      version_no AS "versionNo",updated_at AS "updatedAt" FROM factory_settings WHERE id=1`),
    pool.query(`SELECT i.id AS "inventoryItemId",i.code,i.name,u.code AS "unitCode",COALESCE(r.threshold_quantity,0)::text AS "thresholdQuantity"
      FROM inventory_items i JOIN units u ON u.id=i.base_unit_id LEFT JOIN stock_reorder_levels r ON r.inventory_item_id=i.id
      WHERE i.is_active=true ORDER BY i.name`),
    pool.query(`SELECT id,code,name,item_type AS "itemType" FROM inventory_items WHERE is_active=true ORDER BY name`),
  ]);
  if (!settings.rows[0]) throw new Error('Factory settings have not been seeded. Run npm run db:seed.');
  return { settings: settings.rows[0], reorderLevels: reorder.rows, inventoryItems: items.rows };
}

settingsRouter.get('/', requirePermission('settings:read'), asyncHandler(async (_req,res)=>res.json(await loadSettings())));

settingsRouter.get('/history', requirePermission('settings:read'), asyncHandler(async (_req,res)=>{
  const result=await pool.query(`SELECT id,version_no AS "versionNo",snapshot,effective_from AS "effectiveFrom",
    changed_by AS "changedBy",change_reason AS "changeReason",created_at AS "createdAt"
    FROM factory_setting_versions ORDER BY version_no DESC LIMIT 50`);
  return res.json({versions:result.rows});
}));

const updateSchema=z.object({
  factoryName:z.string().trim().min(2).max(160),gstin:z.string().trim().max(20).nullable(),address:z.string().max(1000),
  city:z.string().trim().max(100),state:z.string().trim().min(2).max(100),stateCode:z.string().trim().min(1).max(4),
  financialYearStartMonth:z.number().int().min(1).max(12),invoicePrefix:z.string().trim().min(1).max(24),nextInvoiceSequence:z.number().int().positive(),
  gstRateBps:z.number().int().min(0).max(10000),cgstRateBps:z.number().int().min(0).max(10000),sgstRateBps:z.number().int().min(0).max(10000),
  igstRateBps:z.number().int().min(0).max(10000),varianceTolerancePct:z.number().min(0).max(100),
  costingMethod:z.enum(['weighted_average','fifo','last_purchase_price']),featureFlags:z.record(z.boolean()).default({}),
  reorderLevels:z.array(z.object({inventoryItemId:z.string().uuid(),thresholdQuantity:z.number().min(0)})),
  changeReason:z.string().trim().max(500).default('Factory settings updated'),
}).superRefine((v,ctx)=>{
  if(v.gstRateBps!==v.cgstRateBps+v.sgstRateBps){ctx.addIssue({code:z.ZodIssueCode.custom,path:['cgstRateBps'],message:'CGST + SGST must equal the configured total GST rate.'});}
  if(v.gstRateBps!==v.igstRateBps){ctx.addIssue({code:z.ZodIssueCode.custom,path:['igstRateBps'],message:'IGST must equal the configured total GST rate.'});}
});

settingsRouter.put('/',requirePermission('settings:manage'),asyncHandler(async(req,res)=>{
  const input=updateSchema.parse(req.body);
  const uniqueItems=new Set(input.reorderLevels.map(x=>x.inventoryItemId));
  if(uniqueItems.size!==input.reorderLevels.length) return res.status(400).json({error:'A reorder level can only be supplied once per inventory item.'});

  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    const current=await client.query('SELECT version_no,next_invoice_sequence FROM factory_settings WHERE id=1 FOR UPDATE');
    if(!current.rows[0]) throw Object.assign(new Error('Factory settings have not been initialized.'),{status:409});
    if(input.nextInvoiceSequence<Number(current.rows[0].next_invoice_sequence)) throw Object.assign(new Error('Invoice sequence can only stay the same or move forward.'),{status:409});
    const versionNo=Number(current.rows[0].version_no)+1;
    const itemIds= input.reorderLevels.map(x=>x.inventoryItemId);
    if(itemIds.length){
      const valid=await client.query('SELECT id FROM inventory_items WHERE id=ANY($1::uuid[]) AND is_active=true', [itemIds]);
      if(valid.rowCount!==itemIds.length) throw Object.assign(new Error('One or more reorder levels reference inactive or unknown inventory items.'),{status:400});
    }
    const updated=await client.query(`UPDATE factory_settings SET factory_name=$1,gstin=$2,address=$3,city=$4,state=$5,state_code=$6,
      financial_year_start_month=$7,invoice_prefix=$8,next_invoice_sequence=$9,gst_rate_bps=$10,cgst_rate_bps=$11,sgst_rate_bps=$12,
      igst_rate_bps=$13,variance_tolerance_pct=$14,costing_method=$15,feature_flags=$16,version_no=$17,updated_by=$18,updated_at=now()
      WHERE id=1 RETURNING *`,[
      input.factoryName,input.gstin,input.address,input.city,input.state,input.stateCode,input.financialYearStartMonth,input.invoicePrefix,
      input.nextInvoiceSequence,input.gstRateBps,input.cgstRateBps,input.sgstRateBps,input.igstRateBps,input.varianceTolerancePct,
      input.costingMethod,JSON.stringify(input.featureFlags),versionNo,req.authUser!.id,
    ]);
    await client.query('DELETE FROM stock_reorder_levels');
    for(const row of input.reorderLevels){
      await client.query(`INSERT INTO stock_reorder_levels(inventory_item_id,threshold_quantity,updated_by) VALUES($1,$2,$3)`,[row.inventoryItemId,row.thresholdQuantity,req.authUser!.id]);
    }
    const snapshot={...updated.rows[0],reorderLevels:input.reorderLevels};
    await client.query(`INSERT INTO factory_setting_versions(version_no,snapshot,changed_by,change_reason) VALUES($1,$2::jsonb,$3,$4)`,
      [versionNo,JSON.stringify(snapshot),req.authUser!.id,input.changeReason]);
    await client.query(`INSERT INTO audit_events(actor_user_id,action,target_type,target_id,ip_address,user_agent,metadata)
      VALUES($1,'settings.factory_updated','factory_settings','1',$2,$3,$4::jsonb)`,[
      req.authUser!.id,req.ip,req.get('user-agent')??null,JSON.stringify({versionNo,changedFields:Object.keys(input).filter(k=>k!=='reorderLevels'&&k!=='changeReason'),reorderLevelCount:input.reorderLevels.length,changeReason:input.changeReason}),
    ]);
    await client.query('COMMIT');
  }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
  return res.json(await loadSettings());
}));
