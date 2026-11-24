CREATE TABLE shared_inventory_imports (
  workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  source_hash CHAR(64) NOT NULL,
  imported_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE shared_inventory_imports ENABLE ROW LEVEL SECURITY;
ALTER TABLE shared_inventory_imports FORCE ROW LEVEL SECURITY;
CREATE POLICY workspace_isolation ON shared_inventory_imports
  USING (workspace_id = NULLIF(current_setting('mistro.workspace_id', true), ''))
  WITH CHECK (workspace_id = NULLIF(current_setting('mistro.workspace_id', true), ''));
