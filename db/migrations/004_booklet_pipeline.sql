-- Work contract 3 (booklet-v1): Hermes stages, booklet versions, reviews and the
-- improvement inbox. Additive only; contracts 1 and 2 keep their tables unchanged.
ALTER TABLE jobs ADD COLUMN IF NOT EXISTS executor text NOT NULL DEFAULT 'worker';
CREATE INDEX IF NOT EXISTS jobs_executor_due ON jobs(executor,stage,status,run_after);
ALTER TABLE members ADD COLUMN IF NOT EXISTS segment jsonb;
ALTER TABLE members ADD COLUMN IF NOT EXISTS booklet_plan jsonb;
ALTER TABLE members ADD COLUMN IF NOT EXISTS email_draft jsonb;
CREATE TABLE IF NOT EXISTS booklet_versions(
 member_id text NOT NULL REFERENCES members(id), version integer NOT NULL CHECK(version>0),
 ir jsonb NOT NULL, ir_hash text NOT NULL, checks jsonb NOT NULL, render jsonb,
 created_at timestamptz NOT NULL, PRIMARY KEY(member_id,version)
);
CREATE TABLE IF NOT EXISTS booklet_reviews(
 member_id text NOT NULL REFERENCES members(id), iteration integer NOT NULL CHECK(iteration>0),
 booklet_version integer NOT NULL, lenses jsonb NOT NULL, verdict text NOT NULL,
 instructions jsonb NOT NULL DEFAULT '[]', created_at timestamptz NOT NULL,
 PRIMARY KEY(member_id,iteration),
 FOREIGN KEY(member_id,booklet_version) REFERENCES booklet_versions(member_id,version)
);
CREATE TABLE IF NOT EXISTS improvement_proposals(
 id text PRIMARY KEY, campaign_id text NOT NULL REFERENCES campaigns(id), source text NOT NULL,
 card_id text, segment jsonb, proposal jsonb NOT NULL, evidence jsonb NOT NULL DEFAULT '[]',
 status text NOT NULL DEFAULT 'open', created_at timestamptz NOT NULL
);
INSERT INTO schema_migrations(version) VALUES(4) ON CONFLICT DO NOTHING;
