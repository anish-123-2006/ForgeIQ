-- Modules 06-10: inventory controls, BOMs, production, sales reservations,
-- invoices and dispatch. Source documents and stock movements are linked by IDs.

CREATE SEQUENCE IF NOT EXISTS forgeiq_adjustment_number_seq START 1;
CREATE SEQUENCE IF NOT EXISTS forgeiq_bom_number_seq START 1;
CREATE SEQUENCE IF NOT EXISTS forgeiq_production_run_seq START 1;
CREATE SEQUENCE IF NOT EXISTS forgeiq_order_number_seq START 1;
CREATE SEQUENCE IF NOT EXISTS forgeiq_dispatch_number_seq START 1;
CREATE SEQUENCE IF NOT EXISTS forgeiq_credit_note_seq START 1;

-- Module 07: BOM header -> immutable/effective BOM versions -> component lines.
CREATE TABLE IF NOT EXISTS bom_headers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code varchar(40) NOT NULL UNIQUE,
  name varchar(160) NOT NULL,
  product_variant_id uuid NOT NULL REFERENCES product_variants(id) ON DELETE RESTRICT,
  description text NOT NULL DEFAULT '',
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(product_variant_id)
);
CREATE TABLE IF NOT EXISTS bom_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bom_header_id uuid NOT NULL REFERENCES bom_headers(id) ON DELETE RESTRICT,
  version_no integer NOT NULL CHECK (version_no > 0),
  status varchar(16) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','retired')),
  batch_quantity numeric(24,6) NOT NULL DEFAULT 1 CHECK (batch_quantity > 0),
  expected_good_output numeric(24,6) NOT NULL CHECK (expected_good_output > 0),
  effective_from date,
  effective_to date,
  notes text NOT NULL DEFAULT '',
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  activated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  activated_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(bom_header_id, version_no),
  CHECK (effective_to IS NULL OR effective_from IS NULL OR effective_to >= effective_from)
);
CREATE UNIQUE INDEX IF NOT EXISTS bom_one_active_version_idx ON bom_versions(bom_header_id) WHERE status='active';
CREATE TABLE IF NOT EXISTS bom_components (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bom_version_id uuid NOT NULL REFERENCES bom_versions(id) ON DELETE RESTRICT,
  line_no integer NOT NULL CHECK (line_no > 0),
  inventory_item_id uuid NOT NULL REFERENCES inventory_items(id) ON DELETE RESTRICT,
  quantity numeric(24,6) NOT NULL CHECK (quantity > 0),
  unit_id uuid NOT NULL REFERENCES units(id) ON DELETE RESTRICT,
  component_type varchar(20) NOT NULL CHECK (component_type IN ('material','packaging')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(bom_version_id,line_no),
  UNIQUE(bom_version_id,inventory_item_id)
);
CREATE INDEX IF NOT EXISTS bom_versions_header_idx ON bom_versions(bom_header_id,version_no DESC);

-- Module 06: controlled physical counts and adjustments; posting creates ledger rows.
CREATE TABLE IF NOT EXISTS stock_adjustments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  adjustment_number varchar(40) NOT NULL UNIQUE,
  status varchar(16) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','posted','cancelled')),
  reason text NOT NULL,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  posted_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  posted_at timestamptz
);
CREATE TABLE IF NOT EXISTS stock_adjustment_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  adjustment_id uuid NOT NULL REFERENCES stock_adjustments(id) ON DELETE RESTRICT,
  inventory_item_id uuid NOT NULL REFERENCES inventory_items(id) ON DELETE RESTRICT,
  system_quantity numeric(24,6) NOT NULL,
  counted_quantity numeric(24,6) NOT NULL CHECK (counted_quantity >= 0),
  difference_quantity numeric(24,6) NOT NULL,
  base_unit_id uuid NOT NULL REFERENCES units(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(adjustment_id,inventory_item_id)
);

