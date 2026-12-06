import { createHash } from "node:crypto";
import { centralDb } from "@mistro/db/central";
import { withSharedWorkspace } from "../db/sharedWorkspace.js";
import { StockConflict, type StockChange } from "./productStock.js";

export async function applySharedProductStockChange(db: typeof centralDb, userId: string, workspaceId: string, input: StockChange) {
  const hash = createHash("sha256").update(JSON.stringify(input)).digest("hex");
  return withSharedWorkspace(db, userId, workspaceId, ["owner", "manager", "staff"], async (tx) => {
    if (!await tx.sharedInventoryImport.findUnique({ where: { workspaceId } })) throw new StockConflict("missing");
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`stock:${workspaceId}:${input.id}`}, 0))`;
    const previous = await tx.sharedProductStockMovement.findFirst({ where: { workspaceId, id: input.id } });
    if (previous) {
      if (previous.payloadHash !== hash) throw new StockConflict("idempotency");
      return { balance: previous.balance, replayed: true };
    }
    const rows = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM shared_catalog_products WHERE workspace_id = ${workspaceId} AND id = ${input.productId}::uuid FOR UPDATE`;
    if (!rows.length) throw new StockConflict("missing");
    const key = { workspaceId, productId: input.productId };
    const stock = await tx.sharedProductStock.findUnique({ where: { workspaceId_productId: key } });
    if ((stock?.version ?? 0) !== input.expectedVersion) throw new StockConflict("version");
    const current = stock?.quantity ?? 0;
    const next = input.kind === "ajuste" ? input.amount : input.kind === "entrada" ? current + input.amount : current - input.amount;
    if (!Number.isSafeInteger(next) || next < 0 || next > 2147483647) throw new StockConflict("negative");
    await tx.sharedProductStock.upsert({ where: { workspaceId_productId: key }, create: { ...key, quantity: next, minimum: input.minimum, enabled: input.enabled, version: 1 }, update: { quantity: next, minimum: input.minimum, enabled: input.enabled, version: { increment: 1 } } });
    await tx.sharedProductStockMovement.create({ data: { workspaceId, id: input.id, payloadHash: hash, productId: input.productId, kind: input.kind, amount: input.amount, balance: next, note: input.note } });
    return { balance: next, replayed: false };
  });
}
