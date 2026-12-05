CREATE TABLE shared_suppliers (
  id UUID PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE RESTRICT,
  name VARCHAR(80) NOT NULL,
  contact VARCHAR(80) NOT NULL DEFAULT '',
  phone VARCHAR(40) NOT NULL DEFAULT '',
  email VARCHAR(120) NOT NULL DEFAULT '',
  notes VARCHAR(160) NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 0 CHECK (version >= 0),
  UNIQUE (workspace_id, id),
  UNIQUE (workspace_id, name)
);
CREATE TABLE shared_ingredient_suppliers (
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE RESTRICT,
  ingredient_id UUID NOT NULL,
  supplier_id UUID NOT NULL,
  PRIMARY KEY (workspace_id, ingredient_id, supplier_id),
  FOREIGN KEY (workspace_id, ingredient_id) REFERENCES shared_inventory_ingredients(workspace_id, id) ON DELETE CASCADE,
  FOREIGN KEY (workspace_id, supplier_id) REFERENCES shared_suppliers(workspace_id, id) ON DELETE RESTRICT
);
CREATE INDEX shared_ingredient_suppliers_workspace_id_supplier_id_idx ON shared_ingredient_suppliers(workspace_id, supplier_id);
DO $$ DECLARE table_name TEXT; BEGIN
  FOREACH table_name IN ARRAY ARRAY['shared_suppliers', 'shared_ingredient_suppliers'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', table_name);
    EXECUTE format('CREATE POLICY workspace_isolation ON %I USING (workspace_id = NULLIF(current_setting(''mistro.workspace_id'', true), '''')) WITH CHECK (workspace_id = NULLIF(current_setting(''mistro.workspace_id'', true), ''''))', table_name);
  END LOOP;
END $$;
