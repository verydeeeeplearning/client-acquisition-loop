CREATE TABLE IF NOT EXISTS research_runs(
 id text PRIMARY KEY, campaign_id text NOT NULL REFERENCES campaigns(id), period text NOT NULL,
 config jsonb NOT NULL, release_snapshot jsonb NOT NULL, taxonomy jsonb NOT NULL,
 status text NOT NULL DEFAULT 'running', owner text, fence bigint NOT NULL DEFAULT 1,
 lease_until timestamptz, started_at timestamptz NOT NULL, completed_at timestamptz,
 summary jsonb, error text, UNIQUE(campaign_id,period)
);
CREATE TABLE IF NOT EXISTS research_sources(
 run_id text NOT NULL REFERENCES research_runs(id), source_id text NOT NULL,
 status text NOT NULL, snapshot jsonb NOT NULL, collected_at timestamptz NOT NULL,
 PRIMARY KEY(run_id,source_id)
);
CREATE TABLE IF NOT EXISTS research_observations(
 run_id text NOT NULL REFERENCES research_runs(id), account_id text NOT NULL,
 snapshot jsonb NOT NULL, collected_at timestamptz NOT NULL,
 PRIMARY KEY(run_id,account_id)
);
CREATE TABLE IF NOT EXISTS research_assessments(
 run_id text NOT NULL REFERENCES research_runs(id), account_id text NOT NULL,
 status text NOT NULL, assessment jsonb, agent_run_id text REFERENCES agent_runs(id),
 error text, assessed_at timestamptz NOT NULL,
 PRIMARY KEY(run_id,account_id),
 FOREIGN KEY(run_id,account_id) REFERENCES research_observations(run_id,account_id)
);
CREATE TABLE IF NOT EXISTS research_score_versions(
 id text PRIMARY KEY, run_id text NOT NULL REFERENCES research_runs(id), policy_hash text NOT NULL,
 policy jsonb NOT NULL, created_at timestamptz NOT NULL, UNIQUE(run_id,policy_hash)
);
CREATE TABLE IF NOT EXISTS research_scores(
 version_id text NOT NULL REFERENCES research_score_versions(id), account_id text NOT NULL,
 industry_id text NOT NULL, fit_score numeric NOT NULL, coverage numeric NOT NULL,
 grade text NOT NULL, candidate boolean NOT NULL, details jsonb NOT NULL,
 PRIMARY KEY(version_id,account_id)
);
CREATE TABLE IF NOT EXISTS research_category_briefs(
 run_id text NOT NULL REFERENCES research_runs(id), industry_id text NOT NULL,
 status text NOT NULL, content jsonb, agent_run_id text REFERENCES agent_runs(id), error text,
 PRIMARY KEY(run_id,industry_id)
);
CREATE TABLE IF NOT EXISTS research_active(
 campaign_id text PRIMARY KEY REFERENCES campaigns(id), run_id text NOT NULL REFERENCES research_runs(id),
 score_version_id text NOT NULL REFERENCES research_score_versions(id), updated_at timestamptz NOT NULL
);
ALTER TABLE agent_runs ADD COLUMN IF NOT EXISTS research_run_id text REFERENCES research_runs(id);
ALTER TABLE agent_runs ADD COLUMN IF NOT EXISTS subject_account_id text;
CREATE INDEX IF NOT EXISTS research_ranking ON research_scores(version_id,industry_id,fit_score DESC);
INSERT INTO schema_migrations(version) VALUES(3) ON CONFLICT DO NOTHING;
