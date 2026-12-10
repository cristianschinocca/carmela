CREATE TABLE shared_print_settings (
  workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE RESTRICT,
  enabled BOOLEAN NOT NULL DEFAULT FALSE
);
CREATE TABLE shared_print_jobs (
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE RESTRICT,
  id UUID NOT NULL,
  table_id UUID NOT NULL,
  payload JSONB NOT NULL,
  state VARCHAR(16) NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'claimed', 'sent', 'uncertain')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (workspace_id, id)
);
CREATE INDEX shared_print_jobs_pending_idx ON shared_print_jobs (workspace_id, created_at, id) WHERE state = 'pending';
DO $$ DECLARE table_name TEXT; BEGIN
  FOREACH table_name IN ARRAY ARRAY['shared_print_settings', 'shared_print_jobs'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', table_name);
    EXECUTE format('CREATE POLICY workspace_isolation ON %I USING (workspace_id = NULLIF(current_setting(''mistro.workspace_id'', true), '''')) WITH CHECK (workspace_id = NULLIF(current_setting(''mistro.workspace_id'', true), ''''))', table_name);
  END LOOP;
END $$;
