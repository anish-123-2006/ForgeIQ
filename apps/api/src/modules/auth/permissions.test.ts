import { describe, expect, it } from 'vitest';
import { canAccessOwnedRecord, canGrantRoles, ROLE_PERMISSIONS } from './permissions.js';
import { validatePasswordStrength } from './passwords.js';

describe('ForgeIQ role permissions', () => {
  it('keeps the auditor read-only', () => {
    const writePermissions = ROLE_PERMISSIONS.auditor.filter((permission) =>
      ['orders:create', 'orders:approve', 'invoices:create', 'dispatch:create', 'payments:create',
        'inventory:adjust', 'production:post', 'production:investigate', 'settings:manage', 'users:manage', 'audit:reconcile', 'payments:reverse', 'costing:manage'].includes(permission),
    );
    expect(writePermissions).toEqual([]);
  });

  it('allows a salesman to access only their own order when no any-scope permission exists', () => {
    const base = { permissions: ['orders:read:own'], ownPermission: 'orders:read:own', anyPermission: 'orders:read:any' };
    expect(canAccessOwnedRecord({ ...base, actorId: 'sales-a', ownerId: 'sales-a' })).toBe(true);
    expect(canAccessOwnedRecord({ ...base, actorId: 'sales-a', ownerId: 'sales-b' })).toBe(false);
  });

  it('allows an admin or owner with all-order permission to access another salesman order', () => {
    expect(canAccessOwnedRecord({ actorId: 'admin-1', ownerId: 'sales-b', permissions: ['orders:read:any'], ownPermission: 'orders:read:own', anyPermission: 'orders:read:any' })).toBe(true);
  });

  it('prevents a factory admin from granting admin or owner roles', () => {
    expect(canGrantRoles(['admin'], ['production'])).toBe(true);
    expect(canGrantRoles(['admin'], ['owner'])).toBe(false);
    expect(canGrantRoles(['owner'], ['admin'])).toBe(true);
  });

  it('requires strong account passwords', () => {
    expect(validatePasswordStrength('forgeiqpassword')).toBe(false);
    expect(validatePasswordStrength('ForgeIQ-Access-2026')).toBe(true);
  });
});

describe('Foundation module permissions', () => {
  it('allows admins to manage masters, units, settings and purchase posting', () => {
    expect(ROLE_PERMISSIONS.admin).toEqual(expect.arrayContaining([
      'masters:read', 'masters:manage', 'units:read', 'units:manage',
      'settings:read', 'settings:manage', 'purchases:read', 'purchases:create', 'purchases:receive', 'purchases:post',
    ]));
  });

  it('keeps auditors read-only for masters, units and purchases', () => {
    expect(ROLE_PERMISSIONS.auditor).toEqual(expect.arrayContaining(['masters:read', 'units:read', 'purchases:read']));
    expect(ROLE_PERMISSIONS.auditor).not.toEqual(expect.arrayContaining([
      'masters:manage', 'units:manage', 'purchases:create', 'purchases:receive', 'purchases:post', 'settings:manage',
    ]));
  });

  it('allows production users to read master data and units but not create purchases', () => {
    expect(ROLE_PERMISSIONS.production).toEqual(expect.arrayContaining(['masters:read', 'units:read']));
    expect(ROLE_PERMISSIONS.production).not.toContain('purchases:create');
  });
});

describe('role-scoped reporting', () => {
  it('allows production staff to access production and costing reports without financial report permission', () => {
    expect(ROLE_PERMISSIONS.production).toContain('reports:read');
    expect(ROLE_PERMISSIONS.production).toContain('production:read');
    expect(ROLE_PERMISSIONS.production).toContain('costing:read');
    expect(ROLE_PERMISSIONS.production).not.toContain('billing:read');
    expect(ROLE_PERMISSIONS.production).not.toContain('purchases:read');
  });
});
