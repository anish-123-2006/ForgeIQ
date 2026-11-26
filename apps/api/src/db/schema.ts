import {
  boolean,
  bigint,
  bigserial,
  date,
  integer,
  numeric,
  smallint,
  jsonb,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: uuid('id').defaultRandom().primaryKey(),
  fullName: varchar('full_name', { length: 120 }).notNull(),
  email: varchar('email', { length: 320 }).notNull(),
  passwordHash: text('password_hash').notNull(),
  isActive: boolean('is_active').notNull().default(true),
  mustChangePassword: boolean('must_change_password').notNull().default(false),
  failedLoginAttempts: integer('failed_login_attempts').notNull().default(0),
  lockedUntil: timestamp('locked_until', { withTimezone: true }),
  lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({ emailUnique: uniqueIndex('users_email_unique').on(table.email) }));

export const roles = pgTable('roles', {
  id: serial('id').primaryKey(),
  key: varchar('key', { length: 40 }).notNull().unique(),
  label: varchar('label', { length: 80 }).notNull(),
  description: text('description').notNull().default(''),
});

export const permissions = pgTable('permissions', {
  key: varchar('key', { length: 80 }).primaryKey(),
  description: text('description').notNull(),
});

export const userRoles = pgTable('user_roles', {
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  roleId: integer('role_id').notNull().references(() => roles.id, { onDelete: 'restrict' }),
}, (table) => ({ pk: primaryKey({ columns: [table.userId, table.roleId] }) }));

export const rolePermissions = pgTable('role_permissions', {
  roleId: integer('role_id').notNull().references(() => roles.id, { onDelete: 'cascade' }),
  permissionKey: varchar('permission_key', { length: 80 }).notNull().references(() => permissions.key, { onDelete: 'cascade' }),
}, (table) => ({ pk: primaryKey({ columns: [table.roleId, table.permissionKey] }) }));

