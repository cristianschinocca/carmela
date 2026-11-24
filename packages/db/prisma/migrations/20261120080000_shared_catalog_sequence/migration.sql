-- NULL en copias existentes obliga a revisar la secuencia de origen antes de escribir.
ALTER TABLE "shared_catalog_imports" ADD COLUMN "next_legacy_id" BIGINT;
ALTER TABLE "shared_catalog_imports" ADD CONSTRAINT "shared_catalog_imports_next_legacy_id_check"
  CHECK ("next_legacy_id" IS NULL OR "next_legacy_id" BETWEEN 1 AND 9007199254740992);
