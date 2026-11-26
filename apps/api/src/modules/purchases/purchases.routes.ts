import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../../lib/async-handler.js';
import { requireAuth, requirePermission } from '../../middleware/auth.js';
import { createPurchase, listPurchases, listStockMovements, listStockSummary, postPurchase, receivePurchase } from './purchases.service.js';

export const purchasesRouter=Router();
purchasesRouter.use(requireAuth);
const uuid=z.string().uuid();

purchasesRouter.get('/',requirePermission('purchases:read'),asyncHandler(async(_req,res)=>res.json({purchases:await listPurchases()})));
purchasesRouter.post('/',requirePermission('purchases:create'),asyncHandler(async(req,res)=>{
  const input=z.object({supplierId:uuid,supplierInvoiceNumber:z.string().trim().max(80).nullable().optional(),purchaseDate:z.string().date().optional(),notes:z.string().max(1000).optional(),
    lines:z.array(z.object({inventoryItemId:uuid,orderedQuantity:z.number().positive().finite(),purchaseUnitId:uuid,unitRatePaise:z.number().int().min(0).max(Number.MAX_SAFE_INTEGER)})).min(1).max(100)}).parse(req.body);
  const purchase=await createPurchase(req.authUser!.id,input);return res.status(201).json({purchase});
}));
purchasesRouter.post('/:id/receive',requirePermission('purchases:receive'),asyncHandler(async(req,res)=>{
  const input=z.object({notes:z.string().max(1000).optional(),lines:z.array(z.object({purchaseLineId:uuid,receivedQuantity:z.number().positive().finite(),receivedUnitId:uuid})).min(1).max(100)}).parse(req.body);
  const receipt=await receivePurchase(req.authUser!.id,uuid.parse(req.params.id),input);return res.status(201).json({receipt});
}));
purchasesRouter.post('/:id/post',requirePermission('purchases:post'),asyncHandler(async(req,res)=>{
  const result=await postPurchase(req.authUser!.id,uuid.parse(req.params.id));return res.json(result);
}));

export const inventoryLedgerRouter=Router();
inventoryLedgerRouter.use(requireAuth,requirePermission('inventory:read'));
inventoryLedgerRouter.get('/summary',asyncHandler(async(_req,res)=>res.json({items:await listStockSummary()})));
inventoryLedgerRouter.get('/:itemId/movements',asyncHandler(async(req,res)=>res.json(await listStockMovements(uuid.parse(req.params.itemId)))));
