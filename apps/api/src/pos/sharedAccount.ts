import { createHash } from "node:crypto";
import { centralDb, type Prisma } from "@mistro/db/central";
import { withSharedWorkspace } from "../db/sharedWorkspace.js";
import { AccountError, type AccountChange } from "./account.js";
import { enqueueAccountChanges } from "../printing/enqueueAccountChanges.js";

/** El hash debe proceder de una verificación de PIN del servidor, no de la solicitud. */
export async function saveSharedAccount(db: typeof centralDb, userId: string, workspaceId: string, input: AccountChange, verifiedPinHash: string) {
  return withSharedWorkspace(db, userId, workspaceId, ["owner"], (tx) => saveSharedAccountInTransaction(tx, workspaceId, input, verifiedPinHash));
}

export async function saveSharedAccountInTransaction(tx: Prisma.TransactionClient, workspaceId: string, input: AccountChange, verifiedPinHash: string) {
  if (!input.operatorId || !verifiedPinHash) throw new AccountError("operator", "Verificá el código del responsable.");
  const operatorId = input.operatorId;
  const hash = createHash("sha256").update(JSON.stringify(input)).digest("hex");
    if (!await tx.sharedFloorImport.findUnique({ where: { workspaceId } })) throw new AccountError("missing", "El plano todavía no fue copiado.");
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`account:${workspaceId}:${input.id}`}, 0))`;
    const previous = await tx.sharedTableAccountOperation.findUnique({ where: { workspaceId_id: { workspaceId, id: input.id } } });
    if (previous && previous.payloadHash !== hash) throw new AccountError("idempotency", "La operación ya corresponde a otros datos.");
    const tables = await tx.$queryRaw<Array<{ version: number; operator_id: string | null }>>`SELECT version, operator_id FROM shared_dining_tables WHERE workspace_id = ${workspaceId} AND id = ${input.tableId}::uuid FOR UPDATE`;
    if (!tables.length) throw new AccountError("missing", "La mesa no existe.");
    await tx.$queryRaw`SELECT id FROM shared_employees WHERE workspace_id = ${workspaceId} AND id = ${operatorId}::uuid FOR SHARE`;
    const operator = await tx.sharedEmployee.findFirst({ where: { id: operatorId, active: true, deletedAt: null }, select: { pinHash: true } });
    if (!operator || operator.pinHash !== verifiedPinHash) throw new AccountError("operator", "El responsable o su código cambió. Volvé a verificar.");
    if (previous) return { version: previous.resultVersion, replayed: true };
    if (tables[0].version !== input.expectedVersion) throw new AccountError("version", "La mesa cambió. Actualizá antes de guardar.");
    if (tables[0].operator_id && tables[0].operator_id !== operatorId) {
      const existing = await tx.sharedDiningTable.findUniqueOrThrow({ where: { workspaceId_id: { workspaceId, id: input.tableId } }, select: { sector: { select: { kind: true } }, _count: { select: { items: true } } } });
      if (existing.sector.kind === "counter" || existing._count.items) throw new AccountError("operator", "La cuenta tiene otro responsable.");
    }
    const productIds = [...new Set(input.items.map((item) => item.productId))];
    if (productIds.length && await tx.sharedCatalogProduct.count({ where: { id: { in: productIds } } }) !== productIds.length) throw new AccountError("product", "Un producto ya no existe en el catálogo.");
    await enqueueAccountChanges(tx, workspaceId, input);
    await tx.sharedDiningTableItem.deleteMany({ where: { tableId: input.tableId } });
    if (input.items.length) await tx.sharedDiningTableItem.createMany({ data: input.items.map((item) => ({ ...item, workspaceId, tableId: input.tableId })) });
    const table = await tx.sharedDiningTable.update({ where: { id: input.tableId }, data: { guests: input.items.length ? input.guests : 0, billRequested: input.items.length ? input.billRequested : false, discount: input.items.length ? input.discount : 0, operatorId: input.items.length ? operatorId : null, version: { increment: 1 } } });
    await tx.sharedTableAccountOperation.create({ data: { workspaceId, id: input.id, tableId: input.tableId, payloadHash: hash, resultVersion: table.version } });
    return { version: table.version, replayed: false };
}
