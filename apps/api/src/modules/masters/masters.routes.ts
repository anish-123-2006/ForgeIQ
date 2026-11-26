import { Router, type Request } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../../lib/async-handler.js';
import { requireAuth, requirePermission } from '../../middleware/auth.js';
import { writeAuditEvent } from '../audit/audit.service.js';
import {
  createCustomer, createInventoryItem, createPriceList, createProductFamily, createProductVariant,
  createSupplier, getMasterCatalog, setPriceListItem, updateCustomer, updateInventoryItem, updateProductFamily, updateProductVariant, updateSupplier, assignCustomerPriceList,
} from './masters.service.js';

export const mastersRouter = Router();
mastersRouter.use(requireAuth);
const manage = requirePermission('masters:manage');
const id = z.string().uuid();
const paise = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const optionalText = z.string().trim().max(500).nullable().optional();
const stateCode = z.string().trim().max(4).nullable().optional();
const gstin = z.string().trim().max(20).nullable().optional();
const hsnCode = z.string().trim().max(24).nullable().optional();

async function audit(req: Request, action: string, targetType: string, targetId: string, metadata: Record<string, unknown> = {}) {
  await writeAuditEvent({ actorUserId: req.authUser!.id, action, targetType, targetId, ipAddress: req.ip, userAgent: req.get('user-agent') ?? null, metadata });
}

mastersRouter.get('/', requirePermission('masters:read'), asyncHandler(async (_req, res) => res.json(await getMasterCatalog())));

mastersRouter.post('/items', manage, asyncHandler(async (req, res) => {
  const input = z.object({code:z.string().trim().min(2).max(40).regex(/^[a-zA-Z0-9_-]+$/),name:z.string().trim().min(2).max(160),
    itemType:z.enum(['raw_material','packaging','finished_good']),baseUnitId:id,standardCostPaise:paise.nullable().optional(),description:optionalText}).parse(req.body);
  const item = await createInventoryItem(input); await audit(req,'masters.item_created','inventory_item',item.id); return res.status(201).json({item});
}));
mastersRouter.patch('/items/:id', manage, asyncHandler(async (req, res) => {
  const input = z.object({name:z.string().trim().min(2).max(160).optional(),standardCostPaise:paise.nullable().optional(),description:optionalText,isActive:z.boolean().optional()}).parse(req.body);
  const item=await updateInventoryItem(id.parse(req.params.id),input);await audit(req,'masters.item_updated','inventory_item',item.id,{changedFields:Object.keys(input)});return res.json({item});
}));

mastersRouter.post('/product-families', manage, asyncHandler(async (req,res)=>{
  const input=z.object({code:z.string().trim().min(2).max(40),name:z.string().trim().min(2).max(160),category:z.string().trim().max(80).optional(),description:optionalText}).parse(req.body);
  const family=await createProductFamily(input);await audit(req,'masters.product_family_created','product_family',family.id);return res.status(201).json({family});
}));
mastersRouter.patch('/product-families/:id',manage,asyncHandler(async(req,res)=>{
  const input=z.object({name:z.string().trim().min(2).max(160).optional(),category:z.string().trim().max(80).optional(),description:z.string().max(500).optional(),isActive:z.boolean().optional()}).parse(req.body);
  const family=await updateProductFamily(id.parse(req.params.id),input);await audit(req,'masters.product_family_updated','product_family',family.id,{changedFields:Object.keys(input)});return res.json({family});
}));
mastersRouter.post('/product-variants', manage, asyncHandler(async(req,res)=>{
  const input=z.object({familyId:id,inventoryItemId:id,code:z.string().trim().min(2).max(40),name:z.string().trim().min(2).max(160),packWeightG:z.number().int().positive(),sellingPricePaise:paise,hsnCode,gstRateBps:z.number().int().min(0).max(10000).default(500)}).parse(req.body);
  const variant=await createProductVariant(input);await audit(req,'masters.product_variant_created','product_variant',variant.id);return res.status(201).json({variant});
}));
mastersRouter.patch('/product-variants/:id',manage,asyncHandler(async(req,res)=>{
  const input=z.object({name:z.string().trim().min(2).max(160).optional(),sellingPricePaise:paise.optional(),hsnCode,gstRateBps:z.number().int().min(0).max(10000).optional(),isActive:z.boolean().optional()}).parse(req.body);
  const variant=await updateProductVariant(id.parse(req.params.id),input);await audit(req,'masters.product_variant_updated','product_variant',variant.id,{changedFields:Object.keys(input)});return res.json({variant});
}));

