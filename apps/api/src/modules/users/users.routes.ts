import { Router, type Request } from 'express';
import { z } from 'zod';
import { desc, eq } from 'drizzle-orm';
import { db } from '../../db/index.js';
import { auditEvents, users } from '../../db/schema.js';
import { asyncHandler } from '../../lib/async-handler.js';
import { requireAuth, requirePermission } from '../../middleware/auth.js';
import { writeAuditEvent } from '../audit/audit.service.js';
import { createManagedUser, listManagedUsers, resetManagedUserPassword, updateManagedUser } from './users.service.js';

export const usersRouter = Router();
const createSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(320),
  roles: z.array(z.string()).min(1),
});
const updateSchema = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  isActive: z.boolean().optional(),
  roles: z.array(z.string()).min(1).optional(),
}).refine((value) => Object.keys(value).length > 0, { message: 'Provide at least one field to update.' });

function requestAudit(req: Request) {
  return { ipAddress: req.ip, userAgent: req.get('user-agent') ?? null };
}

usersRouter.use(requireAuth, requirePermission('users:manage'));

usersRouter.get('/', asyncHandler(async (_req, res) => {
  return res.json({ users: await listManagedUsers() });
}));

usersRouter.post('/', asyncHandler(async (req, res) => {
  const input = createSchema.parse(req.body);
  const result = await createManagedUser({ id: req.authUser!.id, roles: req.authUser!.roles }, input);
  await writeAuditEvent({
    ...requestAudit(req), actorUserId: req.authUser!.id, action: 'users.created',
    targetType: 'user', targetId: result.user!.id, metadata: { assignedRoles: result.user!.roles },
  });
  return res.status(201).json(result);
}));

usersRouter.patch('/:id', asyncHandler(async (req, res) => {
  const input = updateSchema.parse(req.body);
  const updated = await updateManagedUser({ id: req.authUser!.id, roles: req.authUser!.roles }, z.string().uuid().parse(req.params.id), input);
  await writeAuditEvent({
    ...requestAudit(req), actorUserId: req.authUser!.id,
    action: input.isActive === false ? 'users.deactivated' : input.isActive === true ? 'users.activated' : 'users.updated',
    targetType: 'user', targetId: req.params.id,
    metadata: { changedFields: Object.keys(input), assignedRoles: updated?.roles },
  });
  return res.json({ user: updated });
}));

usersRouter.post('/:id/reset-password', asyncHandler(async (req, res) => {
  const result = await resetManagedUserPassword({ id: req.authUser!.id, roles: req.authUser!.roles }, z.string().uuid().parse(req.params.id));
  await writeAuditEvent({
    ...requestAudit(req), actorUserId: req.authUser!.id, action: 'users.password_reset',
    targetType: 'user', targetId: req.params.id,
  });
  return res.json(result);
}));

export const auditRouter = Router();
auditRouter.get('/', requireAuth, requirePermission('audit:read'), asyncHandler(async (_req, res) => {
  const events = await db.select({
    id: auditEvents.id,
    actorUserId: auditEvents.actorUserId,
    actorName: users.fullName,
    actorEmail: users.email,
    action: auditEvents.action,
    targetType: auditEvents.targetType,
    targetId: auditEvents.targetId,
    ipAddress: auditEvents.ipAddress,
    metadata: auditEvents.metadata,
    createdAt: auditEvents.createdAt,
  }).from(auditEvents).leftJoin(users, eq(auditEvents.actorUserId, users.id)).orderBy(desc(auditEvents.createdAt)).limit(100);
  return res.json({ events });
}));
