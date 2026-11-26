-- Module 04: active factory configuration plus immutable effective-dated snapshots.
CREATE TABLE IF NOT EXISTS factory_settings (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  factory_name varchar(160) NOT NULL DEFAULT 'ForgeIQ Demo Factory',
  gstin varchar(20),
  address text NOT NULL DEFAULT '',
  city varchar(100) NOT NULL DEFAULT '',
  state varchar(100) NOT NULL DEFAULT 'Tamil Nadu',
  state_code varchar(4) NOT NULL DEFAULT '33',
  financial_year_start_month smallint NOT NULL DEFAULT 4 CHECK (financial_year_start_month BETWEEN 1 AND 12),
  invoice_prefix varchar(24) NOT NULL DEFAULT 'FQ',
  next_invoice_sequence integer NOT NULL DEFAULT 1 CHECK (next_invoice_sequence > 0),
  gst_rate_bps integer NOT NULL DEFAULT 500 CHECK (gst_rate_bps BETWEEN 0 AND 10000),
  cgst_rate_bps integer NOT NULL DEFAULT 250 CHECK (cgst_rate_bps BETWEEN 0 AND 10000),
  sgst_rate_bps integer NOT NULL DEFAULT 250 CHECK (sgst_rate_bps BETWEEN 0 AND 10000),
  igst_rate_bps integer NOT NULL DEFAULT 500 CHECK (igst_rate_bps BETWEEN 0 AND 10000),
  variance_tolerance_pct numeric(8,3) NOT NULL DEFAULT 3 CHECK (variance_tolerance_pct >= 0 AND variance_tolerance_pct <= 100),
  costing_method varchar(32) NOT NULL DEFAULT 'weighted_average' CHECK (costing_method IN ('weighted_average','fifo','last_purchase_price')),
  feature_flags jsonb NOT NULL DEFAULT '{}'::jsonb,
  version_no integer NOT NULL DEFAULT 1 CHECK (version_no > 0),
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS factory_setting_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  version_no integer NOT NULL UNIQUE,
  snapshot jsonb NOT NULL,
  effective_from timestamptz NOT NULL DEFAULT now(),
  changed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  change_reason text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS factory_setting_versions_effective_idx ON factory_setting_versions(effective_from DESC);

CREATE TABLE IF NOT EXISTS stock_reorder_levels (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  inventory_item_id uuid NOT NULL UNIQUE REFERENCES inventory_items(id) ON DELETE RESTRICT,
  threshold_quantity numeric(24,6) NOT NULL DEFAULT 0 CHECK (threshold_quantity >= 0),
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);


CREATE OR REPLACE FUNCTION forgeiq_prevent_factory_setting_version_mutation()
RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'factory_setting_versions is append-only; create a new configuration version instead.';
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS factory_setting_versions_immutable ON factory_setting_versions;
CREATE TRIGGER factory_setting_versions_immutable
BEFORE UPDATE OR DELETE ON factory_setting_versions
FOR EACH ROW EXECUTE FUNCTION forgeiq_prevent_factory_setting_version_mutation();
