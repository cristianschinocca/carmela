import { centralDb, type Prisma } from "@mistro/db/central";
import { tenantDatabase } from "@mistro/db/tenant";
import { hash } from "./migrationHash.js";
import { withSharedWorkspace } from "./sharedWorkspace.js";

export class OperationsCopyError extends Error {}

/** Copia interna. El cambio de fuente de verdad requiere una verificación global posterior. */
export async function copyLegacyOperations(db: typeof centralDb, source: ReturnType<typeof tenantDatabase>, userId: string, workspaceId: string, verifyOnly = false) {
  return source.$transaction(async (legacy) => {
    await legacy.$executeRaw`LOCK TABLE "workspace_identity", "employees", "inventory_ingredients", "cash_shifts", "sales", "ingredient_sale_movements", "cash_movements", "cash_operations", "settlement_attempts", "offline_terminal" IN SHARE MODE`;
    if ((await legacy.workspaceIdentity.findUnique({ where: { id: "workspace" } }))?.workspaceId !== workspaceId) throw new OperationsCopyError("La base de origen no corresponde a esta cafetería.");
    const employees = await legacy.employee.findMany({ orderBy: { id: "asc" } });
    const ingredients = await legacy.inventoryIngredient.findMany({ orderBy: { id: "asc" } });
    const shifts = await legacy.cashShift.findMany({ orderBy: { id: "asc" } });
    const sales = await legacy.sale.findMany({ orderBy: { id: "asc" } });
    const ingredientMovements = await legacy.ingredientSaleMovement.findMany({ orderBy: [{ saleId: "asc" }, { ingredientId: "asc" }] });
    const cashMovements = await legacy.cashMovement.findMany({ orderBy: { id: "asc" } });
    const cashOperations = await legacy.cashOperation.findMany({ orderBy: { id: "asc" } });
    const attempts = await legacy.settlementAttempt.findMany({ orderBy: { id: "asc" } });
    const terminals = await legacy.offlineTerminal.findMany();
    if (terminals.some((row) => row.id !== "terminal") || terminals.length > 1) throw new OperationsCopyError("La terminal sin conexión no es válida.");
    const terminal = terminals[0] ? (({ id: _id, ...row }) => row)(terminals[0]) : null;
    const operations = { shifts, sales, ingredientMovements, cashMovements, cashOperations, attempts, terminal };
    const sourceHash = hash({ employees, ingredients, operations });
    const clean = <T extends { workspaceId: string }>(rows: T[]) => rows.map(({ workspaceId: _id, ...row }) => row);
    return withSharedWorkspace(db, userId, workspaceId, ["owner"], async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`catalog-import:${workspaceId}`}, 0))`;
      const [floorImport, inventoryImport] = await Promise.all([tx.sharedFloorImport.findUnique({ where: { workspaceId } }), tx.sharedInventoryImport.findUnique({ where: { workspaceId } })]);
      if (!floorImport || !inventoryImport) throw new OperationsCopyError("Primero deben copiarse el plano, el equipo y el inventario.");
      if (hash(employees) !== hash(clean(await tx.sharedEmployee.findMany({ orderBy: { id: "asc" } }))) || hash(ingredients) !== hash(clean(await tx.sharedInventoryIngredient.findMany({ orderBy: { id: "asc" } })))) throw new OperationsCopyError("El equipo o los insumos cambiaron; requiere revisión.");
      const targetShifts = await tx.sharedCashShift.findMany({ orderBy: { id: "asc" } });
      const targetSales = await tx.sharedSale.findMany({ orderBy: { id: "asc" } });
      const targetIngredientMovements = await tx.sharedIngredientSaleMovement.findMany({ orderBy: [{ saleId: "asc" }, { ingredientId: "asc" }] });
      const targetCashMovements = await tx.sharedCashMovement.findMany({ orderBy: { id: "asc" } });
      const targetCashOperations = await tx.sharedCashOperation.findMany({ orderBy: { id: "asc" } });
      const targetAttempts = await tx.sharedSettlementAttempt.findMany({ orderBy: { id: "asc" } });
      const targetTerminal = await tx.sharedOfflineTerminal.findUnique({ where: { workspaceId } });
      const target = { shifts: clean(targetShifts), sales: clean(targetSales), ingredientMovements: clean(targetIngredientMovements), cashMovements: clean(targetCashMovements), cashOperations: clean(targetCashOperations), attempts: clean(targetAttempts), terminal: targetTerminal ? clean([targetTerminal])[0] : null };
      const previous = await tx.sharedOperationsImport.findUnique({ where: { workspaceId } });
      if (previous) {
        if (previous.sourceHash !== sourceHash || hash(operations) !== hash(target)) throw new OperationsCopyError("Las operaciones cambiaron después de la copia; requiere revisión.");
        return { copied: false, sales: sales.length, shifts: shifts.length, movements: cashMovements.length };
      }
      if (verifyOnly) throw new OperationsCopyError("Las operaciones todavía no fueron copiadas.");
      if (targetShifts.length || targetSales.length || targetIngredientMovements.length || targetCashMovements.length || targetCashOperations.length || targetAttempts.length || targetTerminal) throw new OperationsCopyError("El destino ya contiene operaciones; no se sobrescribieron datos.");
      if (sales.some((row) => row.items === null) || cashOperations.some((row) => row.payload === null || row.result === null)) throw new OperationsCopyError("Hay datos JSON de operaciones que requieren revisión.");
      await tx.sharedCashShift.createMany({ data: shifts.map((row) => ({ ...row, workspaceId })) });
      await tx.sharedSale.createMany({ data: sales.map((row) => ({ ...row, workspaceId, items: row.items as Prisma.InputJsonValue })) });
      await tx.sharedIngredientSaleMovement.createMany({ data: ingredientMovements.map((row) => ({ ...row, workspaceId, quantity: row.quantity.toString() })) });
      await tx.sharedCashMovement.createMany({ data: cashMovements.map((row) => ({ ...row, workspaceId, employeePayment: (row.employeePayment ?? undefined) as Prisma.InputJsonValue | undefined })) });
      await tx.sharedCashOperation.createMany({ data: cashOperations.map((row) => ({ ...row, workspaceId, payload: row.payload as Prisma.InputJsonValue, result: row.result as Prisma.InputJsonValue })) });
      await tx.sharedSettlementAttempt.createMany({ data: attempts.map((row) => ({ ...row, workspaceId })) });
      if (terminal) await tx.sharedOfflineTerminal.create({ data: { ...terminal, workspaceId } });
      await tx.sharedOperationsImport.create({ data: { workspaceId, sourceHash } });
      return { copied: true, sales: sales.length, shifts: shifts.length, movements: cashMovements.length };
    });
  }, { isolationLevel: "RepeatableRead", timeout: 30000 });
}
