import { createHash, randomUUID } from "node:crypto";
import { centralDb, type Prisma as CentralPrisma } from "@mistro/db/central";
import { Prisma } from "@mistro/db/tenant";
import { withSharedWorkspace } from "../db/sharedWorkspace.js";
import { compatibleUnits } from "../inventory/recipes.js";
import { parseSettlement, SettlementError, type Settlement } from "./settlement.js";
import { validId } from "../catalog/validation.js";
import { verifySharedEmployeeCode } from "../team/sharedVerify.js";

type Unit = "unidad" | "kg" | "g" | "l" | "ml";
const factor: Record<Unit, number> = { unidad: 1, kg: 1000, g: 1, l: 1000, ml: 1 };

export function serializationConflict(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const detail = error as { code?: unknown; meta?: { driverAdapterError?: { cause?: { originalCode?: unknown } } } };
  return detail.code === "P2034" || (detail.code === "P2010" && detail.meta?.driverAdapterError?.cause?.originalCode === "40001");
}

/** El PIN se verifica en el servidor y se comprueba nuevamente en la transacción. */
export async function settleSharedTableWithPin(db: typeof centralDb, userId: string, workspaceId: string, input: Settlement, operatorId: string, pin: string) {
  if (!parseSettlement(input)) throw new SettlementError("invalid", "Los datos del cobro no son válidos.");
  const verification = await verifySharedEmployeeCode(db, userId, workspaceId, operatorId, pin);
  if (verification.status !== "valid") return { status: verification.status };
  for (let attempt = 0; ; attempt++) {
    try {
      const result = await withSharedWorkspace(db, userId, workspaceId, ["owner"], async (tx) => {
        if (!await tx.sharedFloorImport.findUnique({ where: { workspaceId } }) || !await tx.sharedInventoryImport.findUnique({ where: { workspaceId } }) || !await tx.sharedOperationsImport.findUnique({ where: { workspaceId } })) throw new SettlementError("invalid", "La migración del POS todavía no está completa.");
        return settleSharedInTransaction(tx, workspaceId, input, { operatorId, pinHash: verification.pinHash });
      }, "Serializable", 15000);
      return { status: "completed" as const, ...result };
    } catch (error) {
      if (attempt >= 2 || !serializationConflict(error)) throw error;
    }
  }
}

