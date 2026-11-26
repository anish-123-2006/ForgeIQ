import { Router, type Request } from 'express';
import rateLimit from 'express-rate-limit';
import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/index.js';
import { users } from '../../db/schema.js';
import { asyncHandler } from '../../lib/async-handler.js';
import { requireAuth } from '../../middleware/auth.js';
import { writeAuditEvent } from '../audit/audit.service.js';
import { getPublicUser } from './auth.service.js';
import { hashPassword, validatePasswordStrength, verifyPassword } from './passwords.js';

export const authRouter = Router();
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 12,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  // Successful sign-ins should not consume a shared-IP login budget.
  skipSuccessfulRequests: true,
  message: { error: 'Too many login attempts. Please try again later.' },
});
const loginSchema = z.object({
  email: z.string().trim().email().max(320),
  password: z.string().min(1).max(200),
});
const passwordSchema = z.object({
  currentPassword: z.string().min(1).max(200),
  newPassword: z.string().min(12).max(200),
});

function auditContext(req: Request) {
  return {
    ipAddress: req.ip,
    userAgent: req.get('user-agent') ?? null,
  };
}

function regenerateSession(req: Express.Request) {
  return new Promise<void>((resolve, reject) => {
    req.session.regenerate((error) => error ? reject(error) : resolve());
  });
}

function destroySession(req: Express.Request) {
  return new Promise<void>((resolve, reject) => {
    req.session.destroy((error) => error ? reject(error) : resolve());
  });
}

authRouter.post('/login', loginLimiter, asyncHandler(async (req, res) => {
  const body = loginSchema.parse(req.body);
  const email = body.email.toLowerCase();
  const [user] = await db.select().from(users).where(eq(users.email, email)).limit(1);
  const now = new Date();

  if (!user || !user.isActive || (user.lockedUntil && user.lockedUntil > now)) {
    await writeAuditEvent({ ...auditContext(req), action: 'auth.login_failed', targetType: 'user', targetId: user?.id ?? null, metadata: { reason: 'invalid_or_locked_credentials' } });
    return res.status(401).json({ error: 'Email or password is incorrect, or the account is unavailable.' });
  }

  const passwordMatches = await verifyPassword(body.password, user.passwordHash);
  if (!passwordMatches) {
    const attempts = user.failedLoginAttempts + 1;
    const lockedUntil = attempts >= 8 ? new Date(now.getTime() + 15 * 60 * 1000) : null;
    await db.update(users).set({
      failedLoginAttempts: lockedUntil ? 0 : attempts,
      lockedUntil,
      updatedAt: now,
    }).where(eq(users.id, user.id));
    await writeAuditEvent({ ...auditContext(req), action: 'auth.login_failed', targetType: 'user', targetId: user.id, metadata: { reason: lockedUntil ? 'account_temporarily_locked' : 'invalid_credentials' } });
    return res.status(401).json({ error: 'Email or password is incorrect, or the account is unavailable.' });
  }

  await db.update(users).set({ failedLoginAttempts: 0, lockedUntil: null, lastLoginAt: now, updatedAt: now }).where(eq(users.id, user.id));
  await regenerateSession(req); // Prevent session fixation after authentication.
  req.session.userId = user.id;
  await writeAuditEvent({ ...auditContext(req), actorUserId: user.id, action: 'auth.login_success', targetType: 'user', targetId: user.id });
  const publicUser = await getPublicUser(user.id);
  return res.json({ user: publicUser });
}));

authRouter.get('/me', requireAuth, asyncHandler(async (req, res) => {
  return res.json({ user: req.authUser });
}));

authRouter.post('/logout', asyncHandler(async (req, res) => {
  const actorUserId = req.session.userId ?? null;
  if (actorUserId) {
    await writeAuditEvent({ ...auditContext(req), actorUserId, action: 'auth.logout', targetType: 'user', targetId: actorUserId });
  }
  await destroySession(req);
  res.clearCookie('forgeiq.sid', { httpOnly: true, sameSite: 'lax' });
  return res.status(204).end();
}));

authRouter.post('/change-password', requireAuth, asyncHandler(async (req, res) => {
  const body = passwordSchema.parse(req.body);
  if (!validatePasswordStrength(body.newPassword)) {
    return res.status(400).json({ error: 'New password must be at least 12 characters and include letters and numbers.' });
  }
  if (body.currentPassword === body.newPassword) {
    return res.status(400).json({ error: 'Choose a password different from your current password.' });
  }

  const [user] = await db.select().from(users).where(eq(users.id, req.authUser!.id)).limit(1);
  if (!user || !(await verifyPassword(body.currentPassword, user.passwordHash))) {
    return res.status(400).json({ error: 'Current password is incorrect.' });
  }

  await db.update(users).set({
    passwordHash: await hashPassword(body.newPassword),
    mustChangePassword: false,
    failedLoginAttempts: 0,
    lockedUntil: null,
    updatedAt: new Date(),
  }).where(eq(users.id, user.id));
  // Revoke other sessions after a password change, retaining this session.
  await db.execute(sql`
    delete from sessions where sess->>'userId' = ${user.id} and sid <> ${req.sessionID}
  `);
  await writeAuditEvent({ ...auditContext(req), actorUserId: user.id, action: 'auth.password_changed', targetType: 'user', targetId: user.id });
  return res.json({ user: await getPublicUser(user.id) });
}));
