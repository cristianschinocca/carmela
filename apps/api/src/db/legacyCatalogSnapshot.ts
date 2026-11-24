import { createHash } from "node:crypto";
import type { Prisma } from "@mistro/db/tenant";

/** La secuencia forma parte de la huella: los IDs eliminados tampoco deben reutilizarse. */
export async function legacyCatalogSnapshot(tx: Prisma.TransactionClient, workspaceId: string, categories: unknown[], products: Array<{ legacyId: bigint }>) {
  const [sequence] = await tx.$queryRaw<Array<{ last_value: bigint; is_called: boolean }>>`SELECT last_value, is_called FROM catalog_product_legacy_id_seq`;
  const nextLegacyId = products.reduce((next, product) => product.legacyId >= next ? product.legacyId + 1n : next, sequence.is_called ? sequence.last_value + 1n : sequence.last_value);
  if (nextLegacyId > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error("La secuencia de productos supera los identificadores compatibles.");
  const json = JSON.stringify({ workspaceId, categories, products, nextLegacyId }, (_, value: unknown) => typeof value === "bigint" ? value.toString() : value);
  return { nextLegacyId, sourceHash: createHash("sha256").update(json).digest("hex") };
}
