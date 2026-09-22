ALTER TABLE members ADD COLUMN IF NOT EXISTS research jsonb;
ALTER TABLE members ADD COLUMN IF NOT EXISTS strategy jsonb;
ALTER TABLE members ADD COLUMN IF NOT EXISTS outreach jsonb;
CREATE TABLE IF NOT EXISTS agent_runs(
 id text PRIMARY KEY,
 run_key text NOT NULL UNIQUE,
 campaign_id text NOT NULL REFERENCES campaigns(id),
 batch_id text REFERENCES batches(id),
 member_id text REFERENCES members(id),
 job_id text REFERENCES jobs(id),
 role text NOT NULL,
 iteration integer NOT NULL DEFAULT 0,
 prompt_version text NOT NULL,
 input_hash text NOT NULL,
 input jsonb NOT NULL,
 output jsonb,
 usage jsonb,
 model text,
 profile text,
 session_id text,
 owner text NOT NULL,
 fence bigint NOT NULL,
 status text NOT NULL,
 simulated boolean NOT NULL DEFAULT false,
 budget_reservation_id text,
 error text,
 started_at timestamptz NOT NULL,
 completed_at timestamptz
);
CREATE INDEX IF NOT EXISTS agent_runs_trace ON agent_runs(campaign_id,batch_id,started_at);
INSERT INTO schema_migrations(version) VALUES(2) ON CONFLICT DO NOTHING;
