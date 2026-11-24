CREATE TABLE shared_floor_revisions (
  workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  version INTEGER NOT NULL DEFAULT 0 CHECK (version >= 0)
);
CREATE TABLE shared_floor_imports (
  workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  source_hash CHAR(64) NOT NULL,
  imported_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
DO $$
DECLARE table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['shared_floor_revisions', 'shared_floor_imports'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', table_name);
    EXECUTE format('CREATE POLICY workspace_isolation ON %I USING (workspace_id = NULLIF(current_setting(''mistro.workspace_id'', true), '''')) WITH CHECK (workspace_id = NULLIF(current_setting(''mistro.workspace_id'', true), ''''))', table_name);
  END LOOP;
END $$;
