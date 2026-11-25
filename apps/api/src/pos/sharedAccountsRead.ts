import { centralDb } from "@mistro/db/central";
import { withSharedWorkspace } from "../db/sharedWorkspace.js";

const legacyId = (value: bigint) => {
  const result = Number(value);
  if (!Number.isSafeInteger(result) || result < 1) throw new Error("El identificador excede el rango admitido por el POS.");
  return result;
};

export async function readSharedAccounts(db: typeof centralDb, userId: string, workspaceId: string) {
  return withSharedWorkspace(db, userId, workspaceId, ["owner"], async (tx) => {
    if (!await tx.sharedFloorImport.findUnique({ where: { workspaceId } })) throw new Error("El plano todavía no fue copiado.");
    const tables = await tx.sharedDiningTable.findMany({
      where: { clientKey: { not: null }, OR: [{ sector: { kind: { not: "counter" } } }, { guests: { gt: 0 } }, { billRequested: true }, { items: { some: {} } }] },
      orderBy: [{ sectorId: "asc" }, { number: "asc" }],
      select: { id: true, clientKey: true, version: true, guests: true, discount: true, billRequested: true, sector: { select: { kind: true } },
        operator: { select: { id: true, legacyId: true, name: true, active: true, deletedAt: true } },
        items: { select: { id: true, productId: true, quantity: true, unitPrice: true, unitDiscount: true, note: true, product: { select: { legacyId: true } } } } },
    });
    return tables.map(({ operator, items, sector, ...table }) => ({ ...table,
      ...(sector.kind !== "counter" && !items.length ? { guests: 0, discount: 0, billRequested: false } : {}),
      operator: operator && (sector.kind === "counter" || items.length > 0) ? { id: operator.id, legacyId: legacyId(operator.legacyId), name: operator.name, active: operator.active && !operator.deletedAt } : null,
      items: items.map(({ product, ...item }) => ({ ...item, productLegacyId: legacyId(product.legacyId) })),
    }));
  }, "RepeatableRead");
}
