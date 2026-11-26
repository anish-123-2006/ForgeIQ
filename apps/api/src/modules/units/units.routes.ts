import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../../db/index.js';
import { asyncHandler } from '../../lib/async-handler.js';
import { requireAuth, requirePermission } from '../../middleware/auth.js';
import { writeAuditEvent } from '../audit/audit.service.js';
import { createConversion, createUnit, listUnits, convertQuantity } from './units.service.js';

export const unitsRouter = Router();
unitsRouter.use(requireAuth);

unitsRouter.get('/', requirePermission('units:read'), asyncHandler(async (_req, res) => res.json(await listUnits())));

unitsRouter.post('/', requirePermission('units:manage'), asyncHandler(async (req, res) => {
  const input = z.object({
    code: z.string().trim().min(1).max(24).regex(/^[a-zA-Z0-9_-]+$/),
    label: z.string().trim().min(1).max(80),
    dimension: z.string().trim().min(1).max(32).regex(/^[a-zA-Z0-9_-]+$/),
    precision: z.number().int().min(0).max(8).default(3),
    isBase: z.boolean().default(false),
  }).parse(req.body);
  const unit = await createUnit(input);
  await writeAuditEvent({actorUserId:req.authUser!.id,action:'units.created',targetType:'unit',targetId:unit.id,ipAddress:req.ip,userAgent:req.get('user-agent')??null});
  return res.status(201).json({ unit });
}));

unitsRouter.post('/conversions', requirePermission('units:manage'), asyncHandler(async (req, res) => {
  const input = z.object({ fromUnitId: z.string().uuid(), toUnitId: z.string().uuid(), factor: z.number().positive().finite() }).parse(req.body);
  const conversion = await createConversion(input);
  await writeAuditEvent({actorUserId:req.authUser!.id,action:'units.conversion_saved',targetType:'unit_conversion',targetId:conversion.id,ipAddress:req.ip,userAgent:req.get('user-agent')??null,metadata:{fromUnitId:input.fromUnitId,toUnitId:input.toUnitId,factor:input.factor}});
  return res.status(201).json({ conversion });
}));

unitsRouter.post('/convert', requirePermission('units:read'), asyncHandler(async (req, res) => {
  const input = z.object({ quantity: z.number().positive().finite(), fromUnitId: z.string().uuid(), toUnitId: z.string().uuid() }).parse(req.body);
  const quantity = await convertQuantity(pool, input.quantity, input.fromUnitId, input.toUnitId);
  return res.json({ ...input, convertedQuantity: quantity });
}));