-- Module 08: draft runs snapshot the BOM; posting consumes stock and creates output atomically.
CREATE TABLE IF NOT EXISTS production_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_number varchar(40) NOT NULL UNIQUE,
  product_variant_id uuid NOT NULL REFERENCES product_variants(id) ON DELETE RESTRICT,
  bom_version_id uuid NOT NULL REFERENCES bom_versions(id) ON DELETE RESTRICT,
  bom_snapshot jsonb NOT NULL,
  batch_count numeric(24,6) NOT NULL CHECK (batch_count > 0),
  expected_output numeric(24,6) NOT NULL CHECK (expected_output > 0),
  good_output numeric(24,6) NOT NULL DEFAULT 0 CHECK (good_output >= 0),
  tolerance_pct numeric(8,3) NOT NULL DEFAULT 3,
  status varchar(16) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','posted','reversed')),
  notes text NOT NULL DEFAULT '',
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  posted_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  posted_at timestamptz
);
CREATE TABLE IF NOT EXISTS production_run_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  production_run_id uuid NOT NULL REFERENCES production_runs(id) ON DELETE RESTRICT,
  inventory_item_id uuid NOT NULL REFERENCES inventory_items(id) ON DELETE RESTRICT,
  actual_quantity numeric(24,6) NOT NULL CHECK (actual_quantity > 0),
  actual_unit_id uuid NOT NULL REFERENCES units(id) ON DELETE RESTRICT,
  actual_base_quantity numeric(24,6) NOT NULL CHECK (actual_base_quantity > 0),
  component_type varchar(20) NOT NULL CHECK (component_type IN ('material','packaging')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(production_run_id,inventory_item_id)
);
CREATE TABLE IF NOT EXISTS production_exceptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  production_run_id uuid NOT NULL REFERENCES production_runs(id) ON DELETE RESTRICT,
  exception_type varchar(40) NOT NULL,
  expected_value numeric(24,6) NOT NULL,
  actual_value numeric(24,6) NOT NULL,
  variance_pct numeric(12,4),
  severity varchar(16) NOT NULL DEFAULT 'warning' CHECK (severity IN ('info','warning','critical')),
  status varchar(16) NOT NULL DEFAULT 'open' CHECK (status IN ('open','explained','acknowledged','closed')),
  reason text,
  reviewed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(production_run_id,exception_type)
);
CREATE INDEX IF NOT EXISTS production_runs_created_idx ON production_runs(created_at DESC);
CREATE INDEX IF NOT EXISTS production_exceptions_status_idx ON production_exceptions(status,created_at DESC);

