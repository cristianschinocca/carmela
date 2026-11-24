import { createHash } from "node:crypto";
import { centralDb } from "@mistro/db/central";
import { withPendingSharedWorkspace } from "../db/sharedWorkspace.js";

export class SharedPreparationError extends Error {}
const emptyHash = createHash("sha256").update("mistro:empty-workspace:v1").digest("hex");

/** Inicializa solo cafeterías pendientes vacías; no activa ni cambia la fuente operativa. */
export async function prepareSharedWorkspace(db: typeof centralDb, adminId: string, workspaceId: string) {
  return transitionSharedWorkspace(db, adminId, workspaceId, "prepare");
}

/** Retira únicamente marcadores vacíos y bloquea nuevas preparaciones antes de borrar el usuario. */
export async function discardSharedPreparation(db: typeof centralDb, adminId: string, workspaceId: string) {
  return transitionSharedWorkspace(db, adminId, workspaceId, "discard");
}

/** Activa solo cafeterías nuevas y preparadas; las migraciones requieren otro procedimiento. */
export async function activatePreparedWorkspace(db: typeof centralDb, adminId: string, workspaceId: string) {
  return transitionSharedWorkspace(db, adminId, workspaceId, "activate");
}

async function transitionSharedWorkspace(db: typeof centralDb, adminId: string, workspaceId: string, action: "prepare" | "discard" | "activate") {
  if (action !== "discard") {
    const workspace = await db.workspace.findUnique({ where: { id: workspaceId }, select: { databaseKey: true } });
    if (workspace && process.env[`TENANT_DB_${workspace.databaseKey.toUpperCase()}_URL`]) throw new SharedPreparationError("La cafetería tiene una base anterior configurada; requiere migración y verificación antes de activarse.");
  }
  const owners = await db.workspaceMembership.findMany({ where: { workspaceId, role: "owner" }, select: { userId: true }, take: 2 });
  if (owners.length !== 1) throw new SharedPreparationError("La cafetería debe tener un único propietario.");
  return withPendingSharedWorkspace(db, adminId, owners[0].userId, workspaceId, async (tx) => {
    if (action !== "discard") {
      const owner = await tx.user.findUnique({ where: { id: owners[0].userId }, select: { role: true } });
      if (owner?.role?.split(",").includes("admin")) throw new SharedPreparationError("El superadmin no puede ser dueño de una cafetería; vinculá la cuenta del cliente.");
    }
    const catalog = await tx.sharedCatalogImport.findUnique({ where: { workspaceId } });
    const inventory = await tx.sharedInventoryImport.findUnique({ where: { workspaceId } });
    const floor = await tx.sharedFloorImport.findUnique({ where: { workspaceId } });
    const operations = await tx.sharedOperationsImport.findUnique({ where: { workspaceId } });
    const markers = [catalog, inventory, floor, operations];
    const alreadyPrepared = markers.every((marker) => marker?.sourceHash === emptyHash) && catalog?.categoryCount === 0 && catalog.productCount === 0 && catalog.nextLegacyId === 1n && floor?.nextEmployeeLegacyId === 1n;
    if (markers.some(Boolean) && !alreadyPrepared) throw new SharedPreparationError("La cafetería ya tiene una preparación o migración parcial; requiere revisión.");
    const [occupied] = await tx.$queryRaw<Array<{ occupied: boolean }>>`SELECT EXISTS (
      SELECT 1 FROM shared_catalog_categories UNION ALL SELECT 1 FROM shared_catalog_products
      UNION ALL SELECT 1 FROM shared_inventory_ingredients UNION ALL SELECT 1 FROM shared_inventory_recipes
      UNION ALL SELECT 1 FROM shared_inventory_recipe_lines UNION ALL SELECT 1 FROM shared_product_stock
      UNION ALL SELECT 1 FROM shared_product_stock_movements UNION ALL SELECT 1 FROM shared_employees
      UNION ALL SELECT 1 FROM shared_floor_sectors UNION ALL SELECT 1 FROM shared_dining_tables
      UNION ALL SELECT 1 FROM shared_dining_table_items UNION ALL SELECT 1 FROM shared_floor_revisions
      UNION ALL SELECT 1 FROM shared_sales UNION ALL SELECT 1 FROM shared_ingredient_sale_movements
      UNION ALL SELECT 1 FROM shared_table_account_operations UNION ALL SELECT 1 FROM shared_floor_operations
      UNION ALL SELECT 1 FROM shared_account_batch_operations UNION ALL SELECT 1 FROM shared_attendance_operations
      UNION ALL SELECT 1 FROM shared_attendance_guards UNION ALL SELECT 1 FROM shared_cash_shifts
      UNION ALL SELECT 1 FROM shared_cash_movements UNION ALL SELECT 1 FROM shared_cash_operations
      UNION ALL SELECT 1 FROM shared_settlement_attempts UNION ALL SELECT 1 FROM shared_offline_terminals
    ) AS occupied`;
    if (occupied.occupied) throw new SharedPreparationError("La cafetería ya contiene datos; no se inicializó ni reemplazó información.");
    if (action === "activate") {
      if (!alreadyPrepared) throw new SharedPreparationError("Primero prepará la cafetería para la base compartida.");
      const sectors = [
        { id: "salon", label: "Salón", description: "Mesas interiores", limit: 60, columns: 9, start: 1, minHeight: 186 },
        { id: "counter", label: "Mostrador", description: "Atención rápida", limit: 50, columns: 3, start: 10, minHeight: 186 },
        { id: "patio", label: "Patio", description: "Mesas exteriores", limit: 60, columns: 12, start: 1, minHeight: 186 },
      ];
      await tx.sharedFloorSector.createMany({ data: sectors.map((sector, position) => ({ workspaceId, clientKey: sector.id, name: sector.label, description: sector.description, kind: sector.id === "counter" ? "counter" : "tables", position, config: sector })) });
      await tx.sharedFloorRevision.create({ data: { workspaceId, version: 0 } });
      await tx.workspace.update({ where: { id: workspaceId }, data: { storageMode: "shared", status: "active" } });
      return { prepared: true, replayed: false };
    }
    if (action === "discard") {
      if (alreadyPrepared) {
        await tx.sharedCatalogImport.delete({ where: { workspaceId } });
        await tx.sharedInventoryImport.delete({ where: { workspaceId } });
        await tx.sharedFloorImport.delete({ where: { workspaceId } });
        await tx.sharedOperationsImport.delete({ where: { workspaceId } });
      }
      await tx.workspace.update({ where: { id: workspaceId }, data: { status: "disabled" } });
      return { prepared: false, replayed: false };
    }
    if (alreadyPrepared) return { prepared: true, replayed: true };
    await tx.sharedCatalogImport.create({ data: { workspaceId, sourceHash: emptyHash, categoryCount: 0, productCount: 0, nextLegacyId: 1 } });
    await tx.sharedInventoryImport.create({ data: { workspaceId, sourceHash: emptyHash } });
    await tx.sharedFloorImport.create({ data: { workspaceId, sourceHash: emptyHash, nextEmployeeLegacyId: 1 } });
    await tx.sharedOperationsImport.create({ data: { workspaceId, sourceHash: emptyHash } });
    return { prepared: true, replayed: false };
  }, action === "discard");
}
