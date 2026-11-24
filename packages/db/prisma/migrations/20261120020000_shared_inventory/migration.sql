-- CreateTable
CREATE TABLE "shared_inventory_ingredients" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "unit" VARCHAR(10) NOT NULL,
    "quantity" DECIMAL(18,6) NOT NULL DEFAULT 0,
    "minimum" DECIMAL(18,6) NOT NULL DEFAULT 0,
    "version" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "shared_inventory_ingredients_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shared_inventory_recipes" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "product_id" UUID NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "shared_inventory_recipes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shared_inventory_recipe_lines" (
    "workspace_id" TEXT NOT NULL,
    "recipe_id" UUID NOT NULL,
    "ingredient_id" UUID NOT NULL,
    "quantity" DECIMAL(18,6) NOT NULL,
    "unit" VARCHAR(10) NOT NULL,

    CONSTRAINT "shared_inventory_recipe_lines_pkey" PRIMARY KEY ("workspace_id","recipe_id","ingredient_id")
);

-- CreateTable
CREATE TABLE "shared_product_stock" (
    "workspace_id" TEXT NOT NULL,
    "product_id" UUID NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 0,
    "minimum" INTEGER NOT NULL DEFAULT 0,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "shared_product_stock_pkey" PRIMARY KEY ("workspace_id","product_id")
);

-- CreateTable
CREATE TABLE "shared_product_stock_movements" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "payload_hash" VARCHAR(64) NOT NULL,
    "product_id" UUID NOT NULL,
    "kind" VARCHAR(16) NOT NULL,
    "amount" INTEGER NOT NULL,
    "balance" INTEGER NOT NULL,
    "note" VARCHAR(500) NOT NULL DEFAULT '',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shared_product_stock_movements_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "shared_inventory_ingredients_workspace_id_id_key" ON "shared_inventory_ingredients"("workspace_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "shared_inventory_ingredients_workspace_id_name_key" ON "shared_inventory_ingredients"("workspace_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "shared_inventory_recipes_workspace_id_id_key" ON "shared_inventory_recipes"("workspace_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "shared_inventory_recipes_workspace_id_product_id_key" ON "shared_inventory_recipes"("workspace_id", "product_id");

-- CreateIndex
CREATE INDEX "shared_inventory_recipe_lines_workspace_id_ingredient_id_idx" ON "shared_inventory_recipe_lines"("workspace_id", "ingredient_id");

-- CreateIndex
CREATE INDEX "shared_product_stock_movements_workspace_id_product_id_crea_idx" ON "shared_product_stock_movements"("workspace_id", "product_id", "created_at");

-- AddForeignKey
ALTER TABLE "shared_inventory_ingredients" ADD CONSTRAINT "shared_inventory_ingredients_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shared_inventory_recipes" ADD CONSTRAINT "shared_inventory_recipes_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shared_inventory_recipes" ADD CONSTRAINT "shared_inventory_recipes_workspace_id_product_id_fkey" FOREIGN KEY ("workspace_id", "product_id") REFERENCES "shared_catalog_products"("workspace_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shared_inventory_recipe_lines" ADD CONSTRAINT "shared_inventory_recipe_lines_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shared_inventory_recipe_lines" ADD CONSTRAINT "shared_inventory_recipe_lines_workspace_id_recipe_id_fkey" FOREIGN KEY ("workspace_id", "recipe_id") REFERENCES "shared_inventory_recipes"("workspace_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shared_inventory_recipe_lines" ADD CONSTRAINT "shared_inventory_recipe_lines_workspace_id_ingredient_id_fkey" FOREIGN KEY ("workspace_id", "ingredient_id") REFERENCES "shared_inventory_ingredients"("workspace_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shared_product_stock" ADD CONSTRAINT "shared_product_stock_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shared_product_stock" ADD CONSTRAINT "shared_product_stock_workspace_id_product_id_fkey" FOREIGN KEY ("workspace_id", "product_id") REFERENCES "shared_catalog_products"("workspace_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shared_product_stock_movements" ADD CONSTRAINT "shared_product_stock_movements_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shared_product_stock_movements" ADD CONSTRAINT "shared_product_stock_movements_workspace_id_product_id_fkey" FOREIGN KEY ("workspace_id", "product_id") REFERENCES "shared_catalog_products"("workspace_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Conserva las restricciones del inventario operativo original.
ALTER TABLE shared_inventory_ingredients ADD CONSTRAINT shared_ingredients_values_check CHECK (unit IN ('unidad','kg','g','l','ml') AND quantity >= 0 AND minimum >= 0 AND version >= 0);
ALTER TABLE shared_inventory_recipes ADD CONSTRAINT shared_recipes_version_check CHECK (version >= 0);
ALTER TABLE shared_inventory_recipe_lines ADD CONSTRAINT shared_recipe_lines_values_check CHECK (unit IN ('unidad','kg','g','l','ml') AND quantity > 0);
ALTER TABLE shared_product_stock ADD CONSTRAINT shared_product_stock_values_check CHECK (quantity >= 0 AND minimum >= 0 AND version >= 0);
ALTER TABLE shared_product_stock_movements ADD CONSTRAINT shared_stock_movements_values_check CHECK (kind IN ('entrada','salida','ajuste') AND amount >= 0 AND balance >= 0);

DO $$
DECLARE table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['shared_inventory_ingredients', 'shared_inventory_recipes', 'shared_inventory_recipe_lines', 'shared_product_stock', 'shared_product_stock_movements'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', table_name);
    EXECUTE format('CREATE POLICY workspace_isolation ON %I USING (workspace_id = NULLIF(current_setting(''mistro.workspace_id'', true), '''')) WITH CHECK (workspace_id = NULLIF(current_setting(''mistro.workspace_id'', true), ''''))', table_name);
  END LOOP;
END $$;