export async function settleSharedInTransaction(tx: CentralPrisma.TransactionClient, workspaceId: string, input: Settlement, verified: { operatorId: string; pinHash: string }, occurredAt?: string) {
  const hash = createHash("sha256").update(JSON.stringify(occurredAt ? { ...input, occurredAt } : input)).digest("hex");
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`settlement:${workspaceId}:${input.id}`}, 0))`;
  const verifyOperator = async () => {
    await tx.$queryRaw`SELECT id FROM shared_employees WHERE workspace_id = ${workspaceId} AND id = ${verified.operatorId}::uuid FOR SHARE`;
    const employee = await tx.sharedEmployee.findUnique({ where: { id: verified.operatorId }, select: { active: true, deletedAt: true, pinHash: true } });
    if (!employee || !employee.active || employee.deletedAt || employee.pinHash !== verified.pinHash) throw new SettlementError("operator", "El responsable o su código cambió. Volvé a verificar.");
  };
  const attempts = await tx.$queryRaw<Array<{ table_id: string; status: string }>>`INSERT INTO shared_settlement_attempts (workspace_id, id, table_id, status) VALUES (${workspaceId}, ${input.id}::uuid, ${input.tableId}::uuid, 'pending') ON CONFLICT (workspace_id, id) DO UPDATE SET id = shared_settlement_attempts.id RETURNING table_id, status`;
  if (attempts[0].table_id !== input.tableId) throw new SettlementError("idempotency", "El identificador corresponde a otra mesa.");
  if (attempts[0].status === "cancelled") throw new SettlementError("cancelled", "El intento anterior se canceló. Volvé a iniciar el cobro.");
  const existing = await tx.sharedSale.findUnique({ where: { workspaceId_id: { workspaceId, id: input.id } } });
  if (existing) {
    if (existing.payloadHash !== hash) throw new SettlementError("idempotency", "El identificador ya corresponde a otro cobro.");
    if (existing.operatorId !== verified.operatorId) throw new SettlementError("operator", "El cobro corresponde a otro responsable.");
    await verifyOperator();
    if (attempts[0].status !== "completed") await tx.sharedSettlementAttempt.update({ where: { workspaceId_id: { workspaceId, id: input.id } }, data: { status: "completed" } });
    return { saleId: existing.id, total: existing.total.toString(), replayed: true };
  }
  if (attempts[0].status === "completed") throw new SettlementError("idempotency", "El cobro registrado no está disponible.");
  const shifts = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM shared_cash_shifts WHERE workspace_id = ${workspaceId} AND closed_at IS NULL FOR UPDATE`;
  if (!shifts.length) throw new SettlementError("cash", "Abrí la caja antes de cobrar.");
  const cashShiftId = shifts[0].id;
  if (input.expectedShiftId && input.expectedShiftId !== cashShiftId) throw new SettlementError("cash", "El turno de caja cambió. Revisá el cobro antes de continuar.");
  const locked = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM shared_dining_tables WHERE workspace_id = ${workspaceId} AND id = ${input.tableId}::uuid FOR UPDATE`;
  if (!locked.length) throw new SettlementError("missing", "La mesa no existe.");
  const table = await tx.sharedDiningTable.findUniqueOrThrow({ where: { id: input.tableId }, include: { items: { include: { product: { include: { category: true } } } } } });
  if (table.operatorId !== verified.operatorId) throw new SettlementError("operator", "El responsable de la cuenta cambió.");
  await verifyOperator();
  if (table.version !== input.expectedVersion) throw new SettlementError("version", "La mesa cambió. Actualizá antes de cobrar.");
  if (!table.items.length) throw new SettlementError("empty", "La mesa no tiene productos.");
  const productIds = [...new Set(table.items.map((item) => item.productId))].sort();
  await tx.$queryRaw`SELECT id FROM shared_inventory_recipes WHERE workspace_id = ${workspaceId} AND product_id IN (${Prisma.join(productIds.map((id) => Prisma.sql`${id}::uuid`))}) ORDER BY id FOR SHARE`;
  const recipes = await tx.sharedInventoryRecipe.findMany({ where: { productId: { in: productIds } }, include: { ingredients: { include: { ingredient: true } } } });
  const usage = new Map<string, { quantity: InstanceType<typeof Prisma.Decimal>; unit: Unit; name: string }>();
  for (const item of table.items) {
    const recipe = recipes.find((entry) => entry.productId === item.productId);
    for (const line of recipe?.ingredients ?? []) {
      const from = line.unit as Unit, to = line.ingredient.unit as Unit;
      if (!factor[from] || !factor[to] || !compatibleUnits(from, to)) throw new SettlementError("invalid", "La receta tiene unidades incompatibles.");
      const amount = line.quantity.mul(factor[from]).div(factor[to]).mul(item.quantity);
      const previous = usage.get(line.ingredientId);
      usage.set(line.ingredientId, { quantity: (previous?.quantity ?? new Prisma.Decimal(0)).plus(amount), unit: to, name: line.ingredient.name });
    }
  }
  const ingredientIds = [...usage.keys()].sort();
  if (ingredientIds.length) await tx.$queryRaw`SELECT id FROM shared_inventory_ingredients WHERE workspace_id = ${workspaceId} AND id IN (${Prisma.join(ingredientIds.map((id) => Prisma.sql`${id}::uuid`))}) ORDER BY id FOR UPDATE`;
  for (const ingredientId of ingredientIds) {
    const amount = usage.get(ingredientId)!;
    if (amount.quantity.decimalPlaces() > 6) throw new SettlementError("precision", `La cantidad de ${amount.name} supera la precisión admitida.`);
    const updated = await tx.sharedInventoryIngredient.updateMany({ where: { id: ingredientId, unit: amount.unit, quantity: { gte: amount.quantity } }, data: { quantity: { decrement: amount.quantity }, version: { increment: 1 } } });
    if (!updated.count) throw new SettlementError("stock", `Stock insuficiente o unidad modificada: ${amount.name}.`);
  }
  await tx.$queryRaw`SELECT id FROM shared_catalog_products WHERE workspace_id = ${workspaceId} AND id IN (${Prisma.join(productIds.map((id) => Prisma.sql`${id}::uuid`))}) ORDER BY id FOR UPDATE`;
  for (const productId of productIds) {
    const count = table.items.filter((item) => item.productId === productId).reduce((sum, item) => sum + item.quantity, 0);
    const stock = await tx.sharedProductStock.findUnique({ where: { workspaceId_productId: { workspaceId, productId } } });
    if (!stock?.enabled) continue;
    if (stock.quantity < count) throw new SettlementError("stock", "No hay suficiente stock del producto.");
    const balance = stock.quantity - count;
    await tx.sharedProductStock.update({ where: { workspaceId_productId: { workspaceId, productId } }, data: { quantity: balance, version: { increment: 1 } } });
    await tx.sharedProductStockMovement.create({ data: { workspaceId, id: randomUUID(), payloadHash: hash, productId, kind: "salida", amount: count, balance, note: `Venta ${input.id}` } });
  }
  const subtotal = table.items.reduce((sum, item) => sum + BigInt(item.quantity) * BigInt(item.unitPrice - item.unitDiscount), 0n);
  const discount = BigInt(table.discount);
  if (discount > subtotal) throw new SettlementError("invalid", "El descuento supera el subtotal.");
  const sector = await tx.sharedFloorSector.findUniqueOrThrow({ where: { id: table.sectorId }, select: { name: true } });
  const operator = table.operatorId ? await tx.sharedEmployee.findUnique({ where: { id: table.operatorId }, select: { name: true } }) : null;
  const items = table.items.map((item) => ({ productId: item.productId, name: item.product.name, category: item.product.category.name, quantity: item.quantity, unitPrice: item.unitPrice, unitDiscount: item.unitDiscount, note: item.note }));
  const sale = await tx.sharedSale.create({ data: { workspaceId, id: input.id, tableId: table.id, tableName: `${sector.name} · Mesa ${table.number}`, payloadHash: hash, guests: table.guests, subtotal, discount, total: subtotal - discount, payment: input.payment, cashShiftId, operatorId: table.operatorId, operatorName: operator?.name ?? null, items, ...(occurredAt ? { createdAt: new Date(occurredAt) } : {}) } });
  if (ingredientIds.length) await tx.sharedIngredientSaleMovement.createMany({ data: ingredientIds.map((ingredientId) => ({ workspaceId, saleId: sale.id, ingredientId, quantity: usage.get(ingredientId)!.quantity, unit: usage.get(ingredientId)!.unit })) });
  await tx.sharedSettlementAttempt.update({ where: { workspaceId_id: { workspaceId, id: input.id } }, data: { status: "completed" } });
  await tx.sharedCashShift.update({ where: { workspaceId_id: { workspaceId, id: cashShiftId } }, data: { version: { increment: 1 } } });
  await tx.sharedDiningTableItem.deleteMany({ where: { tableId: table.id } });
  await tx.sharedDiningTable.update({ where: { id: table.id }, data: { guests: 0, billRequested: false, discount: 0, operatorId: null, version: { increment: 1 } } });
  return { saleId: sale.id, total: sale.total.toString(), replayed: false };
}

export async function reconcileSharedSettlement(db: typeof centralDb, userId: string, workspaceId: string, id: string, tableId: string) {
  if (!validId(id) || !validId(tableId)) throw new SettlementError("invalid", "Los datos del cobro no son válidos.");
  return withSharedWorkspace(db, userId, workspaceId, ["owner"], async (tx) => {
    if (!await tx.sharedOperationsImport.findUnique({ where: { workspaceId } })) throw new SettlementError("invalid", "La migración del POS todavía no está completa.");
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`settlement:${workspaceId}:${id}`}, 0))`;
    await tx.$executeRaw`INSERT INTO shared_settlement_attempts (workspace_id, id, table_id, status) VALUES (${workspaceId}, ${id}::uuid, ${tableId}::uuid, 'pending') ON CONFLICT (workspace_id, id) DO NOTHING`;
    const [attempt] = await tx.$queryRaw<Array<{ table_id: string; status: string }>>`SELECT table_id, status FROM shared_settlement_attempts WHERE workspace_id = ${workspaceId} AND id = ${id}::uuid FOR UPDATE`;
    if (attempt.table_id !== tableId) throw new SettlementError("idempotency", "El identificador corresponde a otra mesa.");
    const sale = await tx.sharedSale.findUnique({ where: { workspaceId_id: { workspaceId, id } } });
    if (sale) {
      if (sale.tableId !== tableId) throw new SettlementError("idempotency", "El identificador corresponde a otra mesa.");
      if (attempt.status !== "completed") await tx.sharedSettlementAttempt.update({ where: { workspaceId_id: { workspaceId, id } }, data: { status: "completed" } });
      return { status: "completed" as const, total: sale.total.toString() };
    }
    if (attempt.status === "completed") throw new SettlementError("idempotency", "El cobro registrado no está disponible.");
    if (attempt.status !== "cancelled") await tx.sharedSettlementAttempt.update({ where: { workspaceId_id: { workspaceId, id } }, data: { status: "cancelled" } });
    return { status: "cancelled" as const };
  });
}
