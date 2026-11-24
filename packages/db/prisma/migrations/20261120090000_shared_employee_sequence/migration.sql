-- Las copias anteriores requieren reconciliación con la secuencia de origen.
ALTER TABLE "shared_floor_imports" ADD COLUMN "next_employee_legacy_id" BIGINT;
ALTER TABLE "shared_floor_imports" ADD CONSTRAINT "shared_floor_imports_next_employee_legacy_id_check"
  CHECK ("next_employee_legacy_id" IS NULL OR "next_employee_legacy_id" BETWEEN 1 AND 9007199254740992);
