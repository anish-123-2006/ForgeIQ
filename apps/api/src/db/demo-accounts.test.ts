import { describe, expect, it } from 'vitest';
import { resolveDemoAccounts, type DemoRole } from './demo-accounts.js';

const remotePasswords: Record<DemoRole, string> = {
  salesman: 'RemoteSalesman2026!',
  admin: 'RemoteAdmin2026!',
  production: 'RemoteProduction2026!',
  auditor: 'RemoteAuditor2026!',
  owner: 'RemoteOwner2026!',
};
const missingPasswords: Record<DemoRole, string | undefined> = {
  salesman: undefined,
  admin: undefined,
  production: undefined,
  auditor: undefined,
  owner: undefined,
};

describe('demo account credentials', () => {
  it('uses the published credentials only for loopback databases', () => {
    const result = resolveDemoAccounts(
      'postgres://forgeiq:password@localhost:5432/forgeiq',
      'development',
      remotePasswords,
    );

    expect(result.isLocalDatabase).toBe(true);
    expect(result.accounts.map((account) => account.password)).toEqual([
      'SalesmanDemo2026!',
      'FactoryAdmin2026!',
      'ProductionDemo2026!',
      'AuditorDemo2026!',
      'OwnerDemo2026!',
    ]);
  });

  it('requires configured passwords for a non-local database', () => {
    expect(() => resolveDemoAccounts(
      'postgres://forgeiq:password@db.example.com/forgeiq',
      'development',
      missingPasswords,
    )).toThrow('Set a unique salesman demo password');
  });

  it('refuses to seed demo users in production', () => {
    expect(() => resolveDemoAccounts(
      'postgres://forgeiq:password@localhost:5432/forgeiq',
      'production',
      remotePasswords,
    )).toThrow('Demo accounts can only be seeded');
  });

  it('requires distinct passwords for non-local demo accounts', () => {
    const duplicatePasswords: Record<DemoRole, string> = {
      salesman: 'OneSharedPassword2026!',
      admin: 'OneSharedPassword2026!',
      production: 'OneSharedPassword2026!',
      auditor: 'OneSharedPassword2026!',
      owner: 'OneSharedPassword2026!',
    };

    expect(() => resolveDemoAccounts(
      'postgres://forgeiq:password@db.example.com/forgeiq',
      'development',
      duplicatePasswords,
    )).toThrow('Each demo role must have a different password');
  });
});
