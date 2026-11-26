-- Modules 10-15: stable stock-ledger order, payment allocation, reproducible production costing,
-- production exception history, reconciliation snapshots and reporting indexes.

-- Stable insertion order is needed when two transactions have the same created_at timestamp.
ALTER TABLE stock_movements ADD COLUMN IF NOT EXISTS ledger_sequence bigserial;
CREATE UNIQUE INDEX IF NOT EXISTS stock_movements_ledger_sequence_uidx ON stock_movements(ledger_sequence);
CREATE INDEX IF NOT EXISTS stock_movements_item_ledger_idx ON stock_movements(inventory_item_id,ledger_sequence);

-- Module 11: payment receipts and many-to-many invoice allocations.
CREATE TABLE IF NOT EXISTS payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_number varchar(48) NOT NULL UNIQUE,
  customer_id uuid NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  payment_date date NOT NULL DEFAULT CURRENT_DATE,
  amount_paise bigint NOT NULL CHECK (amount_paise > 0),
  payment_method varchar(24) NOT NULL CHECK (payment_method IN ('cash','bank_transfer','upi','cheque','card','other')),
  reference_number varchar(120),
  notes text NOT NULL DEFAULT '',
  received_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE SEQUENCE IF NOT EXISTS forgeiq_payment_number_seq START 1;
CREATE TABLE IF NOT EXISTS payment_allocations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id uuid NOT NULL REFERENCES payments(id) ON DELETE RESTRICT,
  invoice_id uuid NOT NULL REFERENCES invoices(id) ON DELETE RESTRICT,
  amount_paise bigint NOT NULL CHECK (amount_paise > 0),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS payments_customer_idx ON payments(customer_id,payment_date DESC);
CREATE INDEX IF NOT EXISTS payment_allocations_invoice_idx ON payment_allocations(invoice_id,created_at);
CREATE INDEX IF NOT EXISTS payment_allocations_payment_idx ON payment_allocations(payment_id);
CREATE TABLE IF NOT EXISTS payment_reversals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id uuid NOT NULL UNIQUE REFERENCES payments(id) ON DELETE RESTRICT,
  reason text NOT NULL CHECK (length(trim(reason)) >= 3),
  reversed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  reversed_at timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION forgeiq_prevent_payment_record_mutation()
RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Payment receipts and allocations are immutable; record a reversal instead.';
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS payments_immutable ON payments;
CREATE TRIGGER payments_immutable BEFORE UPDATE OR DELETE ON payments
FOR EACH ROW EXECUTE FUNCTION forgeiq_prevent_payment_record_mutation();
DROP TRIGGER IF EXISTS payment_allocations_immutable ON payment_allocations;
CREATE TRIGGER payment_allocations_immutable BEFORE UPDATE OR DELETE ON payment_allocations
FOR EACH ROW EXECUTE FUNCTION forgeiq_prevent_payment_record_mutation();

-- Module 12: cost snapshots and line-level evidence. Amounts are integer paise;
-- cost per output unit may be fractional paise, so it is NUMERIC.
CREATE TABLE IF NOT EXISTS production_costs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  production_run_id uuid NOT NULL UNIQUE REFERENCES production_runs(id) ON DELETE RESTRICT,
  valuation_method varchar(32) NOT NULL,
  output_quantity numeric(24,6) NOT NULL CHECK (output_quantity > 0),
  material_cost_paise bigint NOT NULL DEFAULT 0 CHECK (material_cost_paise >= 0),
  packaging_cost_paise bigint NOT NULL DEFAULT 0 CHECK (packaging_cost_paise >= 0),
  overhead_cost_paise bigint NOT NULL DEFAULT 0 CHECK (overhead_cost_paise >= 0),
  total_cost_paise bigint NOT NULL CHECK (total_cost_paise >= 0),
  cost_per_output_paise numeric(24,6) NOT NULL CHECK (cost_per_output_paise >= 0),
  selling_price_paise bigint,
  calculation_snapshot jsonb NOT NULL,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS production_cost_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  production_cost_id uuid NOT NULL REFERENCES production_costs(id) ON DELETE RESTRICT,
  line_kind varchar(20) NOT NULL CHECK (line_kind IN ('material','packaging','overhead')),
  inventory_item_id uuid REFERENCES inventory_items(id) ON DELETE RESTRICT,
  description varchar(180) NOT NULL,
  quantity_base numeric(24,6),
  base_unit_id uuid REFERENCES units(id) ON DELETE RESTRICT,
  unit_rate_paise numeric(24,6),
  amount_paise bigint NOT NULL CHECK (amount_paise >= 0),
  valuation_method varchar(32),
  evidence jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS production_cost_lines_cost_idx ON production_cost_lines(production_cost_id);
CREATE OR REPLACE FUNCTION forgeiq_prevent_cost_snapshot_mutation()
RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Posted production cost snapshots are immutable; create a new run/reversal workflow.';
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS production_costs_immutable ON production_costs;
CREATE TRIGGER production_costs_immutable BEFORE UPDATE OR DELETE ON production_costs
FOR EACH ROW EXECUTE FUNCTION forgeiq_prevent_cost_snapshot_mutation();
DROP TRIGGER IF EXISTS production_cost_lines_immutable ON production_cost_lines;
CREATE TRIGGER production_cost_lines_immutable BEFORE UPDATE OR DELETE ON production_cost_lines
FOR EACH ROW EXECUTE FUNCTION forgeiq_prevent_cost_snapshot_mutation();

