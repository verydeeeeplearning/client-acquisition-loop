-- The six-page format persists its source profile and approved card identity with each IR.
ALTER TABLE booklet_versions ADD COLUMN IF NOT EXISTS format text NOT NULL DEFAULT 'booklet-v1';
ALTER TABLE booklet_versions ADD COLUMN IF NOT EXISTS profile jsonb;
ALTER TABLE booklet_versions ADD COLUMN IF NOT EXISTS card_id text;
CREATE INDEX IF NOT EXISTS booklet_versions_format ON booklet_versions(format,card_id);
