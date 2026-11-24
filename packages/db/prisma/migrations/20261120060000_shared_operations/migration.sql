-- CreateTable
CREATE TABLE "shared_sales" (
    "workspace_id" TEXT NOT NULL,
    "id" UUID NOT NULL,
    "table_id" UUID NOT NULL,
    "table_name" VARCHAR(120) NOT NULL,
    "payload_hash" VARCHAR(64) NOT NULL,
    "guests" INTEGER NOT NULL,
    "subtotal" BIGINT NOT NULL,
    "discount" BIGINT NOT NULL,
    "total" BIGINT NOT NULL,
    "payment" VARCHAR(20) NOT NULL,
    "cash_shift_id" UUID,
    "operator_id" UUID,
    "operator_name" VARCHAR(120),
    "items" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shared_sales_pkey" PRIMARY KEY ("workspace_id","id")
);

-- CreateTable
CREATE TABLE "shared_ingredient_sale_movements" (
    "workspace_id" TEXT NOT NULL,
    "sale_id" UUID NOT NULL,
    "ingredient_id" UUID NOT NULL,
    "quantity" DECIMAL(18,6) NOT NULL,
    "unit" VARCHAR(10) NOT NULL,

    CONSTRAINT "shared_ingredient_sale_movements_pkey" PRIMARY KEY ("workspace_id","sale_id","ingredient_id")
);

-- CreateTable
CREATE TABLE "shared_table_account_operations" (
    "workspace_id" TEXT NOT NULL,
    "id" UUID NOT NULL,
    "table_id" UUID NOT NULL,
    "payload_hash" VARCHAR(64) NOT NULL,
    "result_version" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shared_table_account_operations_pkey" PRIMARY KEY ("workspace_id","id")
);

-- CreateTable
CREATE TABLE "shared_floor_operations" (
    "workspace_id" TEXT NOT NULL,
    "id" UUID NOT NULL,
    "payload_hash" VARCHAR(64) NOT NULL,
    "result_version" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shared_floor_operations_pkey" PRIMARY KEY ("workspace_id","id")
);

-- CreateTable
CREATE TABLE "shared_account_batch_operations" (
    "workspace_id" TEXT NOT NULL,
    "id" UUID NOT NULL,
    "payload_hash" VARCHAR(64) NOT NULL,
    "versions" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shared_account_batch_operations_pkey" PRIMARY KEY ("workspace_id","id")
);

-- CreateTable
CREATE TABLE "shared_attendance_operations" (
    "workspace_id" TEXT NOT NULL,
    "id" UUID NOT NULL,
    "status" VARCHAR(12) NOT NULL,
    "payload_hash" VARCHAR(64),
    "employee_id" UUID,
    "employee_name" VARCHAR(120),
    "kind" VARCHAR(10),
    "occurred_at" TIMESTAMPTZ(6),
    "actor_id" VARCHAR(120) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shared_attendance_operations_pkey" PRIMARY KEY ("workspace_id","id")
);

-- CreateTable
CREATE TABLE "shared_attendance_guards" (
    "workspace_id" TEXT NOT NULL,
    "id" CHAR(64) NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "window_start" TIMESTAMPTZ(6) NOT NULL,
    "blocked_until" TIMESTAMPTZ(6),

    CONSTRAINT "shared_attendance_guards_pkey" PRIMARY KEY ("workspace_id","id")
);

-- CreateTable
CREATE TABLE "shared_cash_shifts" (
    "workspace_id" TEXT NOT NULL,
    "id" UUID NOT NULL,
    "opening_amount" BIGINT NOT NULL,
    "opened_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "opened_by" VARCHAR(120) NOT NULL,
    "closed_at" TIMESTAMPTZ(6),
    "closed_by" VARCHAR(120),
    "expected_amount" BIGINT,
    "counted_amount" BIGINT,
    "difference_reason" VARCHAR(500),
    "version" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "shared_cash_shifts_pkey" PRIMARY KEY ("workspace_id","id")
);

-- CreateTable
CREATE TABLE "shared_cash_movements" (
    "workspace_id" TEXT NOT NULL,
    "id" UUID NOT NULL,
    "shift_id" UUID NOT NULL,
    "kind" VARCHAR(20) NOT NULL,
    "direction" VARCHAR(3) NOT NULL,
    "amount" BIGINT NOT NULL,
    "payment" VARCHAR(20) NOT NULL,
    "concept" VARCHAR(200) NOT NULL,
    "party" VARCHAR(120) NOT NULL,
    "receipt" VARCHAR(120) NOT NULL,
    "employee_id" UUID,
    "employee_payment" JSONB,
    "voided_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" VARCHAR(120) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "shared_cash_movements_pkey" PRIMARY KEY ("workspace_id","id")
);

