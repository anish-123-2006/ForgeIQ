import { eq } from 'drizzle-orm';
import { env } from '../config/env.js';
import { db, closeDatabase } from './index.js';
import { roles, userRoles, users } from './schema.js';
import { hashPassword, validatePasswordStrength } from '../modules/auth/passwords.js';

try {
  const name = env.ADMIN_NAME?.trim();
  const email = env.ADMIN_EMAIL?.trim().toLowerCase();
  const password = env.ADMIN_PASSWORD;
  if (!name || !email || !password) throw new Error('Set ADMIN_NAME, ADMIN_EMAIL and ADMIN_PASSWORD in apps/api/.env first.');
  if (!validatePasswordStrength(password)) throw new Error('ADMIN_PASSWORD must be at least 12 characters and include letters and numbers.');

  const [existing] = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
  let userId = existing?.id;
  if (!userId) {
    const [created] = await db.insert(users).values({
      fullName: name,
      email,
      passwordHash: await hashPassword(password),
      isActive: true,
      mustChangePassword: false,
    }).returning({ id: users.id });
    if (!created) throw new Error('Bootstrap account could not be created.');
    userId = created.id;
  }

  // First account receives the owner role, which includes user administration.
  const [ownerRole] = await db.select({ id: roles.id }).from(roles).where(eq(roles.key, 'owner')).limit(1);
  if (!ownerRole) throw new Error('Roles are not seeded. Run npm run db:seed first.');
  await db.insert(userRoles).values({ userId, roleId: ownerRole.id }).onConflictDoNothing();
  process.stdout.write(`Bootstrap owner ready: ${email}\n`);
} catch (error) {
  process.stderr.write(`Bootstrap failed: ${(error as Error).message}\n`);
  process.exitCode = 1;
} finally {
  await closeDatabase();
}
