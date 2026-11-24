-- CreateTable
CREATE TABLE "shared_employees" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "legacy_id" BIGINT NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "role" VARCHAR(20) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "pay" JSONB,
    "pin_hash" VARCHAR(200) NOT NULL,
    "pin_lookup" CHAR(64),
    "deleted_at" TIMESTAMPTZ(6),
    "clocked_in" BOOLEAN NOT NULL DEFAULT false,
    "clocked_in_at" TIMESTAMPTZ(6),
    "version" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "shared_employees_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shared_floor_sectors" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "client_key" VARCHAR(120),
    "config" JSONB,
    "name" VARCHAR(120) NOT NULL,
    "description" VARCHAR(160) NOT NULL DEFAULT '',
    "kind" VARCHAR(10) NOT NULL DEFAULT 'tables',
    "layout" JSONB,
    "version" INTEGER NOT NULL DEFAULT 0,
    "position" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "shared_floor_sectors_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shared_dining_tables" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "client_key" VARCHAR(120),
    "sector_id" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "name" VARCHAR(120) NOT NULL DEFAULT '',
    "x" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "y" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "slot" INTEGER,
    "guests" INTEGER NOT NULL DEFAULT 0,
    "bill_requested" BOOLEAN NOT NULL DEFAULT false,
    "discount" INTEGER NOT NULL DEFAULT 0,
    "operator_id" UUID,
    "version" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "shared_dining_tables_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shared_dining_table_items" (
    "id" UUID NOT NULL,
    "workspace_id" TEXT NOT NULL,
    "table_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unit_price" INTEGER NOT NULL,
    "unit_discount" INTEGER NOT NULL DEFAULT 0,
    "note" VARCHAR(500) NOT NULL DEFAULT '',

    CONSTRAINT "shared_dining_table_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "shared_employees_workspace_id_active_name_idx" ON "shared_employees"("workspace_id", "active", "name");

-- CreateIndex
CREATE UNIQUE INDEX "shared_employees_workspace_id_id_key" ON "shared_employees"("workspace_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "shared_employees_workspace_id_legacy_id_key" ON "shared_employees"("workspace_id", "legacy_id");

-- CreateIndex
CREATE UNIQUE INDEX "shared_employees_workspace_id_pin_lookup_key" ON "shared_employees"("workspace_id", "pin_lookup");

-- CreateIndex
CREATE INDEX "shared_floor_sectors_workspace_id_position_idx" ON "shared_floor_sectors"("workspace_id", "position");

-- CreateIndex
CREATE UNIQUE INDEX "shared_floor_sectors_workspace_id_id_key" ON "shared_floor_sectors"("workspace_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "shared_floor_sectors_workspace_id_client_key_key" ON "shared_floor_sectors"("workspace_id", "client_key");

-- CreateIndex
CREATE INDEX "shared_dining_tables_workspace_id_operator_id_idx" ON "shared_dining_tables"("workspace_id", "operator_id");

-- CreateIndex
CREATE UNIQUE INDEX "shared_dining_tables_workspace_id_id_key" ON "shared_dining_tables"("workspace_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "shared_dining_tables_workspace_id_client_key_key" ON "shared_dining_tables"("workspace_id", "client_key");

-- CreateIndex
CREATE UNIQUE INDEX "shared_dining_tables_workspace_id_sector_id_number_key" ON "shared_dining_tables"("workspace_id", "sector_id", "number");

-- CreateIndex
CREATE INDEX "shared_dining_table_items_workspace_id_table_id_idx" ON "shared_dining_table_items"("workspace_id", "table_id");

-- CreateIndex
CREATE INDEX "shared_dining_table_items_workspace_id_product_id_idx" ON "shared_dining_table_items"("workspace_id", "product_id");

-- AddForeignKey
ALTER TABLE "shared_employees" ADD CONSTRAINT "shared_employees_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shared_floor_sectors" ADD CONSTRAINT "shared_floor_sectors_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shared_dining_tables" ADD CONSTRAINT "shared_dining_tables_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shared_dining_tables" ADD CONSTRAINT "shared_dining_tables_workspace_id_sector_id_fkey" FOREIGN KEY ("workspace_id", "sector_id") REFERENCES "shared_floor_sectors"("workspace_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shared_dining_tables" ADD CONSTRAINT "shared_dining_tables_workspace_id_operator_id_fkey" FOREIGN KEY ("workspace_id", "operator_id") REFERENCES "shared_employees"("workspace_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shared_dining_table_items" ADD CONSTRAINT "shared_dining_table_items_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shared_dining_table_items" ADD CONSTRAINT "shared_dining_table_items_workspace_id_table_id_fkey" FOREIGN KEY ("workspace_id", "table_id") REFERENCES "shared_dining_tables"("workspace_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shared_dining_table_items" ADD CONSTRAINT "shared_dining_table_items_workspace_id_product_id_fkey" FOREIGN KEY ("workspace_id", "product_id") REFERENCES "shared_catalog_products"("workspace_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE shared_employees ADD CONSTRAINT shared_employees_values_check CHECK (role IN ('Cajero','Mozo','Barista','Encargado','Propietario') AND version >= 0);
ALTER TABLE shared_employees ADD CONSTRAINT shared_employees_clock_state_check CHECK ((clocked_in AND clocked_in_at IS NOT NULL) OR (NOT clocked_in AND clocked_in_at IS NULL));
ALTER TABLE shared_floor_sectors ADD CONSTRAINT shared_floor_sectors_values_check CHECK (kind IN ('tables','counter') AND version >= 0);
ALTER TABLE shared_dining_tables ADD CONSTRAINT shared_dining_tables_values_check CHECK (number > 0 AND guests >= 0 AND discount >= 0 AND version >= 0 AND (slot IS NULL OR (slot >= 0 AND slot < 256)));
ALTER TABLE shared_dining_table_items ADD CONSTRAINT shared_table_items_values_check CHECK (quantity > 0 AND unit_price >= 0 AND unit_discount >= 0 AND unit_discount <= unit_price);

DO $$
DECLARE table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['shared_employees', 'shared_floor_sectors', 'shared_dining_tables', 'shared_dining_table_items'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', table_name);
    EXECUTE format('CREATE POLICY workspace_isolation ON %I USING (workspace_id = NULLIF(current_setting(''mistro.workspace_id'', true), '''')) WITH CHECK (workspace_id = NULLIF(current_setting(''mistro.workspace_id'', true), ''''))', table_name);
  END LOOP;
END $$;
