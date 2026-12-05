CREATE TABLE shared_business_settings (
  workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE RESTRICT,
  name VARCHAR(120) NOT NULL,
  address VARCHAR(240) NOT NULL DEFAULT '',
  hours VARCHAR(500) NOT NULL DEFAULT '',
  instagram VARCHAR(30) NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1)
);
ALTER TABLE shared_business_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE shared_business_settings FORCE ROW LEVEL SECURITY;
CREATE POLICY workspace_isolation ON shared_business_settings
  USING (workspace_id = NULLIF(current_setting('mistro.workspace_id', true), ''))
  WITH CHECK (workspace_id = NULLIF(current_setting('mistro.workspace_id', true), ''));
