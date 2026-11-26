import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../../lib/async-handler.js';
import { requireAuth, requirePermission } from '../../middleware/auth.js';
import { createStockAdjustment, listInventoryMovements, listInventorySummary, listStockAdjustments, postStockAdjustment } from './inventory.service.js';

export const inventoryRouter=Router();inventoryRouter.use(requireAuth);const uuid=z.string().uuid();
inventoryRouter.get('/summary',requirePermission('inventory:read'),asyncHandler(async(_req,res)=>res.json({items:await listInventorySummary()})));
inventoryRouter.get('/adjustments',requirePermission('inventory:read'),asyncHandler(async(_req,res)=>res.json({adjustments:await listStockAdjustments()})));
inventoryRouter.get('/:itemId/movements',requirePermission('inventory:read'),asyncHandler(async(req,res)=>res.json(await listInventoryMovements(uuid.parse(req.params.itemId)))));
inventoryRouter.post('/adjustments',requirePermission('inventory:adjust'),asyncHandler(async(req,res)=>{
  const input=z.object({reason:z.string().trim().min(3).max(1000),lines:z.array(z.object({inventoryItemId:uuid,countedQuantity:z.number().min(0).finite(),countedUnitId:uuid})).min(1).max(100)}).parse(req.body);
  return res.status(201).json({adjustment:await createStockAdjustment(req.authUser!.id,input.reason,input.lines)});
}));
inventoryRouter.post('/adjustments/:id/post',requirePermission('inventory:adjust'),asyncHandler(async(req,res)=>
  res.json(await postStockAdjustment(req.authUser!.id,uuid.parse(req.params.id)))));
