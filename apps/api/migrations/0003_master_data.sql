-- Module 02: reusable factory master records. Items are independently stockable;
-- finished product variants reference a finished-goods inventory item.
CREATE TABLE IF NOT EXISTS inventory_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code varchar(40) NOT NULL UNIQUE,
  name varchar(160) NOT NULL,
  item_type varchar(24) NOT NULL CHECK (item_type IN ('raw_material','packaging','finished_good')),
  base_unit_id uuid NOT NULL REFERENCES units(id) ON DELETE RESTRICT,
  standard_cost_paise bigint CHECK (standard_cost_paise IS NULL OR standard_cost_paise >= 0),
  track_stock boolean NOT NULL DEFAULT true,
  description text NOT NULL DEFAULT '',
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS inventory_items_type_idx ON inventory_items(item_type, is_active);

CREATE TABLE IF NOT EXISTS product_families (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code varchar(40) NOT NULL UNIQUE,
  name varchar(160) NOT NULL,
  category varchar(80) NOT NULL DEFAULT 'Food',
  description text NOT NULL DEFAULT '',
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS product_variants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  family_id uuid NOT NULL REFERENCES product_families(id) ON DELETE RESTRICT,
  inventory_item_id uuid NOT NULL UNIQUE REFERENCES inventory_items(id) ON DELETE RESTRICT,
  code varchar(40) NOT NULL UNIQUE,
  name varchar(160) NOT NULL,
  pack_weight_g integer NOT NULL CHECK (pack_weight_g > 0),
  selling_price_paise bigint NOT NULL CHECK (selling_price_paise >= 0),
  hsn_code varchar(24),
  gst_rate_bps integer NOT NULL DEFAULT 500 CHECK (gst_rate_bps BETWEEN 0 AND 10000),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS product_variants_family_idx ON product_variants(family_id, is_active);

CREATE TABLE IF NOT EXISTS customers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code varchar(40) NOT NULL UNIQUE,
  name varchar(160) NOT NULL,
  customer_type varchar(24) NOT NULL CHECK (customer_type IN ('retailer','distributor','wholesaler','other')),
  gstin varchar(20),
  state varchar(100) NOT NULL,
  state_code varchar(4),
  email varchar(320),
  phone varchar(32),
  billing_address text NOT NULL DEFAULT '',
  credit_limit_paise bigint NOT NULL DEFAULT 0 CHECK (credit_limit_paise >= 0),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS customers_type_idx ON customers(customer_type, is_active);

CREATE TABLE IF NOT EXISTS suppliers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code varchar(40) NOT NULL UNIQUE,
  name varchar(160) NOT NULL,
  gstin varchar(20),
  state varchar(100) NOT NULL DEFAULT '',
  state_code varchar(4),
  email varchar(320),
  phone varchar(32),
  address text NOT NULL DEFAULT '',
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS suppliers_active_idx ON suppliers(is_active, name);

CREATE TABLE IF NOT EXISTS price_lists (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code varchar(40) NOT NULL UNIQUE,
  name varchar(120) NOT NULL,
  currency char(3) NOT NULL DEFAULT 'INR',
  valid_from date,
  valid_to date,
  is_default boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (valid_to IS NULL OR valid_from IS NULL OR valid_to >= valid_from)
);
CREATE UNIQUE INDEX IF NOT EXISTS price_lists_single_default_idx ON price_lists(is_default) WHERE is_default = true AND is_active = true;

CREATE TABLE IF NOT EXISTS price_list_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  price_list_id uuid NOT NULL REFERENCES price_lists(id) ON DELETE RESTRICT,
  product_variant_id uuid NOT NULL REFERENCES product_variants(id) ON DELETE RESTRICT,
  unit_price_paise bigint NOT NULL CHECK (unit_price_paise >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (price_list_id, product_variant_id)
);
CREATE INDEX IF NOT EXISTS price_list_items_variant_idx ON price_list_items(product_variant_id);


-- Customer-specific pricing can be effective-dated without changing the price list itself.
CREATE TABLE IF NOT EXISTS customer_price_lists (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  price_list_id uuid NOT NULL REFERENCES price_lists(id) ON DELETE RESTRICT,
  valid_from date NOT NULL DEFAULT CURRENT_DATE,
  valid_to date,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (valid_to IS NULL OR valid_to >= valid_from)
);
CREATE INDEX IF NOT EXISTS customer_price_lists_customer_idx ON customer_price_lists(customer_id, valid_from DESC);