-- CreateTable
CREATE TABLE "shared_cash_operations" (
    "workspace_id" TEXT NOT NULL,
    "id" UUID NOT NULL,
    "payload_hash" CHAR(64) NOT NULL,
    "actor_id" VARCHAR(120) NOT NULL,
    "payload" JSONB NOT NULL,
    "result" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shared_cash_operations_pkey" PRIMARY KEY ("workspace_id","id")
);

-- CreateTable
CREATE TABLE "shared_settlement_attempts" (
    "workspace_id" TEXT NOT NULL,
    "id" UUID NOT NULL,
    "table_id" UUID NOT NULL,
    "status" VARCHAR(12) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shared_settlement_attempts_pkey" PRIMARY KEY ("workspace_id","id")
);

-- CreateTable
CREATE TABLE "shared_offline_terminals" (
    "workspace_id" TEXT NOT NULL,
    "device_id" UUID NOT NULL,
    "token_hash" CHAR(64) NOT NULL,
    "registered_by" VARCHAR(120) NOT NULL,
    "registered_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shared_offline_terminals_pkey" PRIMARY KEY ("workspace_id")
);

-- CreateIndex
CREATE INDEX "shared_sales_workspace_id_created_at_idx" ON "shared_sales"("workspace_id", "created_at");

-- CreateIndex
CREATE INDEX "shared_sales_workspace_id_cash_shift_id_payment_idx" ON "shared_sales"("workspace_id", "cash_shift_id", "payment");

-- CreateIndex
CREATE INDEX "shared_sales_workspace_id_operator_id_idx" ON "shared_sales"("workspace_id", "operator_id");

-- CreateIndex
CREATE INDEX "shared_ingredient_sale_movements_workspace_id_ingredient_id_idx" ON "shared_ingredient_sale_movements"("workspace_id", "ingredient_id");

-- CreateIndex
CREATE INDEX "shared_table_account_operations_workspace_id_table_id_creat_idx" ON "shared_table_account_operations"("workspace_id", "table_id", "created_at");

-- CreateIndex
CREATE INDEX "shared_attendance_operations_workspace_id_employee_id_occur_idx" ON "shared_attendance_operations"("workspace_id", "employee_id", "occurred_at");

-- CreateIndex
CREATE INDEX "shared_cash_movements_workspace_id_shift_id_created_at_idx" ON "shared_cash_movements"("workspace_id", "shift_id", "created_at");

-- CreateIndex
CREATE INDEX "shared_cash_movements_workspace_id_employee_id_idx" ON "shared_cash_movements"("workspace_id", "employee_id");

