import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../../lib/async-handler.js';
import { requireAuth, requirePermission } from '../../middleware/auth.js';
import { getReconciliationRun, listReconciliationRuns, runReconciliation } from './reconciliation.service.js';

export const reconciliationRouter = Router();
reconciliationRouter.use(requireAuth);
const uuid=z.string().uuid();
const dates=z.object({periodFrom:z.string().date().optional(),periodTo:z.string().date().optional()}).refine(v=>!v.periodFrom||!v.periodTo||v.periodFrom<=v.periodTo,{message:'periodFrom must not be after periodTo'});
reconciliationRouter.get('/runs',requirePermission('audit:read'),asyncHandler(async(_req,res)=>res.json({runs:await listReconciliationRuns()})));
reconciliationRouter.get('/runs/:id',requirePermission('audit:read'),asyncHandler(async(req,res)=>res.json({run:await getReconciliationRun(uuid.parse(req.params.id))})));
reconciliationRouter.post('/runs',requirePermission('audit:reconcile'),asyncHandler(async(req,res)=>{
  const input=dates.parse(req.body??{});res.status(201).json({run:await runReconciliation(req.authUser!.id,input.periodFrom,input.periodTo)});
}));
