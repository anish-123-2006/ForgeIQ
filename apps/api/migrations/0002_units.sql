-- Module 03 foundation: measurable units and explicit same-dimension conversions.
CREATE TABLE IF NOT EXISTS units (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code varchar(24) NOT NULL UNIQUE,
  label varchar(80) NOT NULL,
  dimension varchar(32) NOT NULL,
  precision smallint NOT NULL DEFAULT 3 CHECK (precision BETWEEN 0 AND 8),
  is_base boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS unit_conversions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  from_unit_id uuid NOT NULL REFERENCES units(id) ON DELETE RESTRICT,
  to_unit_id uuid NOT NULL REFERENCES units(id) ON DELETE RESTRICT,
  factor numeric(24,12) NOT NULL CHECK (factor > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT unit_conversion_not_identity CHECK (from_unit_id <> to_unit_id),
  CONSTRAINT unit_conversion_unique UNIQUE (from_unit_id, to_unit_id)
);
CREATE INDEX IF NOT EXISTS unit_conversions_from_idx ON unit_conversions(from_unit_id);
CREATE INDEX IF NOT EXISTS unit_conversions_to_idx ON unit_conversions(to_unit_id);
