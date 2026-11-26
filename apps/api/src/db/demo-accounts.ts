import { validatePasswordStrength } from '../modules/auth/passwords.js';

export const demoAccounts = [
  {
    fullName: 'Demo Salesman',
    email: 'judge.salesman@forgeiq.test',
    role: 'salesman',
  },
  {
    fullName: 'Demo Factory Admin',
    email: 'judge.admin@forgeiq.test',
    role: 'admin',
  },
  {
    fullName: 'Demo Production Supervisor',
    email: 'judge.production@forgeiq.test',
    role: 'production',
  },
  {
    fullName: 'Demo Auditor',
    email: 'judge.auditor@forgeiq.test',
    role: 'auditor',
  },
  {
    fullName: 'Demo Owner',
    email: 'judge.owner@forgeiq.test',
    role: 'owner',
  },
] as const;

export type DemoRole = (typeof demoAccounts)[number]['role'];

const localDemoPasswords: Record<DemoRole, string> = {
  salesman: 'SalesmanDemo2026!',
  admin: 'FactoryAdmin2026!',
  production: 'ProductionDemo2026!',
  auditor: 'AuditorDemo2026!',
  owner: 'OwnerDemo2026!',
};

export function resolveDemoAccounts(
  databaseUrl: string,
  nodeEnv: string,
  remotePasswords: Record<DemoRole, string | undefined>,
) {
  if (nodeEnv === 'production') {
    throw new Error('Demo accounts can only be seeded when NODE_ENV is not production.');
  }

  const databaseHost = new URL(databaseUrl).hostname.toLowerCase();
  const isLocalDatabase = ['localhost', '127.0.0.1', '::1', '[::1]'].includes(databaseHost);
  const passwords = isLocalDatabase ? localDemoPasswords : remotePasswords;
  const accounts = demoAccounts.map((account) => {
    const password = passwords[account.role];
    if (!password) {
      throw new Error(`Set a unique ${account.role} demo password in apps/api/.env for a non-local database.`);
    }
    if (!validatePasswordStrength(password)) {
      throw new Error(`The ${account.role} demo password must be at least 12 characters and include letters and numbers.`);
    }
    return { ...account, password };
  });

  if (new Set(accounts.map((account) => account.password)).size !== accounts.length) {
    throw new Error('Each demo role must have a different password.');
  }

  return { isLocalDatabase, accounts };
}
