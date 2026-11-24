-- Nuevas tablas aisladas; los catálogos de las bases existentes no se modifican.
CREATE TABLE "shared_catalog_categories" (
  "id" UUID NOT NULL,
  "workspace_id" TEXT NOT NULL,
  "name" VARCHAR(120) NOT NULL,
  "position" INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT "shared_catalog_categories_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "shared_catalog_categories_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "shared_catalog_categories_name_check" CHECK (length(trim("name")) > 0)
);
CREATE UNIQUE INDEX "shared_catalog_categories_workspace_id_id_key" ON "shared_catalog_categories"("workspace_id", "id");
CREATE UNIQUE INDEX "shared_catalog_categories_workspace_id_name_key" ON "shared_catalog_categories"("workspace_id", "name");
CREATE INDEX "shared_catalog_categories_workspace_id_position_idx" ON "shared_catalog_categories"("workspace_id", "position");

CREATE TABLE "shared_catalog_products" (
  "id" UUID NOT NULL,
  "workspace_id" TEXT NOT NULL,
  "legacy_id" BIGINT NOT NULL,
  "category_id" UUID NOT NULL,
  "name" VARCHAR(120) NOT NULL,
  "description" VARCHAR(2000) NOT NULL DEFAULT '',
  "price" INTEGER NOT NULL,
  "image" VARCHAR(2048) NOT NULL DEFAULT '',
  "available" BOOLEAN NOT NULL DEFAULT true,
  "online_visible" BOOLEAN NOT NULL DEFAULT true,
  "position" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "shared_catalog_products_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "shared_catalog_products_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "shared_catalog_products_workspace_id_category_id_fkey" FOREIGN KEY ("workspace_id", "category_id") REFERENCES "shared_catalog_categories"("workspace_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "shared_catalog_products_name_check" CHECK (length(trim("name")) > 0),
  CONSTRAINT "shared_catalog_products_price_check" CHECK ("price" >= 0),
  CONSTRAINT "shared_catalog_products_legacy_id_check" CHECK ("legacy_id" > 0)
);
CREATE UNIQUE INDEX "shared_catalog_products_workspace_id_id_key" ON "shared_catalog_products"("workspace_id", "id");
CREATE UNIQUE INDEX "shared_catalog_products_workspace_id_legacy_id_key" ON "shared_catalog_products"("workspace_id", "legacy_id");
CREATE INDEX "shared_catalog_products_workspace_id_category_id_position_idx" ON "shared_catalog_products"("workspace_id", "category_id", "position");

ALTER TABLE "shared_catalog_categories" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "shared_catalog_categories" FORCE ROW LEVEL SECURITY;
CREATE POLICY "workspace_isolation" ON "shared_catalog_categories"
  USING ("workspace_id" = NULLIF(current_setting('mistro.workspace_id', true), ''))
  WITH CHECK ("workspace_id" = NULLIF(current_setting('mistro.workspace_id', true), ''));

ALTER TABLE "shared_catalog_products" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "shared_catalog_products" FORCE ROW LEVEL SECURITY;
CREATE POLICY "workspace_isolation" ON "shared_catalog_products"
  USING ("workspace_id" = NULLIF(current_setting('mistro.workspace_id', true), ''))
  WITH CHECK ("workspace_id" = NULLIF(current_setting('mistro.workspace_id', true), ''));
