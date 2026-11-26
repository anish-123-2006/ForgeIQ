import type { NextFunction, Request, Response } from 'express';
import { getPublicUser } from '../modules/auth/auth.service.js';
import { canAccessOwnedRecord } from '../modules/auth/permissions.js';

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const userId = req.session.userId;
  if (!userId) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  void getPublicUser(userId).then((user) => {
    if (!user) {
      req.session.destroy(() => undefined);
      res.clearCookie('forgeiq.sid');
      res.status(401).json({ error: 'Your account is inactive or your session has expired.' });
      return;
    }
    req.authUser = user;
    next();
  }).catch(next);
}

export function requirePermission(permission: string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (req.authUser.mustChangePassword) {
      res.status(403).json({ error: 'Change your temporary password before using ForgeIQ.' });
      return;
    }
    if (!req.authUser.permissions.includes(permission)) {
      res.status(403).json({ error: 'You do not have permission to perform this action.' });
      return;
    }
    next();
  };
}

export function requireAnyPermission(...permissions: string[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (req.authUser.mustChangePassword) {
      res.status(403).json({ error: 'Change your temporary password before using ForgeIQ.' });
      return;
    }
    if (!permissions.some((permission) => req.authUser!.permissions.includes(permission))) {
      res.status(403).json({ error: 'You do not have permission to perform this action.' });
      return;
    }
    next();
  };
}

/**
 * Call after loading a record from the database. Salesmen can access only their
 * own records; a user with the matching :any permission can access any record.
 */
export function assertOwnRecordOrPermission(args: {
  actorId: string;
  ownerId: string;
  permissions: string[];
  ownPermission: string;
  anyPermission: string;
}): void {
  if (!canAccessOwnedRecord(args)) {
    const error = new Error('You do not have access to this record.') as Error & { status?: number };
    error.status = 403;
    throw error;
  }
}
