import { createHash, timingSafeEqual } from "node:crypto";
import { centralDb } from "@mistro/db/central";
import { Prisma } from "@mistro/db/tenant";
import { withSharedWorkspace } from "../db/sharedWorkspace.js";
import { parseTerminal } from "../offline/terminal.js";
import { verifySharedEmployeeCode } from "../team/sharedVerify.js";
import { AccountError, parseAccountChange, type AccountChange } from "./account.js";
import { parseRecipeVersions } from "./offlineSettlement.js";
import { parseSettlement, type Settlement } from "./settlement.js";
import { saveSharedAccountInTransaction } from "./sharedAccount.js";
import { serializationConflict, settleSharedInTransaction } from "./sharedSettlement.js";

type RecipeVersions = NonNullable<ReturnType<typeof parseRecipeVersions>>;
export class OfflineTerminalError extends Error {}

/** La cuenta, la venta y sus efectos se confirman o revierten en conjunto. */
export async function settleSharedOfflineWithPin(db: typeof centralDb, userId: string, workspaceId: string, account: AccountChange, settlement: Settlement, versions: RecipeVersions, occurredAt: string, terminal: { deviceId: string; token: string }, pin: string) {
  if (!parseAccountChange(account) || !parseSettlement(settlement) || !parseRecipeVersions(versions) || !account.items.length || !account.operatorId || account.tableId !== settlement.tableId || settlement.expectedVersion !== account.expectedVersion + 1 || !settlement.expectedShiftId) throw new AccountError("version", "Los datos de la cuenta y del cobro no coinciden.");
  const identity = parseTerminal(terminal);
  if (!identity) throw new OfflineTerminalError("La terminal no es válida.");
  const time = Date.parse(occurredAt);
  if (!Number.isFinite(time) || new Date(time).toISOString() !== occurredAt || time > Date.now() + 300_000) throw new AccountError("clock", "La fecha del cobro no es válida. Revisá el reloj del dispositivo.");
  const verification = await verifySharedEmployeeCode(db, userId, workspaceId, account.operatorId, pin);
  if (verification.status !== "valid") return { status: verification.status };
  for (let attempt = 0; ; attempt++) {
    try {
      const result = await withSharedWorkspace(db, userId, workspaceId, ["owner"], async (tx) => {
        if (!await tx.sharedFloorImport.findUnique({ where: { workspaceId } }) || !await tx.sharedInventoryImport.findUnique({ where: { workspaceId } }) || !await tx.sharedOperationsImport.findUnique({ where: { workspaceId } })) throw new AccountError("version", "La migración del POS todavía no está completa.");
        const terminals = await tx.$queryRaw<Array<{ device_id: string; token_hash: string }>>`SELECT device_id, token_hash FROM shared_offline_terminals WHERE workspace_id = ${workspaceId} FOR SHARE`;
        const stored = terminals[0];
        const actual = stored ? Buffer.from(stored.token_hash, "hex") : Buffer.alloc(0);
        const candidate = createHash("sha256").update(identity.token).digest();
        if (!stored || stored.device_id !== identity.deviceId || actual.length !== candidate.length || !timingSafeEqual(actual, candidate)) throw new OfflineTerminalError("Esta terminal no está autorizada para sincronizar cobros.");
        // Adquirir el bloqueo de cuenta primero evita invertir el orden frente al guardado en línea.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`account:${workspaceId}:${account.id}`}, 0))`;
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`settlement:${workspaceId}:${settlement.id}`}, 0))`;
        const shifts = await tx.$queryRaw<Array<{ id: string; opened_at: Date }>>`SELECT id, opened_at FROM shared_cash_shifts WHERE workspace_id = ${workspaceId} AND closed_at IS NULL FOR UPDATE`;
        const rows = await tx.$queryRaw<Array<{ operator_id: string | null }>>`SELECT operator_id FROM shared_dining_tables WHERE workspace_id = ${workspaceId} AND id = ${account.tableId}::uuid FOR UPDATE`;
        if (!rows.length) throw new AccountError("missing", "La mesa no existe.");
        const sale = await tx.sharedSale.findUnique({ where: { workspaceId_id: { workspaceId, id: settlement.id } }, select: { operatorId: true } });
        if (!sale && shifts[0]?.id === settlement.expectedShiftId && time < shifts[0].opened_at.getTime()) throw new AccountError("clock", "El cobro es anterior a la apertura de caja. Revisá el reloj del dispositivo.");
        if (sale && sale.operatorId !== account.operatorId) throw new AccountError("operator", "El responsable de la cuenta cambió.");
        if (!sale && rows[0].operator_id && rows[0].operator_id !== account.operatorId) {
          const existing = await tx.sharedDiningTable.findUniqueOrThrow({ where: { workspaceId_id: { workspaceId, id: account.tableId } }, select: { sector: { select: { kind: true } }, _count: { select: { items: true } } } });
          if (existing.sector.kind === "counter" || existing._count.items) throw new AccountError("operator", "El responsable de la cuenta cambió.");
        }
        const productIds = [...new Set(account.items.map((item) => item.productId))].sort();
        const expected = new Map(versions.map((entry) => [entry.productId, entry]));
        if (expected.size !== productIds.length || productIds.some((id) => !expected.has(id))) throw new AccountError("version", "Faltan versiones de recetas para verificar el cobro.");
        if (!sale) {
          await tx.$queryRaw`SELECT id FROM shared_inventory_recipes WHERE workspace_id = ${workspaceId} AND product_id IN (${Prisma.join(productIds.map((id) => Prisma.sql`${id}::uuid`))}) ORDER BY id FOR SHARE`;
          const recipes = await tx.sharedInventoryRecipe.findMany({ where: { productId: { in: productIds } }, select: { id: true, productId: true, version: true } });
          const current = new Map(recipes.map((entry) => [entry.productId, entry]));
          if (productIds.some((id) => (current.get(id)?.id ?? null) !== expected.get(id)!.recipeId || (current.get(id)?.version ?? null) !== expected.get(id)!.version)) throw new AccountError("recipe", "Una receta cambió desde la última conexión. Revisá la venta pendiente.");
        }
        await saveSharedAccountInTransaction(tx, workspaceId, account, verification.pinHash);
        return settleSharedInTransaction(tx, workspaceId, settlement, { operatorId: account.operatorId!, pinHash: verification.pinHash }, occurredAt);
      }, "Serializable", 15000);
      return { status: "completed" as const, ...result };
    } catch (error) {
      if (attempt >= 2 || !serializationConflict(error)) throw error;
    }
  }
}
