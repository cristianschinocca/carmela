import { centralDb, type Prisma } from "@mistro/db/central";
import { tenantDatabase } from "@mistro/db/tenant";
import { hash } from "./migrationHash.js";
import { withSharedWorkspace } from "./sharedWorkspace.js";
import { legacyCatalogSnapshot } from "./legacyCatalogSnapshot.js";

export class FloorCopyError extends Error {}

/** Copia interna: no cambia la fuente de verdad ni habilita operaciones compartidas. */
export async function copyLegacyFloor(db: typeof centralDb, source: ReturnType<typeof tenantDatabase>, userId: string, workspaceId: string, verifyOnly = false) {
  return source.$transaction(async (legacy) => {
    await legacy.$executeRaw`LOCK TABLE "workspace_identity", "catalog_categories", "catalog_products", "employees", "floor_sectors", "dining_tables", "dining_table_items", "floor_revision", "floor_operations", "table_account_operations", "account_batch_operations", "attendance_operations", "attendance_guards" IN SHARE MODE`;
    const identity = await legacy.workspaceIdentity.findUnique({ where: { id: "workspace" } });
    if (identity?.workspaceId !== workspaceId) throw new FloorCopyError("La base de origen no corresponde a esta cafetería.");
    const categories = await legacy.catalogCategory.findMany({ orderBy: { id: "asc" } });
    const products = await legacy.catalogProduct.findMany({ orderBy: { id: "asc" } });
    const employees = await legacy.employee.findMany({ orderBy: { id: "asc" } });
    const [sequence] = await legacy.$queryRaw<Array<{ last_value: bigint; is_called: boolean }>>`SELECT last_value, is_called FROM employee_legacy_id_seq`;
    const nextEmployeeLegacyId = employees.reduce((next, employee) => employee.legacyId >= next ? employee.legacyId + 1n : next, sequence.is_called ? sequence.last_value + 1n : sequence.last_value);
    if (nextEmployeeLegacyId > BigInt(Number.MAX_SAFE_INTEGER)) throw new FloorCopyError("La secuencia de empleados supera los identificadores compatibles.");
    const sectors = await legacy.floorSector.findMany({ orderBy: { id: "asc" } });
    const tables = await legacy.diningTable.findMany({ orderBy: { id: "asc" } });
    const items = await legacy.diningTableItem.findMany({ orderBy: { id: "asc" } });
    const floorOperations = await legacy.floorOperation.findMany({ orderBy: { id: "asc" } });
    const accountOperations = await legacy.tableAccountOperation.findMany({ orderBy: { id: "asc" } });
    const batchOperations = await legacy.accountBatchOperation.findMany({ orderBy: { id: "asc" } });
    const attendance = await legacy.attendanceOperation.findMany({ orderBy: { id: "asc" } });
    const attendanceGuards = await legacy.attendanceGuard.findMany({ orderBy: { id: "asc" } });
    const revisions = await legacy.floorRevision.findMany();
    if (revisions.some((row) => row.id !== "floor") || revisions.length > 1) throw new FloorCopyError("La revisión del plano no es válida.");
    const version = revisions[0]?.version ?? null;
    const floor = { employees, sectors, tables, items, floorOperations, accountOperations, batchOperations, attendance, attendanceGuards, version };
    const sourceHash = hash({ categories, products, floor, nextEmployeeLegacyId });
    const { sourceHash: catalogHash } = await legacyCatalogSnapshot(legacy, workspaceId, categories, products);

    return withSharedWorkspace(db, userId, workspaceId, ["owner"], async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`catalog-import:${workspaceId}`}, 0))`;
      const catalogImport = await tx.sharedCatalogImport.findUnique({ where: { workspaceId } });
      if (!catalogImport || catalogImport.sourceHash !== catalogHash) throw new FloorCopyError("El catálogo debe copiarse y coincidir con el origen antes del plano.");
      const withoutWorkspace = <T extends { workspaceId: string }>(rows: T[]) => rows.map(({ workspaceId: _workspaceId, ...row }) => row);
      const targetCategories = await tx.sharedCatalogCategory.findMany({ orderBy: { id: "asc" } });
      const targetProducts = await tx.sharedCatalogProduct.findMany({ orderBy: { id: "asc" } });
      if (hash({ categories, products }) !== hash({ categories: withoutWorkspace(targetCategories), products: withoutWorkspace(targetProducts) })) throw new FloorCopyError("El catálogo de destino cambió; no se copió el plano.");

      const targetEmployees = await tx.sharedEmployee.findMany({ orderBy: { id: "asc" } });
      const targetSectors = await tx.sharedFloorSector.findMany({ orderBy: { id: "asc" } });
      const targetTables = await tx.sharedDiningTable.findMany({ orderBy: { id: "asc" } });
      const targetItems = await tx.sharedDiningTableItem.findMany({ orderBy: { id: "asc" } });
      const targetFloorOperations = await tx.sharedFloorOperation.findMany({ orderBy: { id: "asc" } });
      const targetAccountOperations = await tx.sharedTableAccountOperation.findMany({ orderBy: { id: "asc" } });
      const targetBatchOperations = await tx.sharedAccountBatchOperation.findMany({ orderBy: { id: "asc" } });
      const targetAttendance = await tx.sharedAttendanceOperation.findMany({ orderBy: { id: "asc" } });
      const targetAttendanceGuards = await tx.sharedAttendanceGuard.findMany({ orderBy: { id: "asc" } });
      const targetRevision = await tx.sharedFloorRevision.findUnique({ where: { workspaceId } });
      const targetFloor = { employees: withoutWorkspace(targetEmployees), sectors: withoutWorkspace(targetSectors), tables: withoutWorkspace(targetTables), items: withoutWorkspace(targetItems), floorOperations: withoutWorkspace(targetFloorOperations), accountOperations: withoutWorkspace(targetAccountOperations), batchOperations: withoutWorkspace(targetBatchOperations), attendance: withoutWorkspace(targetAttendance), attendanceGuards: withoutWorkspace(targetAttendanceGuards), version: targetRevision?.version ?? null };
      const previous = await tx.sharedFloorImport.findUnique({ where: { workspaceId } });
      if (previous) {
        if (previous.sourceHash !== sourceHash || hash(floor) !== hash(targetFloor)) throw new FloorCopyError("El plano o el equipo cambió después de la copia; requiere revisión.");
        return { copied: false, employees: employees.length, sectors: sectors.length, tables: tables.length, items: items.length };
      }
      if (verifyOnly) throw new FloorCopyError("El plano todavía no fue copiado.");
      if (targetEmployees.length || targetSectors.length || targetTables.length || targetItems.length || targetFloorOperations.length || targetAccountOperations.length || targetBatchOperations.length || targetAttendance.length || targetAttendanceGuards.length || targetRevision) throw new FloorCopyError("El plano o el equipo de destino no está vacío; no se sobrescribieron datos.");

      await tx.sharedEmployee.createMany({ data: employees.map((row) => ({ ...row, workspaceId, pay: (row.pay ?? undefined) as Prisma.InputJsonValue | undefined })) });
      await tx.sharedFloorSector.createMany({ data: sectors.map((row) => ({ ...row, workspaceId, config: (row.config ?? undefined) as Prisma.InputJsonValue | undefined, layout: (row.layout ?? undefined) as Prisma.InputJsonValue | undefined })) });
      await tx.sharedDiningTable.createMany({ data: tables.map((row) => ({ ...row, workspaceId })) });
      await tx.sharedDiningTableItem.createMany({ data: items.map((row) => ({ ...row, workspaceId })) });
      await tx.sharedFloorOperation.createMany({ data: floorOperations.map((row) => ({ ...row, workspaceId })) });
      await tx.sharedTableAccountOperation.createMany({ data: accountOperations.map((row) => ({ ...row, workspaceId })) });
      await tx.sharedAccountBatchOperation.createMany({ data: batchOperations.map((row) => ({ ...row, workspaceId, versions: row.versions as Prisma.InputJsonValue })) });
      await tx.sharedAttendanceOperation.createMany({ data: attendance.map((row) => ({ ...row, workspaceId })) });
      await tx.sharedAttendanceGuard.createMany({ data: attendanceGuards.map((row) => ({ ...row, workspaceId })) });
      if (version !== null) await tx.sharedFloorRevision.create({ data: { workspaceId, version } });
      await tx.sharedFloorImport.create({ data: { workspaceId, sourceHash, nextEmployeeLegacyId } });
      return { copied: true, employees: employees.length, sectors: sectors.length, tables: tables.length, items: items.length };
    });
  }, { isolationLevel: "RepeatableRead", timeout: 30000 });
}
