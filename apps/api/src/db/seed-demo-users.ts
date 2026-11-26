import { env } from '../config/env.js';
import { closeDatabase, pool } from './index.js';
import { hashPassword } from '../modules/auth/passwords.js';
import { demoAccounts, resolveDemoAccounts } from './demo-accounts.js';

try {
  const resolved = resolveDemoAccounts(env.DATABASE_URL, env.NODE_ENV, {
    salesman: env.DEMO_SALESMAN_PASSWORD,
    admin: env.DEMO_ADMIN_PASSWORD,
    production: env.DEMO_PRODUCTION_PASSWORD,
    auditor: env.DEMO_AUDITOR_PASSWORD,
    owner: env.DEMO_OWNER_PASSWORD,
  });
  const preparedAccounts: Array<(typeof demoAccounts)[number] & { password: string; passwordHash: string }> = [];

  for (const account of resolved.accounts) {
    const password = account.password;
    preparedAccounts.push({ ...account, password, passwordHash: await hashPassword(password) });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const customer = await client.query(
      "SELECT id FROM customers WHERE code='RETAILER-A' AND is_active=true",
    );
    if (!customer.rows[0]) {
      throw new Error('Seeded customer RETAILER-A is missing or inactive. Run npm run db:seed first.');
    }

    const roleRows = await client.query('SELECT id,key FROM roles');
    const roleIdByKey = new Map<string, number>(
      roleRows.rows.map((row: { id: number; key: string }) => [row.key, row.id]),
    );
    const userIdByRole = new Map<string, string>();

    for (const account of preparedAccounts) {
      const roleId = roleIdByKey.get(account.role);
      if (!roleId) throw new Error(`Role ${account.role} is missing. Run npm run db:seed first.`);

      const user = await client.query(
        `INSERT INTO users(full_name,email,password_hash,is_active,must_change_password,failed_login_attempts,locked_until)
         VALUES($1,$2,$3,true,false,0,NULL)
         ON CONFLICT(email) DO UPDATE SET full_name=EXCLUDED.full_name,password_hash=EXCLUDED.password_hash,
           is_active=true,must_change_password=false,failed_login_attempts=0,locked_until=NULL,updated_at=now()
         RETURNING id`,
        [account.fullName, account.email, account.passwordHash],
      );
      const userId = user.rows[0]?.id;
      if (!userId) throw new Error(`Could not create demo account for ${account.role}.`);

      await client.query('DELETE FROM user_roles WHERE user_id=$1', [userId]);
      await client.query('INSERT INTO user_roles(user_id,role_id) VALUES($1,$2)', [userId, roleId]);
      userIdByRole.set(account.role, userId);
    }

    await client.query(
      `INSERT INTO customer_salesmen(customer_id,salesman_user_id)
       VALUES($1,$2) ON CONFLICT(customer_id,salesman_user_id) DO NOTHING`,
      [customer.rows[0].id, userIdByRole.get('salesman')],
    );
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }

  const passwordSource = resolved.isLocalDatabase ? 'published local-only demo credentials' : 'apps/api/.env values';
  process.stdout.write(`Demo accounts are ready. Passwords were not printed; rerunning this command resets them to ${passwordSource}.\n`);
  for (const account of demoAccounts) {
    process.stdout.write(`${account.role}: ${account.email}\n`);
  }
} catch (error) {
  process.stderr.write(`Demo account seeding failed: ${(error as Error).message}\n`);
  process.exitCode = 1;
} finally {
  await closeDatabase();
}