-- Module 13: explicit under-review state and append-only investigation history.
ALTER TABLE production_exceptions DROP CONSTRAINT IF EXISTS production_exceptions_status_check;
ALTER TABLE production_exceptions ADD CONSTRAINT production_exceptions_status_check
  CHECK (status IN ('open','under_review','explained','acknowledged','closed'));
ALTER TABLE production_exceptions ADD COLUMN IF NOT EXISTS reason_code varchar(40);
ALTER TABLE production_exceptions ADD COLUMN IF NOT EXISTS follow_up_action text;
CREATE TABLE IF NOT EXISTS production_exception_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  exception_id uuid NOT NULL REFERENCES production_exceptions(id) ON DELETE RESTRICT,
  from_status varchar(20),
  to_status varchar(20) NOT NULL,
  reason_code varchar(40),
  comment text NOT NULL DEFAULT '',
  actor_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS production_exception_events_idx ON production_exception_events(exception_id,created_at);

-- Module 14: persisted reconciliation snapshots. Source documents are not modified.
CREATE SEQUENCE IF NOT EXISTS forgeiq_reconciliation_number_seq START 1;
CREATE TABLE IF NOT EXISTS reconciliation_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_number varchar(48) NOT NULL UNIQUE,
  period_from date,
  period_to date,
  status varchar(16) NOT NULL DEFAULT 'completed' CHECK (status IN ('completed','completed_with_variances')),
  total_lines integer NOT NULL DEFAULT 0,
  matched_lines integer NOT NULL DEFAULT 0,
  variance_lines integer NOT NULL DEFAULT 0,
  summary jsonb NOT NULL DEFAULT '{}',
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (period_to IS NULL OR period_from IS NULL OR period_to >= period_from)
);
CREATE TABLE IF NOT EXISTS reconciliation_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reconciliation_run_id uuid NOT NULL REFERENCES reconciliation_runs(id) ON DELETE RESTRICT,
  check_type varchar(40) NOT NULL,
  subject_type varchar(40) NOT NULL,
  subject_id varchar(120),
  subject_label varchar(180) NOT NULL,
  expected_value numeric(24,6) NOT NULL,
  actual_value numeric(24,6) NOT NULL,
  difference_value numeric(24,6) NOT NULL,
  value_unit varchar(24) NOT NULL,
  status varchar(16) NOT NULL CHECK (status IN ('matched','variance','information')),
  evidence jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS reconciliation_runs_created_idx ON reconciliation_runs(created_at DESC);
CREATE INDEX IF NOT EXISTS reconciliation_lines_run_idx ON reconciliation_lines(reconciliation_run_id,status,check_type);

-- Helpful indexes for period-based reporting.
CREATE INDEX IF NOT EXISTS purchases_date_status_idx ON purchases(purchase_date,status);
CREATE INDEX IF NOT EXISTS production_runs_posted_idx ON production_runs(posted_at) WHERE status='posted';
CREATE INDEX IF NOT EXISTS invoices_date_customer_idx ON invoices(invoice_date,customer_id);
CREATE INDEX IF NOT EXISTS stock_movements_created_idx ON stock_movements(created_at,inventory_item_id);


-- Preserve reversal and investigation evidence as append-only records.
CREATE OR REPLACE FUNCTION forgeiq_prevent_payment_reversal_mutation()
RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Payment reversal evidence is immutable.';
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS payment_reversals_immutable ON payment_reversals;
CREATE TRIGGER payment_reversals_immutable BEFORE UPDATE OR DELETE ON payment_reversals
FOR EACH ROW EXECUTE FUNCTION forgeiq_prevent_payment_reversal_mutation();

CREATE OR REPLACE FUNCTION forgeiq_prevent_reconciliation_mutation()
RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Reconciliation snapshots are immutable; create a new reconciliation run instead.';
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS reconciliation_runs_immutable ON reconciliation_runs;
CREATE TRIGGER reconciliation_runs_immutable BEFORE UPDATE OR DELETE ON reconciliation_runs
FOR EACH ROW EXECUTE FUNCTION forgeiq_prevent_reconciliation_mutation();
DROP TRIGGER IF EXISTS reconciliation_lines_immutable ON reconciliation_lines;
CREATE TRIGGER reconciliation_lines_immutable BEFORE UPDATE OR DELETE ON reconciliation_lines
FOR EACH ROW EXECUTE FUNCTION forgeiq_prevent_reconciliation_mutation();

CREATE OR REPLACE FUNCTION forgeiq_prevent_exception_event_mutation()
RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Production exception history is append-only.';
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS production_exception_events_immutable ON production_exception_events;
CREATE TRIGGER production_exception_events_immutable BEFORE UPDATE OR DELETE ON production_exception_events
FOR EACH ROW EXECUTE FUNCTION forgeiq_prevent_exception_event_mutation();

-- Security and business audit events are append-only across all modules.

CREATE OR REPLACE FUNCTION forgeiq_prevent_audit_event_mutation()
RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Audit events are append-only evidence and cannot be changed or deleted.';
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS audit_events_immutable ON audit_events;
CREATE TRIGGER audit_events_immutable BEFORE UPDATE OR DELETE ON audit_events
FOR EACH ROW EXECUTE FUNCTION forgeiq_prevent_audit_event_mutation();