-- Module 09: salesmen are explicitly scoped to assigned customers.
CREATE TABLE IF NOT EXISTS customer_salesmen (
  customer_id uuid NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  salesman_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  assigned_by uuid REFERENCES users(id) ON DELETE SET NULL,
  assigned_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(customer_id,salesman_user_id)
);
CREATE TABLE IF NOT EXISTS sales_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_number varchar(40) NOT NULL UNIQUE,
  customer_id uuid NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  salesman_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  status varchar(20) NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted','approved','rejected','invoiced','dispatched','cancelled')),
  idempotency_key uuid NOT NULL,
  notes text NOT NULL DEFAULT '',
  submitted_at timestamptz NOT NULL DEFAULT now(),
  approved_by uuid REFERENCES users(id) ON DELETE SET NULL,
  approved_at timestamptz,
  rejected_by uuid REFERENCES users(id) ON DELETE SET NULL,
  rejected_at timestamptz,
  rejection_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(salesman_user_id,idempotency_key)
);
CREATE TABLE IF NOT EXISTS sales_order_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES sales_orders(id) ON DELETE RESTRICT,
  line_no integer NOT NULL CHECK (line_no > 0),
  product_variant_id uuid NOT NULL REFERENCES product_variants(id) ON DELETE RESTRICT,
  inventory_item_id uuid NOT NULL REFERENCES inventory_items(id) ON DELETE RESTRICT,
  quantity numeric(24,6) NOT NULL CHECK (quantity > 0),
  quantity_base numeric(24,6) NOT NULL CHECK (quantity_base > 0),
  unit_price_paise bigint NOT NULL CHECK (unit_price_paise >= 0),
  line_total_paise bigint NOT NULL CHECK (line_total_paise >= 0),
  price_source varchar(24) NOT NULL DEFAULT 'variant',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(order_id,line_no)
);
CREATE TABLE IF NOT EXISTS order_status_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES sales_orders(id) ON DELETE RESTRICT,
  from_status varchar(20),
  to_status varchar(20) NOT NULL,
  changed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  reason text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS stock_reservations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES sales_orders(id) ON DELETE RESTRICT,
  order_line_id uuid NOT NULL REFERENCES sales_order_lines(id) ON DELETE RESTRICT,
  inventory_item_id uuid NOT NULL REFERENCES inventory_items(id) ON DELETE RESTRICT,
  quantity_base numeric(24,6) NOT NULL CHECK (quantity_base > 0),
  status varchar(16) NOT NULL DEFAULT 'active' CHECK (status IN ('active','released','consumed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(order_line_id)
);
CREATE INDEX IF NOT EXISTS sales_orders_owner_idx ON sales_orders(salesman_user_id,created_at DESC);
CREATE INDEX IF NOT EXISTS sales_orders_status_idx ON sales_orders(status,created_at DESC);
CREATE INDEX IF NOT EXISTS stock_reservations_item_idx ON stock_reservations(inventory_item_id,status);

-- Module 10: immutable invoice snapshots, dispatches and credit notes.
CREATE TABLE IF NOT EXISTS invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_number varchar(60) NOT NULL UNIQUE,
  order_id uuid NOT NULL UNIQUE REFERENCES sales_orders(id) ON DELETE RESTRICT,
  customer_id uuid NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  invoice_date date NOT NULL DEFAULT CURRENT_DATE,
  financial_year varchar(12) NOT NULL,
  factory_snapshot jsonb NOT NULL,
  customer_snapshot jsonb NOT NULL,
  tax_snapshot jsonb NOT NULL,
  taxable_paise bigint NOT NULL CHECK (taxable_paise >= 0),
  cgst_paise bigint NOT NULL DEFAULT 0 CHECK (cgst_paise >= 0),
  sgst_paise bigint NOT NULL DEFAULT 0 CHECK (sgst_paise >= 0),
  igst_paise bigint NOT NULL DEFAULT 0 CHECK (igst_paise >= 0),
  total_paise bigint NOT NULL CHECK (total_paise >= 0),
  status varchar(16) NOT NULL DEFAULT 'issued' CHECK (status IN ('issued','credited')),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS invoice_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id uuid NOT NULL REFERENCES invoices(id) ON DELETE RESTRICT,
  order_line_id uuid NOT NULL REFERENCES sales_order_lines(id) ON DELETE RESTRICT,
  product_variant_id uuid NOT NULL REFERENCES product_variants(id) ON DELETE RESTRICT,
  inventory_item_id uuid NOT NULL REFERENCES inventory_items(id) ON DELETE RESTRICT,
  product_code varchar(40) NOT NULL,
  product_name varchar(160) NOT NULL,
  hsn_code varchar(24),
  quantity numeric(24,6) NOT NULL CHECK (quantity > 0),
  quantity_base numeric(24,6) NOT NULL CHECK (quantity_base > 0),
  unit_price_paise bigint NOT NULL CHECK (unit_price_paise >= 0),
  taxable_paise bigint NOT NULL CHECK (taxable_paise >= 0),
  gst_rate_bps integer NOT NULL CHECK (gst_rate_bps BETWEEN 0 AND 10000),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS dispatches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  dispatch_number varchar(40) NOT NULL UNIQUE,
  invoice_id uuid NOT NULL UNIQUE REFERENCES invoices(id) ON DELETE RESTRICT,
  dispatched_by uuid REFERENCES users(id) ON DELETE SET NULL,
  dispatched_at timestamptz NOT NULL DEFAULT now(),
  notes text NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS dispatch_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  dispatch_id uuid NOT NULL REFERENCES dispatches(id) ON DELETE RESTRICT,
  invoice_line_id uuid NOT NULL REFERENCES invoice_lines(id) ON DELETE RESTRICT,
  inventory_item_id uuid NOT NULL REFERENCES inventory_items(id) ON DELETE RESTRICT,
  quantity_base numeric(24,6) NOT NULL CHECK (quantity_base > 0),
  base_unit_id uuid NOT NULL REFERENCES units(id) ON DELETE RESTRICT,
  UNIQUE(dispatch_id,invoice_line_id)
);
CREATE TABLE IF NOT EXISTS credit_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  credit_note_number varchar(60) NOT NULL UNIQUE,
  invoice_id uuid NOT NULL UNIQUE REFERENCES invoices(id) ON DELETE RESTRICT,
  reason text NOT NULL,
  taxable_paise bigint NOT NULL CHECK (taxable_paise >= 0),
  cgst_paise bigint NOT NULL CHECK (cgst_paise >= 0),
  sgst_paise bigint NOT NULL CHECK (sgst_paise >= 0),
  igst_paise bigint NOT NULL CHECK (igst_paise >= 0),
  total_paise bigint NOT NULL CHECK (total_paise >= 0),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS invoices_customer_idx ON invoices(customer_id,invoice_date DESC);
