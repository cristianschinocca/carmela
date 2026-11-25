import { createHash } from "node:crypto";
import { centralDb } from "@mistro/db/central";
import { Prisma } from "@mistro/db/tenant";
import { withSharedWorkspace } from "../db/sharedWorkspace.js";
import { AccountError } from "./account.js";
import type { AccountBatch } from "./accountBatch.js";
import { createSharedCounterTable } from "./sharedCounter.js";
import { CounterError } from "./counter.js";

const cancelledHash = "cancelled";

export async function reconcileSharedAccountBatch(db: typeof centralDb, userId: string, workspaceId: string, id: string) {
  return withSharedWorkspace(db, userId, workspaceId, ["owner"], async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`account-batch:${workspaceId}:${id}`}, 0))`;
    const previous = await tx.sharedAccountBatchOperation.findUnique({ where: { workspaceId_id: { workspaceId, id } } });
    if (previous) return { status: previous.payloadHash === cancelledHash ? "cancelled" as const : "completed" as const };
    await tx.sharedAccountBatchOperation.create({ data: { workspaceId, id, payloadHash: cancelledHash, versions: {} } });
    return { status: "cancelled" as const };
  });
}

/** Traslada artículos entre dos cuentas de una misma cafetería, de forma atómica. */
export async function saveSharedAccountBatch(db: typeof centralDb, userId: string, workspaceId: string, input: AccountBatch, verified: ReadonlyMap<string, string>) {
  const hash = createHash("sha256").update(JSON.stringify(input)).digest("hex");
  return withSharedWorkspace(db, userId, workspaceId, ["owner"], async (tx) => {
    if (!await tx.sharedFloorImport.findUnique({ where: { workspaceId } })) throw new AccountError("missing", "El plano todavía no fue copiado.");
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`account-batch:${workspaceId}:${input.id}`}, 0))`;
    const previous = await tx.sharedAccountBatchOperation.findUnique({ where: { workspaceId_id: { workspaceId, id: input.id } } });
    if (previous && previous.payloadHash !== hash) throw new AccountError("idempotency", "La operación ya corresponde a otros datos.");
    if (input.newCounterId && !previous) {
      await tx.$executeRaw`INSERT INTO shared_floor_revisions (workspace_id, version) VALUES (${workspaceId}, 0) ON CONFLICT (workspace_id) DO NOTHING`;
      await tx.$queryRaw`SELECT workspace_id FROM shared_floor_revisions WHERE workspace_id = ${workspaceId} FOR UPDATE`;
      const sector = await tx.sharedFloorSector.findUnique({ where: { workspaceId_clientKey: { workspaceId, clientKey: "counter" } } });
      if (!sector) throw new CounterError("El plano no tiene un mostrador configurado.");
      if (await tx.sharedDiningTable.findUnique({ where: { workspaceId_id: { workspaceId, id: input.newCounterId } } })) throw new AccountError("idempotency", "La cuenta de mostrador ya existe.");
      await createSharedCounterTable(tx, workspaceId, sector.id, input.newCounterId, null, 0);
    }
    const ids = input.accounts.map((account) => account.tableId).sort();
    const tables = await tx.$queryRaw<Array<{ id: string; version: number; discount: number; operator_id: string | null }>>`SELECT id, version, discount, operator_id FROM shared_dining_tables WHERE workspace_id = ${workspaceId} AND id IN (${Prisma.join(ids.map((id) => Prisma.sql`${id}::uuid`))}) ORDER BY id FOR UPDATE`;
    if (tables.length !== ids.length) throw new AccountError("missing", "Una mesa ya no existe.");
    const operators = [...new Set([...tables.flatMap((table) => table.operator_id ? [table.operator_id] : []), ...input.accounts.flatMap((account) => account.operatorId ? [account.operatorId] : [])])].sort();
    if (!operators.length || operators.some((id) => !verified.has(id))) throw new AccountError("operator", "Verificá el código de cada responsable.");
    if (operators.length) {
      await tx.$queryRaw`SELECT id FROM shared_employees WHERE workspace_id = ${workspaceId} AND id IN (${Prisma.join(operators.map((id) => Prisma.sql`${id}::uuid`))}) ORDER BY id FOR SHARE`;
      const employees = await tx.sharedEmployee.findMany({ where: { workspaceId, id: { in: operators }, active: true, deletedAt: null }, select: { id: true, pinHash: true } });
      if (employees.length !== operators.length || employees.some((employee) => verified.get(employee.id) !== employee.pinHash)) throw new AccountError("operator", "Un responsable o su código cambió. Volvé a verificar.");
    }
    if (previous) return { versions: previous.versions as Record<string, number>, replayed: true };
    for (const account of input.accounts) {
      if (tables.find((table) => table.id === account.tableId)?.version !== account.expectedVersion) throw new AccountError("version", "Una mesa cambió. Actualizá antes de trasladar la cuenta.");
      if (account.items.length && !account.operatorId) throw new AccountError("operator", "Cada cuenta debe tener un responsable.");
    }
    const priorItems = await tx.sharedDiningTableItem.findMany({ where: { workspaceId, tableId: { in: ids } } });
    const totals = (lines: Array<{ productId: string; unitPrice: number; unitDiscount: number; quantity: number; note: string }>) => {
      const result = new Map<string, number>();
      for (const line of lines) {
        const key = JSON.stringify([line.productId, line.unitPrice, line.unitDiscount, line.note]);
        result.set(key, (result.get(key) ?? 0) + line.quantity);
      }
      return result;
    };
    const before = totals(priorItems), after = totals(input.accounts.flatMap((account) => account.items));
    if (before.size !== after.size || [...before].some(([key, count]) => after.get(key) !== count)) throw new AccountError("product", "El traslado debe conservar los productos, precios y aclaraciones.");
    if (tables.reduce((sum, table) => sum + table.discount, 0) !== input.accounts.reduce((sum, account) => sum + account.discount, 0)) throw new AccountError("product", "El traslado debe conservar los descuentos.");
    await tx.sharedDiningTableItem.deleteMany({ where: { workspaceId, tableId: { in: ids } } });
    const items = input.accounts.flatMap((account) => account.items.map((item) => ({ ...item, workspaceId, tableId: account.tableId })));
    if (items.length) await tx.sharedDiningTableItem.createMany({ data: items });
    const versions: Record<string, number> = {};
    for (const account of input.accounts) {
      const table = await tx.sharedDiningTable.update({ where: { workspaceId_id: { workspaceId, id: account.tableId } }, data: { guests: account.guests, billRequested: account.billRequested, discount: account.discount, ...(account.operatorId !== undefined ? { operatorId: account.operatorId } : {}), version: { increment: 1 } } });
      versions[table.id] = table.version;
    }
    await tx.sharedAccountBatchOperation.create({ data: { workspaceId, id: input.id, payloadHash: hash, versions } });
    return { versions, replayed: false };
  });
}
