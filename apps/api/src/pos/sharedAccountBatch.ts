import { createHash } from "node:crypto";
import { centralDb } from "@mistro/db/central";
import { Prisma } from "@mistro/db/tenant";
import { withSharedWorkspace } from "../db/sharedWorkspace.js";
import { AccountError } from "./account.js";
import type { AccountBatch } from "./accountBatch.js";

/** Traslada artículos entre dos cuentas de una misma cafetería, de forma atómica. */
export async function saveSharedAccountBatch(db: typeof centralDb, userId: string, workspaceId: string, input: AccountBatch) {
  const hash = createHash("sha256").update(JSON.stringify(input)).digest("hex");
  return withSharedWorkspace(db, userId, workspaceId, ["owner"], async (tx) => {
    if (!await tx.sharedFloorImport.findUnique({ where: { workspaceId } })) throw new AccountError("missing", "El plano todavía no fue copiado.");
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`account-batch:${workspaceId}:${input.id}`}, 0))`;
    const previous = await tx.sharedAccountBatchOperation.findUnique({ where: { workspaceId_id: { workspaceId, id: input.id } } });
    if (previous) {
      if (previous.payloadHash !== hash) throw new AccountError("idempotency", "La operación ya corresponde a otros datos.");
      return { versions: previous.versions as Record<string, number>, replayed: true };
    }
    const ids = input.accounts.map((account) => account.tableId).sort();
    const tables = await tx.$queryRaw<Array<{ id: string; version: number; discount: number }>>`SELECT id, version, discount FROM shared_dining_tables WHERE workspace_id = ${workspaceId} AND id IN (${Prisma.join(ids.map((id) => Prisma.sql`${id}::uuid`))}) ORDER BY id FOR UPDATE`;
    if (tables.length !== ids.length) throw new AccountError("missing", "Una mesa ya no existe.");
    for (const account of input.accounts) if (tables.find((table) => table.id === account.tableId)?.version !== account.expectedVersion) throw new AccountError("version", "Una mesa cambió. Actualizá antes de trasladar la cuenta.");
    const operators = [...new Set(input.accounts.flatMap((account) => account.operatorId ? [account.operatorId] : []))].sort();
    if (operators.length) {
      await tx.$queryRaw`SELECT id FROM shared_employees WHERE workspace_id = ${workspaceId} AND id IN (${Prisma.join(operators.map((id) => Prisma.sql`${id}::uuid`))}) ORDER BY id FOR SHARE`;
      if (await tx.sharedEmployee.count({ where: { workspaceId, id: { in: operators }, active: true, deletedAt: null } }) !== operators.length) throw new AccountError("operator", "Un responsable ya no está disponible.");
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
