ALTER TABLE "workspaces" ADD COLUMN "storage_mode" TEXT NOT NULL DEFAULT 'legacy';
ALTER TABLE "workspaces" ADD CONSTRAINT "workspaces_storage_mode_check" CHECK ("storage_mode" IN ('legacy', 'shared'));