mastersRouter.post('/customers',manage,asyncHandler(async(req,res)=>{
  const input=z.object({code:z.string().trim().min(2).max(40),name:z.string().trim().min(2).max(160),customerType:z.enum(['retailer','distributor','wholesaler','other']),state:z.string().trim().min(2).max(100),stateCode,gstin,email:z.string().email().nullable().optional(),phone:z.string().max(32).nullable().optional(),billingAddress:z.string().max(1000).optional(),creditLimitPaise:paise.optional()}).parse(req.body);
  const customer=await createCustomer(input);await audit(req,'masters.customer_created','customer',customer.id);return res.status(201).json({customer});
}));
mastersRouter.patch('/customers/:id',manage,asyncHandler(async(req,res)=>{
  const input=z.object({name:z.string().trim().min(2).max(160).optional(),state:z.string().trim().min(2).max(100).optional(),stateCode,gstin,email:z.string().email().nullable().optional(),phone:z.string().max(32).nullable().optional(),billingAddress:z.string().max(1000).optional(),creditLimitPaise:paise.optional(),isActive:z.boolean().optional()}).parse(req.body);
  const customer=await updateCustomer(id.parse(req.params.id),input);await audit(req,'masters.customer_updated','customer',customer.id,{changedFields:Object.keys(input)});return res.json({customer});
}));

mastersRouter.put('/customers/:id/price-list',manage,asyncHandler(async(req,res)=>{
  const input=z.object({priceListId:id,validFrom:z.string().date().default(new Date().toISOString().slice(0,10)),validTo:z.string().date().nullable().optional()}).parse(req.body);
  const customerId=id.parse(req.params.id); const assignment=await assignCustomerPriceList({customerId,...input});await audit(req,'masters.customer_price_list_assigned','customer',customerId,{priceListId:input.priceListId});return res.status(201).json({assignment});
}));
mastersRouter.post('/suppliers',manage,asyncHandler(async(req,res)=>{
  const input=z.object({code:z.string().trim().min(2).max(40),name:z.string().trim().min(2).max(160),state:z.string().max(100).optional(),stateCode,gstin,email:z.string().email().nullable().optional(),phone:z.string().max(32).nullable().optional(),address:z.string().max(1000).optional()}).parse(req.body);
  const supplier=await createSupplier(input);await audit(req,'masters.supplier_created','supplier',supplier.id);return res.status(201).json({supplier});
}));
mastersRouter.patch('/suppliers/:id',manage,asyncHandler(async(req,res)=>{
  const input=z.object({name:z.string().trim().min(2).max(160).optional(),state:z.string().max(100).optional(),stateCode,gstin,email:z.string().email().nullable().optional(),phone:z.string().max(32).nullable().optional(),address:z.string().max(1000).optional(),isActive:z.boolean().optional()}).parse(req.body);
  const supplier=await updateSupplier(id.parse(req.params.id),input);await audit(req,'masters.supplier_updated','supplier',supplier.id,{changedFields:Object.keys(input)});return res.json({supplier});
}));

mastersRouter.post('/price-lists',manage,asyncHandler(async(req,res)=>{
  const input=z.object({code:z.string().trim().min(2).max(40),name:z.string().trim().min(2).max(120),isDefault:z.boolean().optional(),validFrom:z.string().date().nullable().optional(),validTo:z.string().date().nullable().optional()}).parse(req.body);
  const priceList=await createPriceList(input);await audit(req,'masters.price_list_created','price_list',priceList.id);return res.status(201).json({priceList});
}));
mastersRouter.put('/price-lists/:id/items/:variantId',manage,asyncHandler(async(req,res)=>{
  const input=z.object({unitPricePaise:paise}).parse(req.body);
  const priceItem=await setPriceListItem({priceListId:id.parse(req.params.id),productVariantId:id.parse(req.params.variantId),...input});
  await audit(req,'masters.price_list_item_updated','price_list_item',priceItem.id);return res.json({priceItem});
}));
