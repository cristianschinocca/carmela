import type { Prisma } from "@mistro/db/central";
import type { AccountChange } from "../pos/account.js";
import { commandDiff } from "./commandDiff.js";

/** Se ejecuta dentro de la transacción que guarda la mesa, después de comprobar idempotencia. */
export async function enqueueAccountChanges(tx: Prisma.TransactionClient, workspaceId: string, input: AccountChange): Promise<void> {
  const settings = await tx.sharedPrintSettings.findUnique({ where: { workspaceId }, select: { enabled: true } });
  if (!settings?.enabled) return;
  const prior = await tx.sharedDiningTableItem.findMany({ where: { workspaceId, tableId: input.tableId }, select: { productId: true, quantity: true, note: true } });
  const changes = commandDiff(prior, input.items);
  if (!changes.length) return;
  const table = await tx.sharedDiningTable.findUniqueOrThrow({ where: { workspaceId_id: { workspaceId, id: input.tableId } }, select: { name: true, number: true, sector: { select: { name: true } } } });
  const employee = await tx.sharedEmployee.findUniqueOrThrow({ where: { workspaceId_id: { workspaceId, id: input.operatorId! } }, select: { name: true } });
  const products = await tx.sharedCatalogProduct.findMany({ where: { workspaceId, id: { in: [...new Set(changes.map((change) => change.productId))] } }, select: { id: true, name: true } });
  const names = new Map(products.map((product) => [product.id, product.name]));
  if (changes.some((change) => !names.has(change.productId))) throw new Error("No se encontró un producto de la comanda.");
  await tx.sharedPrintJob.create({ data: { workspaceId, id: input.id, tableId: input.tableId, payload: { table: `${table.sector.name} · ${table.name || `Mesa ${table.number}`}`, operator: employee.name, changes: changes.map((change) => ({ ...change, name: names.get(change.productId)! })) } } });
}
