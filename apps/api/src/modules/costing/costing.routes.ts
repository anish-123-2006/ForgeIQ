import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler } from '../../lib/async-handler.js';
import { requireAuth, requirePermission } from '../../middleware/auth.js';
import { calculateProductionCost, getProductionCost, listProductionCosts } from './costing.service.js';

export const costingRouter = Router();
costingRouter.use(requireAuth);
const uuid = z.string().uuid();
costingRouter.get('/runs', requirePermission('costing:read'), asyncHandler(async (_req, res) => res.json({ costs: await listProductionCosts() })));
costingRouter.get('/runs/:runId', requirePermission('costing:read'), asyncHandler(async (req, res) => res.json({ cost: await getProductionCost(uuid.parse(req.params.runId)) })));
costingRouter.post('/runs/:runId/calculate', requirePermission('costing:manage'), asyncHandler(async (req, res) => {
  const input = z.object({ overheads: z.array(z.object({ code: z.string().min(2).max(32), description: z.string().max(180).default(''), amountPaise: z.number().int().nonnegative().safe() })).max(30).default([]) }).parse(req.body ?? {});
  res.status(201).json({ cost: await calculateProductionCost(req.authUser!.id, uuid.parse(req.params.runId), input.overheads) });
}));