-- AddForeignKey
ALTER TABLE "shared_sales" ADD CONSTRAINT "shared_sales_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shared_sales" ADD CONSTRAINT "shared_sales_workspace_id_cash_shift_id_fkey" FOREIGN KEY ("workspace_id", "cash_shift_id") REFERENCES "shared_cash_shifts"("workspace_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shared_sales" ADD CONSTRAINT "shared_sales_workspace_id_operator_id_fkey" FOREIGN KEY ("workspace_id", "operator_id") REFERENCES "shared_employees"("workspace_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shared_ingredient_sale_movements" ADD CONSTRAINT "shared_ingredient_sale_movements_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shared_ingredient_sale_movements" ADD CONSTRAINT "shared_ingredient_sale_movements_workspace_id_sale_id_fkey" FOREIGN KEY ("workspace_id", "sale_id") REFERENCES "shared_sales"("workspace_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shared_ingredient_sale_movements" ADD CONSTRAINT "shared_ingredient_sale_movements_workspace_id_ingredient_i_fkey" FOREIGN KEY ("workspace_id", "ingredient_id") REFERENCES "shared_inventory_ingredients"("workspace_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shared_table_account_operations" ADD CONSTRAINT "shared_table_account_operations_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shared_floor_operations" ADD CONSTRAINT "shared_floor_operations_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shared_account_batch_operations" ADD CONSTRAINT "shared_account_batch_operations_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shared_attendance_operations" ADD CONSTRAINT "shared_attendance_operations_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shared_attendance_operations" ADD CONSTRAINT "shared_attendance_operations_workspace_id_employee_id_fkey" FOREIGN KEY ("workspace_id", "employee_id") REFERENCES "shared_employees"("workspace_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shared_attendance_guards" ADD CONSTRAINT "shared_attendance_guards_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shared_cash_shifts" ADD CONSTRAINT "shared_cash_shifts_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shared_cash_movements" ADD CONSTRAINT "shared_cash_movements_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shared_cash_movements" ADD CONSTRAINT "shared_cash_movements_workspace_id_shift_id_fkey" FOREIGN KEY ("workspace_id", "shift_id") REFERENCES "shared_cash_shifts"("workspace_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shared_cash_movements" ADD CONSTRAINT "shared_cash_movements_workspace_id_employee_id_fkey" FOREIGN KEY ("workspace_id", "employee_id") REFERENCES "shared_employees"("workspace_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shared_cash_operations" ADD CONSTRAINT "shared_cash_operations_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shared_settlement_attempts" ADD CONSTRAINT "shared_settlement_attempts_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shared_offline_terminals" ADD CONSTRAINT "shared_offline_terminals_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Invariantes del POS original; el turno abierto es único por cafetería.
CREATE UNIQUE INDEX shared_cash_single_open_shift ON shared_cash_shifts(workspace_id) WHERE closed_at IS NULL;
ALTER TABLE shared_sales ADD CONSTRAINT shared_sales_values_check CHECK (guests >= 0 AND subtotal >= 0 AND discount >= 0 AND discount <= subtotal AND total = subtotal - discount AND payment IN ('Efectivo','Tarjeta','Transferencia'));
ALTER TABLE shared_ingredient_sale_movements ADD CONSTRAINT shared_ingredient_sale_values_check CHECK (quantity > 0 AND unit IN ('unidad','kg','g','l','ml'));
ALTER TABLE shared_table_account_operations ADD CONSTRAINT shared_account_version_check CHECK (result_version > 0);
ALTER TABLE shared_attendance_operations ADD CONSTRAINT shared_attendance_values_check CHECK (status IN ('completed','cancelled') AND (kind IS NULL OR kind IN ('Entrada','Salida')) AND ((status = 'cancelled' AND payload_hash IS NULL AND employee_id IS NULL AND employee_name IS NULL AND kind IS NULL AND occurred_at IS NULL) OR (status = 'completed' AND payload_hash IS NOT NULL AND employee_id IS NOT NULL AND employee_name IS NOT NULL AND kind IS NOT NULL AND occurred_at IS NOT NULL)));
ALTER TABLE shared_attendance_guards ADD CONSTRAINT shared_attendance_attempts_check CHECK (attempts >= 0);
ALTER TABLE shared_cash_shifts ADD CONSTRAINT shared_cash_shift_values_check CHECK (opening_amount >= 0 AND ((closed_at IS NULL AND closed_by IS NULL AND expected_amount IS NULL AND counted_amount IS NULL AND difference_reason IS NULL) OR (closed_at IS NOT NULL AND closed_by IS NOT NULL AND expected_amount IS NOT NULL AND counted_amount IS NOT NULL AND counted_amount >= 0)));
ALTER TABLE shared_cash_movements ADD CONSTRAINT shared_cash_movement_values_check CHECK (kind IN ('proveedor','empleado','gasto','ajuste','retiro') AND direction IN ('in','out') AND amount > 0 AND payment IN ('Efectivo','Tarjeta','Transferencia') AND ((kind = 'empleado' AND employee_id IS NOT NULL AND employee_payment IS NOT NULL) OR (kind <> 'empleado' AND employee_id IS NULL AND employee_payment IS NULL)) AND ((kind = 'ajuste' AND payment = 'Efectivo') OR (kind = 'retiro' AND payment = 'Efectivo' AND direction = 'out') OR (kind NOT IN ('ajuste','retiro') AND direction = 'out')));
ALTER TABLE shared_settlement_attempts ADD CONSTRAINT shared_settlement_status_check CHECK (status IN ('pending','completed','cancelled'));

DO $$
DECLARE table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['shared_sales','shared_ingredient_sale_movements','shared_table_account_operations','shared_floor_operations','shared_account_batch_operations','shared_attendance_operations','shared_attendance_guards','shared_cash_shifts','shared_cash_movements','shared_cash_operations','shared_settlement_attempts','shared_offline_terminals'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', table_name);
    EXECUTE format('CREATE POLICY workspace_isolation ON %I USING (workspace_id = NULLIF(current_setting(''mistro.workspace_id'', true), '''')) WITH CHECK (workspace_id = NULLIF(current_setting(''mistro.workspace_id'', true), ''''))', table_name);
  END LOOP;
END $$;