CREATE INDEX IF NOT EXISTS invoices_status_idx ON invoices(status,created_at DESC);

-- Preserve the append-only invariant for posted financial snapshots too.
CREATE OR REPLACE FUNCTION forgeiq_prevent_posted_invoice_mutation()
RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Posted invoice snapshots cannot be deleted; create a credit note instead.';
  END IF;
  -- Only the lifecycle marker may move from issued -> credited. All monetary,
  -- party, tax, numbering and line snapshot data must remain unchanged.
  IF (to_jsonb(OLD) - 'status') IS DISTINCT FROM (to_jsonb(NEW) - 'status')
     OR OLD.status <> 'issued' OR NEW.status <> 'credited' THEN
    RAISE EXCEPTION 'Posted invoice snapshots are immutable; create a credit note instead.';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS invoices_immutable ON invoices;
CREATE TRIGGER invoices_immutable
BEFORE UPDATE OR DELETE ON invoices
FOR EACH ROW EXECUTE FUNCTION forgeiq_prevent_posted_invoice_mutation();

CREATE OR REPLACE FUNCTION forgeiq_prevent_invoice_line_mutation()
RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Invoice lines are immutable snapshots.';
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS invoice_lines_immutable ON invoice_lines;
CREATE TRIGGER invoice_lines_immutable
BEFORE UPDATE OR DELETE ON invoice_lines
FOR EACH ROW EXECUTE FUNCTION forgeiq_prevent_invoice_line_mutation();

CREATE OR REPLACE FUNCTION forgeiq_prevent_active_bom_component_mutation()
RETURNS trigger AS $$
DECLARE v_status varchar(16);
BEGIN
  IF TG_OP IN ('UPDATE','DELETE') THEN
    SELECT status INTO v_status FROM bom_versions WHERE id=OLD.bom_version_id;
    IF v_status IS DISTINCT FROM 'draft' THEN
      RAISE EXCEPTION 'Activated BOM versions are immutable; create a successor version.';
    END IF;
  END IF;
  IF TG_OP IN ('INSERT','UPDATE') THEN
    SELECT status INTO v_status FROM bom_versions WHERE id=NEW.bom_version_id;
    IF v_status IS DISTINCT FROM 'draft' THEN
      RAISE EXCEPTION 'Activated BOM versions are immutable; create a successor version.';
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS bom_components_immutable_after_activation ON bom_components;
CREATE TRIGGER bom_components_immutable_after_activation
BEFORE INSERT OR UPDATE OR DELETE ON bom_components
FOR EACH ROW EXECUTE FUNCTION forgeiq_prevent_active_bom_component_mutation();

CREATE OR REPLACE FUNCTION forgeiq_prevent_posted_production_line_mutation()
RETURNS trigger AS $$
DECLARE v_status varchar(16);
BEGIN
  IF TG_OP IN ('UPDATE','DELETE') THEN
    SELECT status INTO v_status FROM production_runs WHERE id=OLD.production_run_id;
    IF v_status IS DISTINCT FROM 'draft' THEN RAISE EXCEPTION 'Posted production lines are immutable.'; END IF;
  END IF;
  IF TG_OP IN ('INSERT','UPDATE') THEN
    SELECT status INTO v_status FROM production_runs WHERE id=NEW.production_run_id;
    IF v_status IS DISTINCT FROM 'draft' THEN RAISE EXCEPTION 'Posted production lines are immutable.'; END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS production_run_lines_immutable_after_post ON production_run_lines;
CREATE TRIGGER production_run_lines_immutable_after_post
BEFORE UPDATE OR DELETE ON production_run_lines
FOR EACH ROW EXECUTE FUNCTION forgeiq_prevent_posted_production_line_mutation();
