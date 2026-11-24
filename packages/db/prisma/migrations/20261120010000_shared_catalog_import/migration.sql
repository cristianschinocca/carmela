CREATE TABLE "shared_catalog_imports" (
  "workspace_id" TEXT NOT NULL,
  "source_hash" CHAR(64) NOT NULL,
  "category_count" INTEGER NOT NULL,
  "product_count" INTEGER NOT NULL,
  "imported_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "shared_catalog_imports_pkey" PRIMARY KEY ("workspace_id"),
  CONSTRAINT "shared_catalog_imports_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "shared_catalog_imports_counts_check" CHECK ("category_count" >= 0 AND "product_count" >= 0)
);
ALTER TABLE "shared_catalog_imports" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "shared_catalog_imports" FORCE ROW LEVEL SECURITY;
CREATE POLICY "workspace_isolation" ON "shared_catalog_imports"
  USING ("workspace_id" = NULLIF(current_setting('mistro.workspace_id', true), ''))
  WITH CHECK ("workspace_id" = NULLIF(current_setting('mistro.workspace_id', true), ''));
