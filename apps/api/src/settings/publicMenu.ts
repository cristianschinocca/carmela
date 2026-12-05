import { Router } from "express";
import { centralDb } from "@mistro/db/central";

// La marca se resuelve en el servidor y el contexto RLS dura solo la transacción.
export async function readPublicMenu(workspaceId: string) {
  return centralDb.$transaction(async tx => {
    const workspace = await tx.workspace.findFirst({ where: { id: workspaceId, status: "active", storageMode: "shared" }, select: { id: true, name: true } });
    if (!workspace) return null;
    const [role] = await tx.$queryRaw<Array<{ unsafe: boolean; protected_count: number }>>`
      SELECT EXISTS (SELECT 1 FROM pg_roles p WHERE (p.rolsuper OR p.rolbypassrls) AND pg_has_role(current_user, p.oid, 'MEMBER'))
        OR EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = current_schema() AND c.relname IN ('shared_business_settings', 'shared_catalog_categories', 'shared_catalog_products')
          AND pg_has_role(current_user, c.relowner, 'MEMBER')) AS unsafe,
        (SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = current_schema() AND c.relname IN ('shared_business_settings', 'shared_catalog_categories', 'shared_catalog_products')
          AND c.relkind = 'r' AND c.relrowsecurity AND c.relforcerowsecurity
          AND EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = c.oid AND p.polname = 'workspace_isolation')) AS protected_count`;
    if (!role || role.unsafe || role.protected_count !== 3) throw new Error("La base no tiene el aislamiento requerido para el menú público.");
    await tx.$queryRaw`SELECT set_config('mistro.workspace_id', ${workspace.id}, true)`;
    const [settings, categories, products] = await Promise.all([
      tx.sharedBusinessSettings.findUnique({ where: { workspaceId }, select: { name: true, address: true, hours: true, instagram: true } }),
      tx.sharedCatalogCategory.findMany({ where: { workspaceId }, orderBy: [{ position: "asc" }, { id: "asc" }], select: { id: true, name: true } }),
      tx.sharedCatalogProduct.findMany({ where: { workspaceId, available: true, onlineVisible: true }, orderBy: [{ position: "asc" }, { id: "asc" }], take: 1001, select: { id: true, categoryId: true, name: true, description: true, price: true, image: true } }),
    ]);
    if (products.length > 1000) throw new Error("El catálogo público excede el límite permitido.");
    const visibleCategories = new Set(products.map(product => product.categoryId));
    return { business: settings ?? { name: workspace.name, address: "", hours: "", instagram: "" }, categories: categories.filter(category => visibleCategories.has(category.id)), products };
  }, { isolationLevel: "RepeatableRead" });
}

export function publicMenuRoutes(load = readPublicMenu) {
  const routes = Router();
  routes.get("/:workspaceId", async (req, res, next) => {
    const id = req.params.workspaceId;
    if (!/^[a-z][a-z0-9-]{1,62}$/.test(id)) return res.sendStatus(404);
    try {
      const menu = await load(id);
      if (!menu) return res.sendStatus(404);
      res.set("Cache-Control", "public, max-age=0, must-revalidate");
      return res.json(menu);
    } catch (error) { return next(error); }
  });
  return routes;
}
