import { eq } from 'drizzle-orm';
import { db } from '../../db/index.js';
import { rolePermissions, roles, userRoles, users } from '../../db/schema.js';

export interface PublicUser {
  id: string;
  fullName: string;
  email: string;
  roles: string[];
  permissions: string[];
  mustChangePassword: boolean;
  lastLoginAt: Date | null;
}

export async function getPublicUser(userId: string, includeInactive = false): Promise<PublicUser | null> {
  const [user] = await db.select({
    id: users.id,
    fullName: users.fullName,
    email: users.email,
    mustChangePassword: users.mustChangePassword,
    lastLoginAt: users.lastLoginAt,
    isActive: users.isActive,
  }).from(users).where(eq(users.id, userId)).limit(1);

  if (!user || (!user.isActive && !includeInactive)) return null;

  const roleRows = await db.select({ key: roles.key })
    .from(userRoles)
    .innerJoin(roles, eq(userRoles.roleId, roles.id))
    .where(eq(userRoles.userId, userId));
  const permissionRows = await db.select({ key: rolePermissions.permissionKey })
    .from(userRoles)
    .innerJoin(rolePermissions, eq(userRoles.roleId, rolePermissions.roleId))
    .where(eq(userRoles.userId, userId));

  return {
    id: user.id,
    fullName: user.fullName,
    email: user.email,
    roles: [...new Set(roleRows.map((r) => r.key))],
    permissions: [...new Set(permissionRows.map((p) => p.key))],
    mustChangePassword: user.mustChangePassword,
    lastLoginAt: user.lastLoginAt,
  };
}
