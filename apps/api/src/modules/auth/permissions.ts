export const ROLE_KEYS = ['salesman', 'admin', 'production', 'auditor', 'owner'] as const;
export type RoleKey = typeof ROLE_KEYS[number];

export const ROLE_DEFINITIONS: Record<RoleKey, { label: string; description: string }> = {
  salesman: { label: 'Salesman', description: 'Creates orders and views only permitted own orders.' },
  admin: { label: 'Factory admin', description: 'Processes sales, billing, purchases and user administration.' },
  production: { label: 'Production supervisor', description: 'Manages material and production workflows.' },
  auditor: { label: 'Accountant / auditor', description: 'Read-only access to reports and audit evidence.' },
  owner: { label: 'Owner', description: 'Broad read access and control over factory configuration and users.' },
};

export const PERMISSION_DEFINITIONS: Record<string, string> = {
  'dashboard:read': 'View the role-appropriate dashboard.',
  'orders:create': 'Submit customer orders.',
  'orders:read:own': 'Read orders owned by the authenticated salesman.',
  'orders:read:any': 'Read all factory orders.',
  'orders:approve': 'Approve or reject submitted orders.',
  'billing:read': 'Read invoices and payment information.',
  'invoices:create': 'Create and post invoices.',
  'dispatch:create': 'Record dispatches.',
  'payments:create': 'Record customer payment receipts and allocate them to invoices.',
  'payments:reverse': 'Reverse a payment receipt with a reason and audit evidence.',
  'costing:read': 'Read posted production cost snapshots and their calculation evidence.',
  'costing:manage': 'Calculate and snapshot production cost with overhead allocations.',
  'audit:reconcile': 'Generate persisted stock, invoice, payment and production reconciliations.',
  'purchases:read': 'Read supplier purchases and goods receipts.',
  'purchases:create': 'Create draft supplier purchases.',
  'purchases:receive': 'Record received quantities against purchase lines.',
  'purchases:post': 'Post a goods receipt and create stock ledger movements.',
  'masters:read': 'Read product, inventory item, customer, supplier and price-list masters.',
  'masters:manage': 'Create and update master records and price lists.',
  'units:read': 'Read unit catalogue and conversion rules.',
  'units:manage': 'Create units and configure same-dimension conversion rules.',
  'settings:read': 'Read factory configuration and its change history.',
  'inventory:read': 'Read inventory balances and movements.',
  'inventory:adjust': 'Create and post controlled inventory adjustments.',
  'bom:manage': 'Create BOMs and manage draft and active BOM versions.',
  'orders:customer_assign': 'Assign customers to individual salesmen.',
  'billing:credit': 'Issue credit notes against issued invoices.',
  'production:read': 'Read production runs and costing.',
  'production:manage': 'Manage production and material workflows.',
  'production:post': 'Post production runs.',
  'production:investigate': 'Record production exception explanations.',
  'production:review': 'Review and acknowledge production exceptions.',
  'planning:read': 'View production planning.',
  'planning:manage': 'Generate and save production planning recommendations.',
  'assistant:feedback': 'Submit feedback on advisory assistant responses.',
  'reports:read': 'View and export reports.',
  'audit:read': 'Read audit events and reconciliation evidence.',
  'assistant:use': 'Use advisory intelligence features.',
  'benchmark:run': 'Run the demonstration benchmark.',
  'settings:manage': 'Manage factory configuration.',
  'users:manage': 'Create, update, deactivate and reset user accounts.',
};

export const ROLE_PERMISSIONS: Record<RoleKey, string[]> = {
  salesman: ['dashboard:read', 'orders:create', 'orders:read:own'],
  admin: [
    'dashboard:read', 'orders:read:any', 'orders:approve', 'billing:read', 'invoices:create',
    'dispatch:create', 'payments:create', 'payments:reverse', 'costing:read', 'costing:manage', 'purchases:read', 'purchases:create', 'purchases:receive', 'purchases:post',
    'masters:read', 'masters:manage', 'units:read', 'units:manage', 'inventory:read', 'inventory:adjust',
    'production:read', 'production:manage', 'production:post', 'bom:manage', 'planning:read', 'planning:manage', 'assistant:use', 'assistant:feedback', 'reports:read', 'audit:read', 'audit:reconcile', 'benchmark:run', 'settings:read', 'settings:manage', 'users:manage', 'orders:customer_assign', 'billing:credit',
  ],
  production: [
    'dashboard:read', 'masters:read', 'units:read', 'inventory:read', 'inventory:adjust', 'production:read', 'production:manage',
    'production:post', 'production:investigate', 'costing:read', 'costing:manage', 'bom:manage', 'planning:read', 'planning:manage', 'reports:read',
    'assistant:use', 'benchmark:run',
  ],
  auditor: ['dashboard:read', 'masters:read', 'units:read', 'purchases:read', 'billing:read', 'inventory:read', 'production:read', 'reports:read', 'audit:read', 'costing:read', 'assistant:use', 'assistant:feedback'],
  owner: [
    'dashboard:read', 'orders:read:any', 'masters:read', 'masters:manage', 'units:read', 'units:manage',
    'purchases:read', 'settings:read', 'billing:read', 'inventory:read', 'production:read',
    'reports:read', 'audit:read', 'audit:reconcile', 'costing:read', 'assistant:use', 'benchmark:run', 'settings:manage',
    'users:manage', 'production:review', 'planning:read', 'planning:manage', 'assistant:feedback', 'bom:manage', 'orders:customer_assign', 'billing:credit', 'payments:create', 'payments:reverse', 'costing:manage',
  ],
};

export function hasPermission(userPermissions: string[], required: string): boolean {
  return userPermissions.includes(required);
}

export function canGrantRoles(actorRoles: string[], requestedRoles: string[]): boolean {
  if (actorRoles.includes('owner')) return true;
  if (!actorRoles.includes('admin')) return false;
  // Factory admins can manage operational accounts, but cannot create another
  // administrator or owner. Elevation is reserved for an existing owner.
  return requestedRoles.every((role) => role !== 'admin' && role !== 'owner');
}

export function canAccessOwnedRecord(args: {
  actorId: string;
  ownerId: string;
  permissions: string[];
  ownPermission: string;
  anyPermission: string;
}): boolean {
  if (args.permissions.includes(args.anyPermission)) return true;
  return args.permissions.includes(args.ownPermission) && args.actorId === args.ownerId;
}
