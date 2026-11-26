import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../../lib/async-handler.js';
import { requireAuth, requireAnyPermission, requirePermission } from '../../middleware/auth.js';
import { createBom, createBomVersion, listBoms, activateBomVersion } from './bom.service.js';

export const bomRouter = Router();
bomRouter.use(requireAuth);
const uuid=z.string().uuid();
const components=z.array(z.object({inventoryItemId:uuid,quantity:z.number().positive().finite(),unitId:uuid})).min(1).max(50);
bomRouter.get('/',requireAnyPermission('production:read','bom:manage'),asyncHandler(async(_req,res)=>res.json({boms:await listBoms()})));
bomRouter.post('/',requirePermission('bom:manage'),asyncHandler(async(req,res)=>{
  const input=z.object({code:z.string().trim().min(2).max(40).regex(/^[A-Za-z0-9_-]+$/),name:z.string().trim().min(2).max(160),productVariantId:uuid,
    description:z.string().max(1000).optional(),batchQuantity:z.number().positive().finite(),expectedGoodOutput:z.number().positive().finite(),
    effectiveFrom:z.string().date().nullable().optional(),notes:z.string().max(1000).optional(),components}).parse(req.body);
  return res.status(201).json({bom:await createBom(req.authUser!.id,input)});
}));
bomRouter.post('/:id/versions',requirePermission('bom:manage'),asyncHandler(async(req,res)=>{
  const input=z.object({batchQuantity:z.number().positive().finite(),expectedGoodOutput:z.number().positive().finite(),effectiveFrom:z.string().date().nullable().optional(),notes:z.string().max(1000).optional(),components}).parse(req.body);
  return res.status(201).json({version:await createBomVersion(req.authUser!.id,uuid.parse(req.params.id),input)});
}));
bomRouter.post('/:id/versions/:versionId/activate',requirePermission('bom:manage'),asyncHandler(async(req,res)=>{
  return res.json(await activateBomVersion(req.authUser!.id,uuid.parse(req.params.id),uuid.parse(req.params.versionId)));
}));
