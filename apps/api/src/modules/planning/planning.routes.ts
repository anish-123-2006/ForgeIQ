import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../../lib/async-handler.js';
import { requireAuth, requirePermission } from '../../middleware/auth.js';
import { createProductionPlan, getProductionPlan, listProductionPlans } from './planning.service.js';

export const planningRouter = Router();
planningRouter.use(requireAuth);
const uuid = z.string().uuid();
planningRouter.get('/runs', requirePermission('planning:read'), asyncHandler(async (_req, res) => {
  res.json({ plans: await listProductionPlans() });
}));
planningRouter.get('/runs/:id', requirePermission('planning:read'), asyncHandler(async (req, res) => {
  res.json({ plan: await getProductionPlan(uuid.parse(req.params.id)) });
}));
planningRouter.post('/runs', requirePermission('planning:manage'), asyncHandler(async (req, res) => {
  const input = z.object({ requiredBy: z.string().date().optional(), includeSubmittedDemand: z.boolean().default(false) }).parse(req.body ?? {});
  res.status(201).json({ plan: await createProductionPlan(req.authUser!.id, input) });
}));
