-- Module 05: supplier-linked purchases and the durable stock movement ledger.
CREATE SEQUENCE IF NOT EXISTS forgeiq_purchase_number_seq START 1;
CREATE SEQUENCE IF NOT EXISTS forgeiq_receipt_number_seq START 1;
CREATE TABLE IF NOT EXISTS purchases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  purchase_number varchar(40) NOT NULL UNIQUE,
  supplier_id uuid NOT NULL REFERENCES suppliers(id) ON DELETE RESTRICT,
  supplier_invoice_number varchar(80),
  purchase_date date NOT NULL DEFAULT CURRENT_DATE,
  notes text NOT NULL DEFAULT '',
  status varchar(20) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','received','posted','cancelled')),
  subtotal_paise bigint NOT NULL DEFAULT 0 CHECK (subtotal_paise >= 0),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  posted_at timestamptz
);
CREATE INDEX IF NOT EXISTS purchases_supplier_idx ON purchases(supplier_id, purchase_date DESC);
CREATE INDEX IF NOT EXISTS purchases_status_idx ON purchases(status, created_at DESC);

CREATE TABLE IF NOT EXISTS purchase_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  purchase_id uuid NOT NULL REFERENCES purchases(id) ON DELETE RESTRICT,
  line_number integer NOT NULL CHECK (line_number > 0),
  inventory_item_id uuid NOT NULL REFERENCES inventory_items(id) ON DELETE RESTRICT,
  ordered_quantity numeric(24,6) NOT NULL CHECK (ordered_quantity > 0),
  purchase_unit_id uuid NOT NULL REFERENCES units(id) ON DELETE RESTRICT,
  unit_rate_paise bigint NOT NULL CHECK (unit_rate_paise >= 0),
  line_total_paise bigint NOT NULL CHECK (line_total_paise >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (purchase_id, line_number)
);
CREATE INDEX IF NOT EXISTS purchase_lines_item_idx ON purchase_lines(inventory_item_id);

CREATE TABLE IF NOT EXISTS goods_receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  receipt_number varchar(40) NOT NULL UNIQUE,
  purchase_id uuid NOT NULL UNIQUE REFERENCES purchases(id) ON DELETE RESTRICT,
  status varchar(20) NOT NULL DEFAULT 'received' CHECK (status IN ('received','posted')),
  received_by uuid REFERENCES users(id) ON DELETE SET NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  posted_at timestamptz,
  notes text NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS goods_receipt_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  goods_receipt_id uuid NOT NULL REFERENCES goods_receipts(id) ON DELETE RESTRICT,
  purchase_line_id uuid NOT NULL REFERENCES purchase_lines(id) ON DELETE RESTRICT,
  inventory_item_id uuid NOT NULL REFERENCES inventory_items(id) ON DELETE RESTRICT,
  received_quantity numeric(24,6) NOT NULL CHECK (received_quantity > 0),
  received_unit_id uuid NOT NULL REFERENCES units(id) ON DELETE RESTRICT,
  base_quantity numeric(24,6) NOT NULL CHECK (base_quantity > 0),
  unit_rate_paise bigint NOT NULL CHECK (unit_rate_paise >= 0),
  UNIQUE (goods_receipt_id, purchase_line_id)
);

CREATE TABLE IF NOT EXISTS stock_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  inventory_item_id uuid NOT NULL REFERENCES inventory_items(id) ON DELETE RESTRICT,
  movement_type varchar(32) NOT NULL CHECK (movement_type IN ('opening','purchase_receipt','production_issue','production_output','dispatch','customer_return','adjustment','reversal')),
  quantity_base numeric(24,6) NOT NULL CHECK (quantity_base <> 0),
  base_unit_id uuid NOT NULL REFERENCES units(id) ON DELETE RESTRICT,
  source_type varchar(40) NOT NULL,
  source_id varchar(120) NOT NULL,
  source_line_id varchar(120) NOT NULL,
  actor_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (source_type, source_id, source_line_id, movement_type)
);
CREATE INDEX IF NOT EXISTS stock_movements_item_created_idx ON stock_movements(inventory_item_id, created_at);
CREATE INDEX IF NOT EXISTS stock_movements_source_idx ON stock_movements(source_type, source_id);

-- Posted stock movements are immutable evidence. Corrections must use a new
-- reversal/adjustment movement referencing the original source.
CREATE OR REPLACE FUNCTION forgeiq_prevent_stock_movement_mutation()
RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'stock_movements is append-only; post a reversal or adjustment instead.';
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS stock_movements_immutable ON stock_movements;
CREATE TRIGGER stock_movements_immutable
BEFORE UPDATE OR DELETE ON stock_movements
FOR EACH ROW EXECUTE FUNCTION forgeiq_prevent_stock_movement_mutation();
