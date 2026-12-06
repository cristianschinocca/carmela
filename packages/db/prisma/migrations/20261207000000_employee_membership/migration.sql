-- Una cuenta de empleado solo puede vincularse a un empleado de su propia cafetería.
ALTER TABLE "workspace_memberships" ADD COLUMN "employee_id" UUID;
CREATE UNIQUE INDEX "workspace_memberships_workspace_id_employee_id_key"
  ON "workspace_memberships" ("workspace_id", "employee_id");
ALTER TABLE "workspace_memberships"
  ADD CONSTRAINT "workspace_memberships_workspace_id_employee_id_fkey"
  FOREIGN KEY ("workspace_id", "employee_id")
  REFERENCES "shared_employees" ("workspace_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
