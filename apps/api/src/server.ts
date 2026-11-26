import { app } from './app.js';
import { env } from './config/env.js';
import { closeDatabase } from './db/index.js';

const server = app.listen(env.PORT, () => {
  process.stdout.write(`ForgeIQ API listening on http://localhost:${env.PORT}\n`);
});

async function shutdown(signal: string) {
  process.stdout.write(`${signal} received; shutting down ForgeIQ API...\n`);
  server.close(async () => {
    await closeDatabase();
    process.exit(0);
  });
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
