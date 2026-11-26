import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { pool, closeDatabase } from './index.js';

const migrationsDirectory = join(dirname(fileURLToPath(import.meta.url)), '../../migrations');

try {
  await pool.query(`CREATE TABLE IF NOT EXISTS forgeiq_schema_migrations (
    filename varchar(180) PRIMARY KEY,
    applied_at timestamptz NOT NULL DEFAULT now()
  )`);

  const files = (await readdir(migrationsDirectory))
    .filter((file) => /^\d{4}_[a-z0-9_]+\.sql$/i.test(file))
    .sort();

  for (const filename of files) {
    const existing = await pool.query('SELECT 1 FROM forgeiq_schema_migrations WHERE filename = $1', [filename]);
    if (existing.rowCount) {
      process.stdout.write(`Already applied: ${filename}\n`);
      continue;
    }

    const sql = await readFile(join(migrationsDirectory, filename), 'utf8');
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(sql);
      await client.query('INSERT INTO forgeiq_schema_migrations(filename) VALUES ($1)', [filename]);
      await client.query('COMMIT');
      process.stdout.write(`Applied: ${filename}\n`);
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
  process.stdout.write('ForgeIQ database migrations are up to date.\n');
} catch (error) {
  process.stderr.write(`Migration failed: ${(error as Error).message}\n`);
  process.exitCode = 1;
} finally {
  await closeDatabase();
}
