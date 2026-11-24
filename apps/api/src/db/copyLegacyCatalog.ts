import { centralDb } from "@mistro/db/central";
import { tenantDatabase } from "@mistro/db/tenant";
import { withSharedWorkspace } from "./sharedWorkspace.js";
import { legacyCatalogSnapshot } from "./legacyCatalogSnapshot.js";

export class CatalogCopyError extends Error {}

/** Copia interna: no activa el catálogo compartido ni modifica el catálogo operativo. */
export async function copyLegacyCatalog(db: typeof centralDb, source: ReturnType<typeof tenantDatabase>, userId: string, workspaceId: string, verifyOnly = false) {
  return source.$transaction(async (legacy) => {
    // Evita que una edición concurrente produzca una copia parcial durante la lectura.
    await legacy.$executeRaw`LOCK TABLE "workspace_identity", "catalog_categories", "catalog_products" IN SHARE MODE`;
    const identity = await legacy.workspaceIdentity.findUnique({ where: { id: "workspace" } });
    if (identity?.workspaceId !== workspaceId) throw new CatalogCopyError("La base de origen no corresponde a esta cafetería.");

    const categories = await legacy.catalogCategory.findMany({ orderBy: { id: "asc" } });
    const products = await legacy.catalogProduct.findMany({ orderBy: { id: "asc" } });
    const { nextLegacyId, sourceHash } = await legacyCatalogSnapshot(legacy, workspaceId, categories, products);

    return withSharedWorkspace(db, userId, workspaceId, ["owner"], async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`catalog-import:${workspaceId}`}, 0))`;
      const previous = await tx.sharedCatalogImport.findUnique({ where: { workspaceId } });
      if (previous) {
        if (previous.sourceHash !== sourceHash) throw new CatalogCopyError("El catálogo de origen cambió después de la copia; requiere revisión.");
        return { copied: false, categoryCount: previous.categoryCount, productCount: previous.productCount };
      }
      if (verifyOnly) throw new CatalogCopyError("El catálogo todavía no fue copiado.");
      const [categoryCount, productCount] = await Promise.all([tx.sharedCatalogCategory.count(), tx.sharedCatalogProduct.count()]);
      if (categoryCount || productCount) throw new CatalogCopyError("El catálogo de destino no está vacío; no se sobrescribieron datos.");

      await tx.sharedCatalogCategory.createMany({ data: categories.map((category) => ({ ...category, workspaceId })) });
      await tx.sharedCatalogProduct.createMany({ data: products.map((product) => ({ ...product, workspaceId })) });
      await tx.sharedCatalogImport.create({ data: { workspaceId, sourceHash, categoryCount: categories.length, productCount: products.length, nextLegacyId } });
      return { copied: true, categoryCount: categories.length, productCount: products.length };
    });
  }, { isolationLevel: "RepeatableRead", timeout: 30000 });
}
