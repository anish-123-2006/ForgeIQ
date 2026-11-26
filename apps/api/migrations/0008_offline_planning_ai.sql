-- Module 16: server-side acceptance evidence for locally queued orders.
-- A sales order may carry an optional requested delivery/required-by date;
-- planning uses it as a due-date horizon while treating undated open orders as due immediately.
ALTER TABLE sales_orders ADD COLUMN IF NOT EXISTS required_by date;
CREATE INDEX IF NOT EXISTS sales_orders_required_by_idx ON sales_orders(required_by) WHERE status IN ('submitted','approved');

-- The same (user, idempotency key) is already unique on sales_orders; this table
-- records the offline-origin metadata without changing the order itself.
CREATE TABLE IF NOT EXISTS offline_sync_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  idempotency_key uuid NOT NULL,
  sales_order_id uuid NOT NULL REFERENCES sales_orders(id) ON DELETE RESTRICT,
  client_created_at timestamptz,
  accepted_at timestamptz NOT NULL DEFAULT now(),
  client_metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  UNIQUE(actor_user_id, idempotency_key),
  UNIQUE(sales_order_id)
);
CREATE INDEX IF NOT EXISTS offline_sync_events_actor_idx ON offline_sync_events(actor_user_id, accepted_at DESC);

-- Module 17: immutable planning recommendations. A plan is advisory and never
-- creates production runs or stock movements.
CREATE SEQUENCE IF NOT EXISTS forgeiq_production_plan_seq START 1;
CREATE TABLE IF NOT EXISTS production_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_number varchar(48) NOT NULL UNIQUE,
  required_by date,
  include_submitted_demand boolean NOT NULL DEFAULT false,
  status varchar(20) NOT NULL DEFAULT 'recommendation' CHECK (status IN ('recommendation')),
  total_product_lines integer NOT NULL DEFAULT 0,
  lines_with_shortage integer NOT NULL DEFAULT 0,
  summary jsonb NOT NULL DEFAULT '{}'::jsonb,
  input_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS production_plan_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  production_plan_id uuid NOT NULL REFERENCES production_plans(id) ON DELETE RESTRICT,
  product_variant_id uuid NOT NULL REFERENCES product_variants(id) ON DELETE RESTRICT,
  inventory_item_id uuid NOT NULL REFERENCES inventory_items(id) ON DELETE RESTRICT,
  bom_version_id uuid REFERENCES bom_versions(id) ON DELETE RESTRICT,
  approved_demand numeric(24,6) NOT NULL DEFAULT 0,
  submitted_demand numeric(24,6) NOT NULL DEFAULT 0,
  included_demand numeric(24,6) NOT NULL DEFAULT 0,
  reserved_for_demand numeric(24,6) NOT NULL DEFAULT 0,
  on_hand_quantity numeric(24,6) NOT NULL DEFAULT 0,
  total_reserved_quantity numeric(24,6) NOT NULL DEFAULT 0,
  available_quantity numeric(24,6) NOT NULL DEFAULT 0,
  uncovered_demand numeric(24,6) NOT NULL DEFAULT 0,
  net_production_quantity numeric(24,6) NOT NULL DEFAULT 0,
  recommended_batches numeric(24,6) NOT NULL DEFAULT 0,
  expected_good_output_per_batch numeric(24,6),
  expected_surplus numeric(24,6) NOT NULL DEFAULT 0,
  line_status varchar(24) NOT NULL DEFAULT 'ready' CHECK (line_status IN ('ready','no_active_bom','no_demand','unit_conversion_error')),
  material_requirements jsonb NOT NULL DEFAULT '[]'::jsonb,
  source_order_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS production_plans_created_idx ON production_plans(created_at DESC);
CREATE INDEX IF NOT EXISTS production_plan_lines_plan_idx ON production_plan_lines(production_plan_id);

CREATE OR REPLACE FUNCTION forgeiq_prevent_planning_snapshot_mutation()
RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Production plan snapshots are immutable; create a new recommendation instead.';
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS production_plans_immutable ON production_plans;
CREATE TRIGGER production_plans_immutable BEFORE UPDATE OR DELETE ON production_plans
FOR EACH ROW EXECUTE FUNCTION forgeiq_prevent_planning_snapshot_mutation();
DROP TRIGGER IF EXISTS production_plan_lines_immutable ON production_plan_lines;
CREATE TRIGGER production_plan_lines_immutable BEFORE UPDATE OR DELETE ON production_plan_lines
FOR EACH ROW EXECUTE FUNCTION forgeiq_prevent_planning_snapshot_mutation();

CREATE OR REPLACE FUNCTION forgeiq_prevent_offline_sync_event_mutation()
RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Offline synchronization acceptance evidence is immutable.';
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS offline_sync_events_immutable ON offline_sync_events;
CREATE TRIGGER offline_sync_events_immutable BEFORE UPDATE OR DELETE ON offline_sync_events
FOR EACH ROW EXECUTE FUNCTION forgeiq_prevent_offline_sync_event_mutation();

-- Module 18: store advisory requests and feedback, but no action/write capability.
CREATE TABLE IF NOT EXISTS ai_assistant_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  question text NOT NULL CHECK (length(trim(question)) BETWEEN 3 AND 2000),
  provider varchar(32) NOT NULL,
  model varchar(120) NOT NULL,
  prompt_version varchar(40) NOT NULL,
  access_scope jsonb NOT NULL DEFAULT '[]'::jsonb,
  source_refs jsonb NOT NULL DEFAULT '[]'::jsonb,
  response_payload jsonb NOT NULL,
  status varchar(24) NOT NULL CHECK (status IN ('completed','fallback','refused','failed')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ai_assistant_requests_actor_idx ON ai_assistant_requests(actor_user_id, created_at DESC);
CREATE TABLE IF NOT EXISTS ai_assistant_feedback (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES ai_assistant_requests(id) ON DELETE RESTRICT,
  actor_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  rating varchar(16) NOT NULL CHECK (rating IN ('helpful','not_helpful')),
  comment text NOT NULL DEFAULT '' CHECK (length(comment) <= 1000),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ai_assistant_feedback_request_idx ON ai_assistant_feedback(request_id, created_at DESC);

CREATE OR REPLACE FUNCTION forgeiq_prevent_ai_evidence_mutation()
RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'AI request and feedback evidence is append-only.';
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS ai_assistant_requests_immutable ON ai_assistant_requests;
CREATE TRIGGER ai_assistant_requests_immutable BEFORE UPDATE OR DELETE ON ai_assistant_requests
FOR EACH ROW EXECUTE FUNCTION forgeiq_prevent_ai_evidence_mutation();
DROP TRIGGER IF EXISTS ai_assistant_feedback_immutable ON ai_assistant_feedback;
CREATE TRIGGER ai_assistant_feedback_immutable BEFORE UPDATE OR DELETE ON ai_assistant_feedback
FOR EACH ROW EXECUTE FUNCTION forgeiq_prevent_ai_evidence_mutation();
