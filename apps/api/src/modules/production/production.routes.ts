import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../../lib/async-handler.js';
import { requireAuth, requireAnyPermission, requirePermission } from '../../middleware/auth.js';
import { createProductionRun, listProductionRuns, postProductionRun, reverseProductionRun } from './production.service.js';
import { transitionProductionException } from './intelligence.service.js';

export const productionRouter=Router();productionRouter.use(requireAuth);const uuid=z.string().uuid();
productionRouter.get('/runs',requireAnyPermission('production:read','production:manage'),asyncHandler(async(_req,res)=>res.json({runs:await listProductionRuns()})));
productionRouter.post('/runs',requirePermission('production:manage'),asyncHandler(async(req,res)=>{
  const input=z.object({bomVersionId:uuid,batchCount:z.number().positive().finite(),goodOutput:z.number().positive().finite(),notes:z.string().max(1000).optional(),
    actualLines:z.array(z.object({inventoryItemId:uuid,actualQuantity:z.number().positive().finite(),actualUnitId:uuid})).min(1).max(100)}).parse(req.body);
  return res.status(201).json({run:await createProductionRun(req.authUser!.id,input)});
}));
productionRouter.post('/runs/:id/post',requirePermission('production:post'),asyncHandler(async(req,res)=>res.json(await postProductionRun(req.authUser!.id,uuid.parse(req.params.id)))));
productionRouter.patch('/exceptions/:id/explain',requirePermission('production:investigate'),asyncHandler(async(req,res)=>{
  const input=z.object({reason:z.string().trim().min(3).max(2000)}).parse(req.body);
  return res.json({exception:await transitionProductionException(req.authUser!.id,uuid.parse(req.params.id),{action:'explain',reason:input.reason})});
}));
productionRouter.post('/exceptions/:id/acknowledge',requirePermission('production:review'),asyncHandler(async(req,res)=>
  res.json({exception:await transitionProductionException(req.authUser!.id,uuid.parse(req.params.id),{action:'acknowledge'})})));

productionRouter.post('/runs/:id/reverse',requirePermission('production:manage'),asyncHandler(async(req,res)=>{
  const input=z.object({reason:z.string().trim().min(3).max(2000)}).parse(req.body);
  return res.json(await reverseProductionRun(req.authUser!.id,uuid.parse(req.params.id),input.reason));
}));
