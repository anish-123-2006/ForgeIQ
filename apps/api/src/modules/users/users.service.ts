import { and, eq, inArray, sql } from 'drizzle-orm';
import { db } from '../../db/index.js';
import { roles, userRoles, users } from '../../db/schema.js';
import { canGrantRoles, ROLE_KEYS, type RoleKey } from '../auth/permissions.js';
import { createTemporaryPassword, hashPassword } from '../auth/passwords.js';
import { getPublicUser } from '../auth/auth.service.js';

export interface Actor { id: string; roles: string[] }
const ACCOUNT_ADMIN_LOCK_ID = 8911123;

async function getRoleIds(roleKeys: string[]) {
  if (!roleKeys.length || roleKeys.some((key) => !ROLE_KEYS.includes(key as RoleKey))) {
    throw Object.assign(new Error('Select at least one valid role.'), { status: 400 });
  }
  const rows = await db.select({ id: roles.id, key: roles.key }).from(roles).where(inArray(roles.key, roleKeys));
  if (rows.length !== new Set(roleKeys).size) throw Object.assign(new Error('One or more selected roles do not exist.'), { status: 400 });
  return rows;
}

export async function listManagedUsers() {
  const rows = await db.select({
    id: users.id,
    fullName: users.fullName,
    email: users.email,
    isActive: users.isActive,
    mustChangePassword: users.mustChangePassword,
    createdAt: users.createdAt,
    lastLoginAt: users.lastLoginAt,
  }).from(users).orderBy(users.createdAt);
  return Promise.all(rows.map(async (row) => ({ ...row, ...(await getPublicUser(row.id, true)) })));
}

export async function createManagedUser(actor: Actor, input: {
  fullName: string; email: string; roles: string[];
}) {
  if (!canGrantRoles(actor.roles, input.roles)) {
    throw Object.assign(new Error('Your role cannot assign administrator or owner access.'), { status: 403 });
  }
  const chosenRoles = await getRoleIds(input.roles);
  const temporaryPassword = createTemporaryPassword();

  const createdUser = await db.transaction(async (tx) => {
    // Serialize account/role changes so two concurrent requests cannot remove
    // the final elevated account while another request is creating one.
    await tx.execute(sql`select pg_advisory_xact_lock(8911123::bigint)`);
    const inserted = await tx.insert(users).values({
      fullName: input.fullName.trim(),
      email: input.email.trim().toLowerCase(),
      passwordHash: await hashPassword(temporaryPassword),
      isActive: true,
      mustChangePassword: true,
    }).returning({ id: users.id });
    const created = inserted[0];
    if (!created) throw new Error('User account could not be created.');
    await tx.insert(userRoles).values(chosenRoles.map((role) => ({ userId: created.id, roleId: role.id })));
    return created;
  });

  return { user: await getPublicUser(createdUser.id), temporaryPassword };
}

export async function updateManagedUser(actor: Actor, userId: string, input: {
  fullName?: string; isActive?: boolean; roles?: string[];
}) {
  const current = await getPublicUser(userId, true);
  if (!current) throw Object.assign(new Error('User not found.'), { status: 404 });
  const nextRoles = input.roles ?? current.roles;
  if (!canGrantRoles(actor.roles, nextRoles)) {
    throw Object.assign(new Error('Your role cannot assign administrator or owner access.'), { status: 403 });
  }
  if (actor.id === userId && input.isActive === false) {
    throw Object.assign(new Error('You cannot deactivate your own account.'), { status: 409 });
  }
  const chosenRoles = input.roles ? await getRoleIds(input.roles) : null;

  await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(8911123::bigint)`);
    const [target] = await tx.select({ id: users.id, isActive: users.isActive })
      .from(users).where(eq(users.id, userId)).limit(1);
    if (!target) throw Object.assign(new Error('User not found.'), { status: 404 });

    const currentRoles = await tx.select({ key: roles.key })
      .from(userRoles).innerJoin(roles, eq(userRoles.roleId, roles.id))
      .where(eq(userRoles.userId, userId));
    const currentlyElevated = currentRoles.some((row) => row.key === 'owner' || row.key === 'admin');
    const remainsElevated = nextRoles.some((role) => role === 'owner' || role === 'admin');
    const nextActive = input.isActive ?? target.isActive;

    if (target.isActive && currentlyElevated && (!nextActive || !remainsElevated)) {
      const elevated = await tx.select({ userId: userRoles.userId })
        .from(userRoles)
        .innerJoin(roles, eq(userRoles.roleId, roles.id))
        .innerJoin(users, eq(userRoles.userId, users.id))
        .where(and(eq(users.isActive, true), inArray(roles.key, ['owner', 'admin'])));
      const otherElevatedIds = new Set(elevated.map((row) => row.userId).filter((id) => id !== userId));
      if (otherElevatedIds.size === 0) {
        throw Object.assign(new Error('Cannot remove or deactivate the last active owner/administrator account.'), { status: 409 });
      }
    }

    await tx.update(users).set({
      ...(input.fullName ? { fullName: input.fullName.trim() } : {}),
      ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      updatedAt: new Date(),
    }).where(eq(users.id, userId));

    if (chosenRoles) {
      await tx.delete(userRoles).where(eq(userRoles.userId, userId));
      await tx.insert(userRoles).values(chosenRoles.map((role) => ({ userId, roleId: role.id })));
    }
  });
  return getPublicUser(userId, true);
}

export async function resetManagedUserPassword(actor: Actor, userId: string) {
  const target = await getPublicUser(userId, true);
  if (!target) throw Object.assign(new Error('User not found.'), { status: 404 });
  if (!canGrantRoles(actor.roles, target.roles)) {
    throw Object.assign(new Error('Only an owner can reset an administrator or owner account.'), { status: 403 });
  }
  if (actor.id === userId) {
    throw Object.assign(new Error('Use Change password for your own account.'), { status: 409 });
  }

  const temporaryPassword = createTemporaryPassword();
  await db.update(users).set({
    passwordHash: await hashPassword(temporaryPassword),
    mustChangePassword: true,
    failedLoginAttempts: 0,
    lockedUntil: null,
    updatedAt: new Date(),
  }).where(eq(users.id, userId));
  return { temporaryPassword };
}