export const auditEvents = pgTable('audit_events', {
  id: uuid('id').defaultRandom().primaryKey(),
  actorUserId: uuid('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
  action: varchar('action', { length: 100 }).notNull(),
  targetType: varchar('target_type', { length: 80 }).notNull(),
  targetId: varchar('target_id', { length: 120 }),
  ipAddress: varchar('ip_address', { length: 64 }),
  userAgent: text('user_agent'),
  metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});


// Module 03 — units and same-dimension conversion rules.
export const units = pgTable('units', {
  id: uuid('id').defaultRandom().primaryKey(),
  code: varchar('code', { length: 24 }).notNull().unique(),
  label: varchar('label', { length: 80 }).notNull(),
  dimension: varchar('dimension', { length: 32 }).notNull(),
  precision: integer('precision').notNull().default(3),
  isBase: boolean('is_base').notNull().default(false),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});
export const unitConversions = pgTable('unit_conversions', {
  id: uuid('id').defaultRandom().primaryKey(),
  fromUnitId: uuid('from_unit_id').notNull().references(() => units.id, { onDelete: 'restrict' }),
  toUnitId: uuid('to_unit_id').notNull().references(() => units.id, { onDelete: 'restrict' }),
  factor: numeric('factor', { precision: 24, scale: 12 }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

// Module 02 — master records.
export const inventoryItems = pgTable('inventory_items', {
  id: uuid('id').defaultRandom().primaryKey(),
  code: varchar('code', { length: 40 }).notNull().unique(),
  name: varchar('name', { length: 160 }).notNull(),
  itemType: varchar('item_type', { length: 24 }).notNull(),
  baseUnitId: uuid('base_unit_id').notNull().references(() => units.id, { onDelete: 'restrict' }),
  standardCostPaise: bigint('standard_cost_paise', { mode: 'number' }),
  trackStock: boolean('track_stock').notNull().default(true),
  description: text('description').notNull().default(''),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});
export const productFamilies = pgTable('product_families', {
  id: uuid('id').defaultRandom().primaryKey(),
  code: varchar('code', { length: 40 }).notNull().unique(),
  name: varchar('name', { length: 160 }).notNull(),
  category: varchar('category', { length: 80 }).notNull().default('Food'),
  description: text('description').notNull().default(''),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});
export const productVariants = pgTable('product_variants', {
  id: uuid('id').defaultRandom().primaryKey(),
  familyId: uuid('family_id').notNull().references(() => productFamilies.id, { onDelete: 'restrict' }),
  inventoryItemId: uuid('inventory_item_id').notNull().references(() => inventoryItems.id, { onDelete: 'restrict' }).unique(),
  code: varchar('code', { length: 40 }).notNull().unique(),
  name: varchar('name', { length: 160 }).notNull(),
  packWeightG: integer('pack_weight_g').notNull(),
  sellingPricePaise: bigint('selling_price_paise', { mode: 'number' }).notNull(),
  hsnCode: varchar('hsn_code', { length: 24 }),
  gstRateBps: integer('gst_rate_bps').notNull().default(500),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});
export const customers = pgTable('customers', {
  id: uuid('id').defaultRandom().primaryKey(),
  code: varchar('code', { length: 40 }).notNull().unique(),
  name: varchar('name', { length: 160 }).notNull(),
  customerType: varchar('customer_type', { length: 24 }).notNull(),
  gstin: varchar('gstin', { length: 20 }),
  state: varchar('state', { length: 100 }).notNull(),
  stateCode: varchar('state_code', { length: 4 }),
  email: varchar('email', { length: 320 }),
  phone: varchar('phone', { length: 32 }),
  billingAddress: text('billing_address').notNull().default(''),
  creditLimitPaise: bigint('credit_limit_paise', { mode: 'number' }).notNull().default(0),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});
export const suppliers = pgTable('suppliers', {
  id: uuid('id').defaultRandom().primaryKey(),
  code: varchar('code', { length: 40 }).notNull().unique(),
  name: varchar('name', { length: 160 }).notNull(),
  gstin: varchar('gstin', { length: 20 }),
  state: varchar('state', { length: 100 }).notNull().default(''),
  stateCode: varchar('state_code', { length: 4 }),
  email: varchar('email', { length: 320 }),
  phone: varchar('phone', { length: 32 }),
  address: text('address').notNull().default(''),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});
export const priceLists = pgTable('price_lists', {
  id: uuid('id').defaultRandom().primaryKey(),
  code: varchar('code', { length: 40 }).notNull().unique(),
  name: varchar('name', { length: 120 }).notNull(),
  currency: varchar('currency', { length: 3 }).notNull().default('INR'),
  validFrom: date('valid_from'),
  validTo: date('valid_to'),
  isDefault: boolean('is_default').notNull().default(false),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});
export const priceListItems = pgTable('price_list_items', {
  id: uuid('id').defaultRandom().primaryKey(),
  priceListId: uuid('price_list_id').notNull().references(() => priceLists.id, { onDelete: 'restrict' }),
  productVariantId: uuid('product_variant_id').notNull().references(() => productVariants.id, { onDelete: 'restrict' }),
  unitPricePaise: bigint('unit_price_paise', { mode: 'number' }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});
export const customerPriceLists = pgTable('customer_price_lists', {
  id: uuid('id').defaultRandom().primaryKey(),
  customerId: uuid('customer_id').notNull().references(() => customers.id, { onDelete: 'restrict' }),
  priceListId: uuid('price_list_id').notNull().references(() => priceLists.id, { onDelete: 'restrict' }),
  validFrom: date('valid_from').notNull(),
  validTo: date('valid_to'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

// Module 04 — versioned factory configuration.
export const factorySettings = pgTable('factory_settings', {
  id: smallint('id').primaryKey(),
  factoryName: varchar('factory_name', { length: 160 }).notNull(),
  gstin: varchar('gstin', { length: 20 }),
  address: text('address').notNull().default(''),
  city: varchar('city', { length: 100 }).notNull().default(''),
  state: varchar('state', { length: 100 }).notNull(),
  stateCode: varchar('state_code', { length: 4 }).notNull(),
  financialYearStartMonth: integer('financial_year_start_month').notNull(),
  invoicePrefix: varchar('invoice_prefix', { length: 24 }).notNull(),
  nextInvoiceSequence: integer('next_invoice_sequence').notNull(),
  gstRateBps: integer('gst_rate_bps').notNull(),
  cgstRateBps: integer('cgst_rate_bps').notNull(),
  sgstRateBps: integer('sgst_rate_bps').notNull(),
  igstRateBps: integer('igst_rate_bps').notNull(),
  varianceTolerancePct: numeric('variance_tolerance_pct', { precision: 8, scale: 3 }).notNull(),
  costingMethod: varchar('costing_method', { length: 32 }).notNull(),
  featureFlags: jsonb('feature_flags').$type<Record<string, boolean>>().notNull().default({}),
  versionNo: integer('version_no').notNull().default(1),
  updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});
export const factorySettingVersions = pgTable('factory_setting_versions', {
  id: uuid('id').defaultRandom().primaryKey(),
  versionNo: integer('version_no').notNull().unique(),
  snapshot: jsonb('snapshot').$type<Record<string, unknown>>().notNull(),
  effectiveFrom: timestamp('effective_from', { withTimezone: true }).notNull().defaultNow(),
  changedBy: uuid('changed_by').references(() => users.id, { onDelete: 'set null' }),
  changeReason: text('change_reason').notNull().default(''),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});
export const stockReorderLevels = pgTable('stock_reorder_levels', {
  id: uuid('id').defaultRandom().primaryKey(),
  inventoryItemId: uuid('inventory_item_id').notNull().references(() => inventoryItems.id, { onDelete: 'restrict' }).unique(),
  thresholdQuantity: numeric('threshold_quantity', { precision: 24, scale: 6 }).notNull().default('0'),
  updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

// Module 05 — purchase documents, goods receipts and append-only inventory movements.
export const purchases = pgTable('purchases', {
  id: uuid('id').defaultRandom().primaryKey(),
  purchaseNumber: varchar('purchase_number', { length: 40 }).notNull().unique(),
  supplierId: uuid('supplier_id').notNull().references(() => suppliers.id, { onDelete: 'restrict' }),
  supplierInvoiceNumber: varchar('supplier_invoice_number', { length: 80 }),
  purchaseDate: date('purchase_date').notNull(),
  notes: text('notes').notNull().default(''),
  status: varchar('status', { length: 20 }).notNull().default('draft'),
  subtotalPaise: bigint('subtotal_paise', { mode: 'number' }).notNull().default(0),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  postedAt: timestamp('posted_at', { withTimezone: true }),
});
export const purchaseLines = pgTable('purchase_lines', {
  id: uuid('id').defaultRandom().primaryKey(),
  purchaseId: uuid('purchase_id').notNull().references(() => purchases.id, { onDelete: 'restrict' }),
  lineNumber: integer('line_number').notNull(),
  inventoryItemId: uuid('inventory_item_id').notNull().references(() => inventoryItems.id, { onDelete: 'restrict' }),
  orderedQuantity: numeric('ordered_quantity', { precision: 24, scale: 6 }).notNull(),
  purchaseUnitId: uuid('purchase_unit_id').notNull().references(() => units.id, { onDelete: 'restrict' }),
  unitRatePaise: bigint('unit_rate_paise', { mode: 'number' }).notNull(),
  lineTotalPaise: bigint('line_total_paise', { mode: 'number' }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});
export const goodsReceipts = pgTable('goods_receipts', {
  id: uuid('id').defaultRandom().primaryKey(),
  receiptNumber: varchar('receipt_number', { length: 40 }).notNull().unique(),
  purchaseId: uuid('purchase_id').notNull().references(() => purchases.id, { onDelete: 'restrict' }).unique(),
  status: varchar('status', { length: 20 }).notNull().default('received'),
  receivedBy: uuid('received_by').references(() => users.id, { onDelete: 'set null' }),
  receivedAt: timestamp('received_at', { withTimezone: true }).notNull().defaultNow(),
  postedAt: timestamp('posted_at', { withTimezone: true }),
  notes: text('notes').notNull().default(''),
});
export const goodsReceiptLines = pgTable('goods_receipt_lines', {
  id: uuid('id').defaultRandom().primaryKey(),
  goodsReceiptId: uuid('goods_receipt_id').notNull().references(() => goodsReceipts.id, { onDelete: 'restrict' }),
  purchaseLineId: uuid('purchase_line_id').notNull().references(() => purchaseLines.id, { onDelete: 'restrict' }),
  inventoryItemId: uuid('inventory_item_id').notNull().references(() => inventoryItems.id, { onDelete: 'restrict' }),
  receivedQuantity: numeric('received_quantity', { precision: 24, scale: 6 }).notNull(),
  receivedUnitId: uuid('received_unit_id').notNull().references(() => units.id, { onDelete: 'restrict' }),
  baseQuantity: numeric('base_quantity', { precision: 24, scale: 6 }).notNull(),
  unitRatePaise: bigint('unit_rate_paise', { mode: 'number' }).notNull(),
});
export const stockMovements = pgTable('stock_movements', {
  id: uuid('id').defaultRandom().primaryKey(),
  ledgerSequence: bigserial('ledger_sequence', { mode: 'number' }).notNull(),
  inventoryItemId: uuid('inventory_item_id').notNull().references(() => inventoryItems.id, { onDelete: 'restrict' }),
  movementType: varchar('movement_type', { length: 32 }).notNull(),
  quantityBase: numeric('quantity_base', { precision: 24, scale: 6 }).notNull(),
  baseUnitId: uuid('base_unit_id').notNull().references(() => units.id, { onDelete: 'restrict' }),
  sourceType: varchar('source_type', { length: 40 }).notNull(),
  sourceId: varchar('source_id', { length: 120 }).notNull(),
  sourceLineId: varchar('source_line_id', { length: 120 }).notNull(),
  actorUserId: uuid('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
  note: text('note').notNull().default(''),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

// Modules 06-10: inventory adjustments, BOMs, production, sales, invoicing and dispatch.
export const bomHeaders = pgTable('bom_headers', {
  id: uuid('id').defaultRandom().primaryKey(),
  code: varchar('code', { length: 40 }).notNull().unique(),
  name: varchar('name', { length: 160 }).notNull(),
  productVariantId: uuid('product_variant_id').notNull().references(() => productVariants.id, { onDelete: 'restrict' }).unique(),
  description: text('description').notNull().default(''),
  isActive: boolean('is_active').notNull().default(true),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});
export const bomVersions = pgTable('bom_versions', {
  id: uuid('id').defaultRandom().primaryKey(),
  bomHeaderId: uuid('bom_header_id').notNull().references(() => bomHeaders.id, { onDelete: 'restrict' }),
  versionNo: integer('version_no').notNull(),
  status: varchar('status', { length: 16 }).notNull().default('draft'),
  batchQuantity: numeric('batch_quantity', { precision: 24, scale: 6 }).notNull().default('1'),
  expectedGoodOutput: numeric('expected_good_output', { precision: 24, scale: 6 }).notNull(),
  effectiveFrom: date('effective_from'),
  effectiveTo: date('effective_to'),
  notes: text('notes').notNull().default(''),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  activatedBy: uuid('activated_by').references(() => users.id, { onDelete: 'set null' }),
  activatedAt: timestamp('activated_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});
export const bomComponents = pgTable('bom_components', {
  id: uuid('id').defaultRandom().primaryKey(),
  bomVersionId: uuid('bom_version_id').notNull().references(() => bomVersions.id, { onDelete: 'restrict' }),
  lineNo: integer('line_no').notNull(),
  inventoryItemId: uuid('inventory_item_id').notNull().references(() => inventoryItems.id, { onDelete: 'restrict' }),
  quantity: numeric('quantity', { precision: 24, scale: 6 }).notNull(),
  unitId: uuid('unit_id').notNull().references(() => units.id, { onDelete: 'restrict' }),
  componentType: varchar('component_type', { length: 20 }).notNull(),
});
export const stockAdjustments = pgTable('stock_adjustments', {
  id: uuid('id').defaultRandom().primaryKey(),
  adjustmentNumber: varchar('adjustment_number', { length: 40 }).notNull().unique(),
  status: varchar('status', { length: 16 }).notNull().default('draft'),
  reason: text('reason').notNull(),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  postedBy: uuid('posted_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  postedAt: timestamp('posted_at', { withTimezone: true }),
});
export const stockAdjustmentLines = pgTable('stock_adjustment_lines', {
  id: uuid('id').defaultRandom().primaryKey(),
  adjustmentId: uuid('adjustment_id').notNull().references(() => stockAdjustments.id, { onDelete: 'restrict' }),
  inventoryItemId: uuid('inventory_item_id').notNull().references(() => inventoryItems.id, { onDelete: 'restrict' }),
  systemQuantity: numeric('system_quantity', { precision: 24, scale: 6 }).notNull(),
  countedQuantity: numeric('counted_quantity', { precision: 24, scale: 6 }).notNull(),
  differenceQuantity: numeric('difference_quantity', { precision: 24, scale: 6 }).notNull(),
  baseUnitId: uuid('base_unit_id').notNull().references(() => units.id, { onDelete: 'restrict' }),
});
export const productionRuns = pgTable('production_runs', {
  id: uuid('id').defaultRandom().primaryKey(),
  runNumber: varchar('run_number', { length: 40 }).notNull().unique(),
  productVariantId: uuid('product_variant_id').notNull().references(() => productVariants.id, { onDelete: 'restrict' }),
  bomVersionId: uuid('bom_version_id').notNull().references(() => bomVersions.id, { onDelete: 'restrict' }),
  bomSnapshot: jsonb('bom_snapshot').$type<Record<string, unknown>>().notNull(),
  batchCount: numeric('batch_count', { precision: 24, scale: 6 }).notNull(),
  expectedOutput: numeric('expected_output', { precision: 24, scale: 6 }).notNull(),
  goodOutput: numeric('good_output', { precision: 24, scale: 6 }).notNull().default('0'),
  tolerancePct: numeric('tolerance_pct', { precision: 8, scale: 3 }).notNull().default('3'),
  status: varchar('status', { length: 16 }).notNull().default('draft'),
  notes: text('notes').notNull().default(''),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  postedBy: uuid('posted_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  postedAt: timestamp('posted_at', { withTimezone: true }),
});
export const productionRunLines = pgTable('production_run_lines', {
  id: uuid('id').defaultRandom().primaryKey(),
  productionRunId: uuid('production_run_id').notNull().references(() => productionRuns.id, { onDelete: 'restrict' }),
  inventoryItemId: uuid('inventory_item_id').notNull().references(() => inventoryItems.id, { onDelete: 'restrict' }),
  actualQuantity: numeric('actual_quantity', { precision: 24, scale: 6 }).notNull(),
  actualUnitId: uuid('actual_unit_id').notNull().references(() => units.id, { onDelete: 'restrict' }),
  actualBaseQuantity: numeric('actual_base_quantity', { precision: 24, scale: 6 }).notNull(),
  componentType: varchar('component_type', { length: 20 }).notNull(),
});
export const productionExceptions = pgTable('production_exceptions', {
  id: uuid('id').defaultRandom().primaryKey(),
  productionRunId: uuid('production_run_id').notNull().references(() => productionRuns.id, { onDelete: 'restrict' }),
  exceptionType: varchar('exception_type', { length: 40 }).notNull(),
  expectedValue: numeric('expected_value', { precision: 24, scale: 6 }).notNull(),
  actualValue: numeric('actual_value', { precision: 24, scale: 6 }).notNull(),
  variancePct: numeric('variance_pct', { precision: 12, scale: 4 }),
  severity: varchar('severity', { length: 16 }).notNull().default('warning'),
  status: varchar('status', { length: 16 }).notNull().default('open'),
  reason: text('reason'),
  reviewedBy: uuid('reviewed_by').references(() => users.id, { onDelete: 'set null' }),
  reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});
export const customerSalesmen = pgTable('customer_salesmen', {
  customerId: uuid('customer_id').notNull().references(() => customers.id, { onDelete: 'restrict' }),
  salesmanUserId: uuid('salesman_user_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
  assignedBy: uuid('assigned_by').references(() => users.id, { onDelete: 'set null' }),
  assignedAt: timestamp('assigned_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({ pk: primaryKey({ columns: [table.customerId, table.salesmanUserId] }) }));
export const salesOrders = pgTable('sales_orders', {
  id: uuid('id').defaultRandom().primaryKey(),
  orderNumber: varchar('order_number', { length: 40 }).notNull().unique(),
  customerId: uuid('customer_id').notNull().references(() => customers.id, { onDelete: 'restrict' }),
  salesmanUserId: uuid('salesman_user_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
  status: varchar('status', { length: 20 }).notNull().default('submitted'),
  idempotencyKey: uuid('idempotency_key').notNull(),
  notes: text('notes').notNull().default(''),
  requiredBy: date('required_by'),
  submittedAt: timestamp('submitted_at', { withTimezone: true }).notNull().defaultNow(),
  approvedBy: uuid('approved_by').references(() => users.id, { onDelete: 'set null' }),
  approvedAt: timestamp('approved_at', { withTimezone: true }),
  rejectedBy: uuid('rejected_by').references(() => users.id, { onDelete: 'set null' }),
  rejectedAt: timestamp('rejected_at', { withTimezone: true }),
  rejectionReason: text('rejection_reason'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});
export const salesOrderLines = pgTable('sales_order_lines', {
  id: uuid('id').defaultRandom().primaryKey(),
  orderId: uuid('order_id').notNull().references(() => salesOrders.id, { onDelete: 'restrict' }),
  lineNo: integer('line_no').notNull(),
  productVariantId: uuid('product_variant_id').notNull().references(() => productVariants.id, { onDelete: 'restrict' }),
  inventoryItemId: uuid('inventory_item_id').notNull().references(() => inventoryItems.id, { onDelete: 'restrict' }),
  quantity: numeric('quantity', { precision: 24, scale: 6 }).notNull(),
  quantityBase: numeric('quantity_base', { precision: 24, scale: 6 }).notNull(),
  unitPricePaise: bigint('unit_price_paise', { mode: 'number' }).notNull(),
  lineTotalPaise: bigint('line_total_paise', { mode: 'number' }).notNull(),
  priceSource: varchar('price_source', { length: 24 }).notNull().default('variant'),
});
export const orderStatusHistory = pgTable('order_status_history', {
  id: uuid('id').defaultRandom().primaryKey(),
  orderId: uuid('order_id').notNull().references(() => salesOrders.id, { onDelete: 'restrict' }),
  fromStatus: varchar('from_status', { length: 20 }),
  toStatus: varchar('to_status', { length: 20 }).notNull(),
  changedBy: uuid('changed_by').references(() => users.id, { onDelete: 'set null' }),
  reason: text('reason').notNull().default(''),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});
export const stockReservations = pgTable('stock_reservations', {
  id: uuid('id').defaultRandom().primaryKey(),
  orderId: uuid('order_id').notNull().references(() => salesOrders.id, { onDelete: 'restrict' }),
  orderLineId: uuid('order_line_id').notNull().unique().references(() => salesOrderLines.id, { onDelete: 'restrict' }),
  inventoryItemId: uuid('inventory_item_id').notNull().references(() => inventoryItems.id, { onDelete: 'restrict' }),
  quantityBase: numeric('quantity_base', { precision: 24, scale: 6 }).notNull(),
  status: varchar('status', { length: 16 }).notNull().default('active'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});
export const invoices = pgTable('invoices', {
  id: uuid('id').defaultRandom().primaryKey(),
  invoiceNumber: varchar('invoice_number', { length: 60 }).notNull().unique(),
  orderId: uuid('order_id').notNull().unique().references(() => salesOrders.id, { onDelete: 'restrict' }),
  customerId: uuid('customer_id').notNull().references(() => customers.id, { onDelete: 'restrict' }),
  invoiceDate: date('invoice_date').notNull().defaultNow(),
  financialYear: varchar('financial_year', { length: 12 }).notNull(),
  factorySnapshot: jsonb('factory_snapshot').$type<Record<string, unknown>>().notNull(),
  customerSnapshot: jsonb('customer_snapshot').$type<Record<string, unknown>>().notNull(),
  taxSnapshot: jsonb('tax_snapshot').$type<Record<string, unknown>>().notNull(),
  taxablePaise: bigint('taxable_paise', { mode: 'number' }).notNull(),
  cgstPaise: bigint('cgst_paise', { mode: 'number' }).notNull().default(0),
  sgstPaise: bigint('sgst_paise', { mode: 'number' }).notNull().default(0),
  igstPaise: bigint('igst_paise', { mode: 'number' }).notNull().default(0),
  totalPaise: bigint('total_paise', { mode: 'number' }).notNull(),
  status: varchar('status', { length: 16 }).notNull().default('issued'),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});
export const invoiceLines = pgTable('invoice_lines', {
  id: uuid('id').defaultRandom().primaryKey(),
  invoiceId: uuid('invoice_id').notNull().references(() => invoices.id, { onDelete: 'restrict' }),
  orderLineId: uuid('order_line_id').notNull().references(() => salesOrderLines.id, { onDelete: 'restrict' }),
  productVariantId: uuid('product_variant_id').notNull().references(() => productVariants.id, { onDelete: 'restrict' }),
  inventoryItemId: uuid('inventory_item_id').notNull().references(() => inventoryItems.id, { onDelete: 'restrict' }),
  productCode: varchar('product_code', { length: 40 }).notNull(),
  productName: varchar('product_name', { length: 160 }).notNull(),
  hsnCode: varchar('hsn_code', { length: 24 }),
  quantity: numeric('quantity', { precision: 24, scale: 6 }).notNull(),
  quantityBase: numeric('quantity_base', { precision: 24, scale: 6 }).notNull(),
  unitPricePaise: bigint('unit_price_paise', { mode: 'number' }).notNull(),
  taxablePaise: bigint('taxable_paise', { mode: 'number' }).notNull(),
  gstRateBps: integer('gst_rate_bps').notNull(),
});
export const dispatches = pgTable('dispatches', {
  id: uuid('id').defaultRandom().primaryKey(),
  dispatchNumber: varchar('dispatch_number', { length: 40 }).notNull().unique(),
  invoiceId: uuid('invoice_id').notNull().unique().references(() => invoices.id, { onDelete: 'restrict' }),
  dispatchedBy: uuid('dispatched_by').references(() => users.id, { onDelete: 'set null' }),
  dispatchedAt: timestamp('dispatched_at', { withTimezone: true }).notNull().defaultNow(),
  notes: text('notes').notNull().default(''),
});
export const dispatchLines = pgTable('dispatch_lines', {
  id: uuid('id').defaultRandom().primaryKey(),
  dispatchId: uuid('dispatch_id').notNull().references(() => dispatches.id, { onDelete: 'restrict' }),
  invoiceLineId: uuid('invoice_line_id').notNull().references(() => invoiceLines.id, { onDelete: 'restrict' }),
  inventoryItemId: uuid('inventory_item_id').notNull().references(() => inventoryItems.id, { onDelete: 'restrict' }),
  quantityBase: numeric('quantity_base', { precision: 24, scale: 6 }).notNull(),
  baseUnitId: uuid('base_unit_id').notNull().references(() => units.id, { onDelete: 'restrict' }),
});
export const creditNotes = pgTable('credit_notes', {
  id: uuid('id').defaultRandom().primaryKey(),
  creditNoteNumber: varchar('credit_note_number', { length: 60 }).notNull().unique(),
  invoiceId: uuid('invoice_id').notNull().unique().references(() => invoices.id, { onDelete: 'restrict' }),
  reason: text('reason').notNull(),
  taxablePaise: bigint('taxable_paise', { mode: 'number' }).notNull(),
  cgstPaise: bigint('cgst_paise', { mode: 'number' }).notNull(),
  sgstPaise: bigint('sgst_paise', { mode: 'number' }).notNull(),
  igstPaise: bigint('igst_paise', { mode: 'number' }).notNull(),
  totalPaise: bigint('total_paise', { mode: 'number' }).notNull(),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

// Module 11 — immutable receipts, allocations and explicit reversals.
export const payments = pgTable('payments', {
  id: uuid('id').defaultRandom().primaryKey(),
  paymentNumber: varchar('payment_number', { length: 48 }).notNull().unique(),
  customerId: uuid('customer_id').notNull().references(() => customers.id, { onDelete: 'restrict' }),
  paymentDate: date('payment_date').notNull().defaultNow(),
  amountPaise: bigint('amount_paise', { mode: 'number' }).notNull(),
  paymentMethod: varchar('payment_method', { length: 24 }).notNull(),
  referenceNumber: varchar('reference_number', { length: 120 }),
  notes: text('notes').notNull().default(''),
  receivedBy: uuid('received_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});
export const paymentAllocations = pgTable('payment_allocations', {
  id: uuid('id').defaultRandom().primaryKey(),
  paymentId: uuid('payment_id').notNull().references(() => payments.id, { onDelete: 'restrict' }),
  invoiceId: uuid('invoice_id').notNull().references(() => invoices.id, { onDelete: 'restrict' }),
  amountPaise: bigint('amount_paise', { mode: 'number' }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});
export const paymentReversals = pgTable('payment_reversals', {
  id: uuid('id').defaultRandom().primaryKey(),
  paymentId: uuid('payment_id').notNull().unique().references(() => payments.id, { onDelete: 'restrict' }),
  reason: text('reason').notNull(),
  reversedBy: uuid('reversed_by').references(() => users.id, { onDelete: 'set null' }),
  reversedAt: timestamp('reversed_at', { withTimezone: true }).notNull().defaultNow(),
});

// Module 12 — reproducible cost snapshots; each line records its valuation evidence.
export const productionCosts = pgTable('production_costs', {
  id: uuid('id').defaultRandom().primaryKey(),
  productionRunId: uuid('production_run_id').notNull().unique().references(() => productionRuns.id, { onDelete: 'restrict' }),
  valuationMethod: varchar('valuation_method', { length: 32 }).notNull(),
  outputQuantity: numeric('output_quantity', { precision: 24, scale: 6 }).notNull(),
  materialCostPaise: bigint('material_cost_paise', { mode: 'number' }).notNull().default(0),
  packagingCostPaise: bigint('packaging_cost_paise', { mode: 'number' }).notNull().default(0),
  overheadCostPaise: bigint('overhead_cost_paise', { mode: 'number' }).notNull().default(0),
  totalCostPaise: bigint('total_cost_paise', { mode: 'number' }).notNull(),
  costPerOutputPaise: numeric('cost_per_output_paise', { precision: 24, scale: 6 }).notNull(),
  sellingPricePaise: bigint('selling_price_paise', { mode: 'number' }),
  calculationSnapshot: jsonb('calculation_snapshot').$type<Record<string, unknown>>().notNull(),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});
export const productionCostLines = pgTable('production_cost_lines', {
  id: uuid('id').defaultRandom().primaryKey(),
  productionCostId: uuid('production_cost_id').notNull().references(() => productionCosts.id, { onDelete: 'restrict' }),
  lineKind: varchar('line_kind', { length: 20 }).notNull(),
  inventoryItemId: uuid('inventory_item_id').references(() => inventoryItems.id, { onDelete: 'restrict' }),
  description: varchar('description', { length: 180 }).notNull(),
  quantityBase: numeric('quantity_base', { precision: 24, scale: 6 }),
  baseUnitId: uuid('base_unit_id').references(() => units.id, { onDelete: 'restrict' }),
  unitRatePaise: numeric('unit_rate_paise', { precision: 24, scale: 6 }),
  amountPaise: bigint('amount_paise', { mode: 'number' }).notNull(),
  valuationMethod: varchar('valuation_method', { length: 32 }),
  evidence: jsonb('evidence').$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

// Module 13 — audit history for production exception lifecycle transitions.
export const productionExceptionEvents = pgTable('production_exception_events', {
  id: uuid('id').defaultRandom().primaryKey(),
  exceptionId: uuid('exception_id').notNull().references(() => productionExceptions.id, { onDelete: 'restrict' }),
  fromStatus: varchar('from_status', { length: 20 }),
  toStatus: varchar('to_status', { length: 20 }).notNull(),
  reasonCode: varchar('reason_code', { length: 40 }),
  comment: text('comment').notNull().default(''),
  actorUserId: uuid('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

// Module 14 — reconciliation evidence snapshots.
export const reconciliationRuns = pgTable('reconciliation_runs', {
  id: uuid('id').defaultRandom().primaryKey(),
  runNumber: varchar('run_number', { length: 48 }).notNull().unique(),
  periodFrom: date('period_from'),
  periodTo: date('period_to'),
  status: varchar('status', { length: 16 }).notNull().default('completed'),
  totalLines: integer('total_lines').notNull().default(0),
  matchedLines: integer('matched_lines').notNull().default(0),
  varianceLines: integer('variance_lines').notNull().default(0),
  summary: jsonb('summary').$type<Record<string, unknown>>().notNull().default({}),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});
export const reconciliationLines = pgTable('reconciliation_lines', {
  id: uuid('id').defaultRandom().primaryKey(),
  reconciliationRunId: uuid('reconciliation_run_id').notNull().references(() => reconciliationRuns.id, { onDelete: 'restrict' }),
  checkType: varchar('check_type', { length: 40 }).notNull(),
  subjectType: varchar('subject_type', { length: 40 }).notNull(),
  subjectId: varchar('subject_id', { length: 120 }),
  subjectLabel: varchar('subject_label', { length: 180 }).notNull(),
  expectedValue: numeric('expected_value', { precision: 24, scale: 6 }).notNull(),
  actualValue: numeric('actual_value', { precision: 24, scale: 6 }).notNull(),
  differenceValue: numeric('difference_value', { precision: 24, scale: 6 }).notNull(),
  valueUnit: varchar('value_unit', { length: 24 }).notNull(),
  status: varchar('status', { length: 16 }).notNull(),
  evidence: jsonb('evidence').$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

// Module 16 — accepted offline order sync evidence.
export const offlineSyncEvents = pgTable('offline_sync_events', {
  id: uuid('id').defaultRandom().primaryKey(),
  actorUserId: uuid('actor_user_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
  idempotencyKey: uuid('idempotency_key').notNull(),
  salesOrderId: uuid('sales_order_id').notNull().references(() => salesOrders.id, { onDelete: 'restrict' }).unique(),
  clientCreatedAt: timestamp('client_created_at', { withTimezone: true }),
  acceptedAt: timestamp('accepted_at', { withTimezone: true }).notNull().defaultNow(),
  clientMetadata: jsonb('client_metadata').$type<Record<string, unknown>>().notNull().default({}),
});

// Module 17 — immutable production planning recommendations (never stock postings).
export const productionPlans = pgTable('production_plans', {
  id: uuid('id').defaultRandom().primaryKey(),
  planNumber: varchar('plan_number', { length: 48 }).notNull().unique(),
  requiredBy: date('required_by'),
  includeSubmittedDemand: boolean('include_submitted_demand').notNull().default(false),
  status: varchar('status', { length: 20 }).notNull().default('recommendation'),
  totalProductLines: integer('total_product_lines').notNull().default(0),
  linesWithShortage: integer('lines_with_shortage').notNull().default(0),
  summary: jsonb('summary').$type<Record<string, unknown>>().notNull().default({}),
  inputSnapshot: jsonb('input_snapshot').$type<Record<string, unknown>>().notNull().default({}),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});
export const productionPlanLines = pgTable('production_plan_lines', {
  id: uuid('id').defaultRandom().primaryKey(),
  productionPlanId: uuid('production_plan_id').notNull().references(() => productionPlans.id, { onDelete: 'restrict' }),
  productVariantId: uuid('product_variant_id').notNull().references(() => productVariants.id, { onDelete: 'restrict' }),
  inventoryItemId: uuid('inventory_item_id').notNull().references(() => inventoryItems.id, { onDelete: 'restrict' }),
  bomVersionId: uuid('bom_version_id').references(() => bomVersions.id, { onDelete: 'restrict' }),
  approvedDemand: numeric('approved_demand', { precision: 24, scale: 6 }).notNull().default('0'),
  submittedDemand: numeric('submitted_demand', { precision: 24, scale: 6 }).notNull().default('0'),
  includedDemand: numeric('included_demand', { precision: 24, scale: 6 }).notNull().default('0'),
  reservedForDemand: numeric('reserved_for_demand', { precision: 24, scale: 6 }).notNull().default('0'),
  onHandQuantity: numeric('on_hand_quantity', { precision: 24, scale: 6 }).notNull().default('0'),
  totalReservedQuantity: numeric('total_reserved_quantity', { precision: 24, scale: 6 }).notNull().default('0'),
  availableQuantity: numeric('available_quantity', { precision: 24, scale: 6 }).notNull().default('0'),
  uncoveredDemand: numeric('uncovered_demand', { precision: 24, scale: 6 }).notNull().default('0'),
  netProductionQuantity: numeric('net_production_quantity', { precision: 24, scale: 6 }).notNull().default('0'),
  recommendedBatches: numeric('recommended_batches', { precision: 24, scale: 6 }).notNull().default('0'),
  expectedGoodOutputPerBatch: numeric('expected_good_output_per_batch', { precision: 24, scale: 6 }),
  expectedSurplus: numeric('expected_surplus', { precision: 24, scale: 6 }).notNull().default('0'),
  lineStatus: varchar('line_status', { length: 24 }).notNull().default('ready'),
  materialRequirements: jsonb('material_requirements').$type<Array<Record<string, unknown>>>().notNull().default([]),
  sourceOrderIds: jsonb('source_order_ids').$type<string[]>().notNull().default([]),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

// Module 18 — append-only LLM/advisory audit and human feedback records.
export const aiAssistantRequests = pgTable('ai_assistant_requests', {
  id: uuid('id').defaultRandom().primaryKey(),
  actorUserId: uuid('actor_user_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
  question: text('question').notNull(),
  provider: varchar('provider', { length: 32 }).notNull(),
  model: varchar('model', { length: 120 }).notNull(),
  promptVersion: varchar('prompt_version', { length: 40 }).notNull(),
  accessScope: jsonb('access_scope').$type<string[]>().notNull().default([]),
  sourceRefs: jsonb('source_refs').$type<Array<Record<string, unknown>>>().notNull().default([]),
  responsePayload: jsonb('response_payload').$type<Record<string, unknown>>().notNull(),
  status: varchar('status', { length: 24 }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});
export const aiAssistantFeedback = pgTable('ai_assistant_feedback', {
  id: uuid('id').defaultRandom().primaryKey(),
  requestId: uuid('request_id').notNull().references(() => aiAssistantRequests.id, { onDelete: 'restrict' }),
  actorUserId: uuid('actor_user_id').notNull().references(() => users.id, { onDelete: 'restrict' }),
  rating: varchar('rating', { length: 16 }).notNull(),
  comment: text('comment').notNull().default(''),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});
