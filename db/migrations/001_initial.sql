CREATE TABLE IF NOT EXISTS schema_migrations(version integer PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS accounts(
 id text PRIMARY KEY, name text NOT NULL, industry_id text NOT NULL, data jsonb NOT NULL,
 reply_paused boolean NOT NULL DEFAULT false, suppressed boolean NOT NULL DEFAULT false,
 contact_generation bigint NOT NULL DEFAULT 0, updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS campaigns(id text PRIMARY KEY, config jsonb NOT NULL, config_hash text NOT NULL);
CREATE TABLE IF NOT EXISTS releases(id text PRIMARY KEY, kind text NOT NULL, product_id text NOT NULL, data jsonb NOT NULL, content_hash text NOT NULL);
CREATE TABLE IF NOT EXISTS material_pointers(
 product_id text NOT NULL, industry_id text NOT NULL, channel text NOT NULL DEFAULT 'production',
 material_id text NOT NULL REFERENCES releases(id), generation integer NOT NULL DEFAULT 1,
 PRIMARY KEY(product_id,industry_id,channel)
);
CREATE TABLE IF NOT EXISTS controls(key text PRIMARY KEY, value jsonb NOT NULL, generation bigint NOT NULL DEFAULT 1, updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS batches(
 id text PRIMARY KEY, campaign_id text NOT NULL REFERENCES campaigns(id), period_start timestamptz NOT NULL,
 config jsonb NOT NULL, release_snapshot jsonb NOT NULL, status text NOT NULL DEFAULT 'running',
 created_at timestamptz NOT NULL, UNIQUE(campaign_id,period_start)
);
CREATE TABLE IF NOT EXISTS members(
 id text PRIMARY KEY, batch_id text NOT NULL REFERENCES batches(id), account_id text NOT NULL REFERENCES accounts(id),
 snapshot jsonb NOT NULL, status text NOT NULL DEFAULT 'queued', stage text NOT NULL DEFAULT 'enrich',
 reason text, plan jsonb, pack_id text, UNIQUE(batch_id,account_id)
);
CREATE TABLE IF NOT EXISTS jobs(
 id text PRIMARY KEY, unique_key text NOT NULL UNIQUE, batch_id text REFERENCES batches(id), member_id text REFERENCES members(id),
 stage text NOT NULL, input jsonb NOT NULL DEFAULT '{}', status text NOT NULL DEFAULT 'queued',
 contract_version text NOT NULL DEFAULT '1', implementation_version text NOT NULL DEFAULT '1',
 run_after timestamptz NOT NULL, expires_at timestamptz NOT NULL, attempts integer NOT NULL DEFAULT 0,
 owner text, fence bigint NOT NULL DEFAULT 0, lease_until timestamptz, output jsonb, error text,
 created_at timestamptz NOT NULL DEFAULT now(), completed_at timestamptz
);
CREATE INDEX IF NOT EXISTS jobs_due ON jobs(status,run_after);
CREATE TABLE IF NOT EXISTS decisions(
 id text PRIMARY KEY, member_id text REFERENCES members(id), kind text NOT NULL,
 model text NOT NULL, policy_version text NOT NULL, input_hash text NOT NULL, response jsonb NOT NULL,
 shadow boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS packs(
 id text PRIMARY KEY, member_id text NOT NULL UNIQUE REFERENCES members(id), token text NOT NULL UNIQUE,
 scenario_id text NOT NULL, product_release_id text NOT NULL, material_id text NOT NULL,
 manifest jsonb NOT NULL, status text NOT NULL DEFAULT 'private', created_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS artifacts(
 pack_id text NOT NULL REFERENCES packs(id), name text NOT NULL, kind text NOT NULL, mime text NOT NULL,
 object_key text NOT NULL, sha256 text NOT NULL, PRIMARY KEY(pack_id,name)
);
CREATE TABLE IF NOT EXISTS outbound_messages(
 id text PRIMARY KEY, campaign_id text NOT NULL REFERENCES campaigns(id), batch_id text NOT NULL REFERENCES batches(id),
 account_id text NOT NULL REFERENCES accounts(id), pack_id text NOT NULL REFERENCES packs(id),
 touch integer NOT NULL CHECK(touch>0), status text NOT NULL DEFAULT 'pending', payload jsonb NOT NULL, payload_hash text NOT NULL,
 reply_token text NOT NULL UNIQUE, optout_token text NOT NULL UNIQUE, run_after timestamptz NOT NULL, expires_at timestamptz NOT NULL,
 idempotency_key text NOT NULL UNIQUE, provider_id text UNIQUE, provider text NOT NULL,
 accepted_at timestamptz, call_intent_at timestamptz, dispatch_generation bigint, dispatch_owner text,
 last_error text, simulated boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL,
 UNIQUE(campaign_id,account_id,touch)
);
CREATE INDEX IF NOT EXISTS outbound_due ON outbound_messages(status,run_after);
CREATE TABLE IF NOT EXISTS delivery_reservations(
 message_id text NOT NULL REFERENCES outbound_messages(id), operational_date date NOT NULL,
 sender_id text NOT NULL, status text NOT NULL DEFAULT 'reserved',
 PRIMARY KEY(message_id,operational_date)
);
CREATE TABLE IF NOT EXISTS delivery_attempts(
 id text PRIMARY KEY, message_id text NOT NULL REFERENCES outbound_messages(id), status text NOT NULL,
 details jsonb NOT NULL DEFAULT '{}', created_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS inbound_events(
 id text PRIMARY KEY, provider text NOT NULL, provider_event_id text NOT NULL, semantic_key text, type text NOT NULL,
 message_id text REFERENCES outbound_messages(id), account_id text REFERENCES accounts(id), data jsonb NOT NULL,
 occurred_at timestamptz NOT NULL, received_at timestamptz NOT NULL, UNIQUE(provider,provider_event_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS inbound_semantic_identity ON inbound_events(provider,semantic_key) WHERE semantic_key IS NOT NULL;
CREATE TABLE IF NOT EXISTS outcomes(
 id text PRIMARY KEY, event_id text NOT NULL UNIQUE, account_id text NOT NULL REFERENCES accounts(id),
 batch_id text REFERENCES batches(id), status text NOT NULL, note text NOT NULL DEFAULT '', actor text NOT NULL,
 occurred_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS budgets(
 scope text PRIMARY KEY, limit_usd numeric(16,8) NOT NULL CHECK(limit_usd>=0),
 reserved_usd numeric(16,8) NOT NULL DEFAULT 0 CHECK(reserved_usd>=0),
 spent_usd numeric(16,8) NOT NULL DEFAULT 0 CHECK(spent_usd>=0)
);
CREATE TABLE IF NOT EXISTS budget_reservations(
 id text NOT NULL, scope text NOT NULL REFERENCES budgets(scope), amount_usd numeric(16,8) NOT NULL CHECK(amount_usd>=0),
 status text NOT NULL DEFAULT 'reserved', actual_usd numeric(16,8), PRIMARY KEY(id,scope)
);
CREATE TABLE IF NOT EXISTS experiments(
 id text PRIMARY KEY, product_id text NOT NULL, industry_id text NOT NULL,
 control_id text NOT NULL REFERENCES releases(id), candidate_id text NOT NULL REFERENCES releases(id),
 status text NOT NULL DEFAULT 'active', policy jsonb NOT NULL, evidence jsonb, created_at timestamptz NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS one_active_experiment ON experiments(industry_id) WHERE status='active';
CREATE TABLE IF NOT EXISTS experiment_assignments(
 experiment_id text NOT NULL REFERENCES experiments(id), account_id text NOT NULL REFERENCES accounts(id),
 variant text NOT NULL CHECK(variant IN ('control','candidate')), assigned_at timestamptz NOT NULL,
 PRIMARY KEY(experiment_id,account_id)
);
CREATE TABLE IF NOT EXISTS commands(
 id text PRIMARY KEY, request_id text NOT NULL UNIQUE, kind text NOT NULL, input jsonb NOT NULL,
 status text NOT NULL DEFAULT 'pending', result jsonb, created_at timestamptz NOT NULL,
 owner text, fence bigint NOT NULL DEFAULT 0, lease_until timestamptz
);
CREATE TABLE IF NOT EXISTS deployments(
 id text PRIMARY KEY, owner text NOT NULL, generation bigint NOT NULL, phase text NOT NULL,
 record jsonb NOT NULL DEFAULT '{}', lease_until timestamptz NOT NULL, updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS audit_events(
 id text PRIMARY KEY, type text NOT NULL, account_id text, batch_id text, data jsonb NOT NULL, created_at timestamptz NOT NULL
);
INSERT INTO schema_migrations(version) VALUES(1) ON CONFLICT DO NOTHING;
