-- Initial user check (system design v0.7, 10): the first sends of a campaign wait until
-- the user approves or rejects them. One row per message that entered the check.
CREATE TABLE IF NOT EXISTS calibration_checks(
 message_id text PRIMARY KEY REFERENCES outbound_messages(id),
 campaign_id text NOT NULL REFERENCES campaigns(id),
 decision text NOT NULL DEFAULT 'waiting' CHECK(decision IN ('waiting','approved','rejected')),
 actor text, note text, created_at timestamptz NOT NULL, decided_at timestamptz
);
CREATE INDEX IF NOT EXISTS calibration_checks_campaign ON calibration_checks(campaign_id,decision);
INSERT INTO schema_migrations(version) VALUES(5) ON CONFLICT DO NOTHING;
