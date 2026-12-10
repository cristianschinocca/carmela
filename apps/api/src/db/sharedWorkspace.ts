import { centralDb, type Prisma } from "@mistro/db/central";

type Database = typeof centralDb;
type WorkspaceRole = "owner" | "manager" | "staff";
const isolationExpression = "(workspace_id = NULLIF(current_setting('mistro.workspace_id'::text, true), ''::text))";

export class SharedWorkspaceAccessError extends Error {}

/** El usuario procede de la sesión verificada; el contexto solo existe dentro de esta transacción. */
export async function withSharedWorkspace<T>(db: Database, userId: string, workspaceId: string, allowedRoles: readonly WorkspaceRole[], work: (tx: Prisma.TransactionClient, role: WorkspaceRole) => Promise<T>, isolationLevel?: "RepeatableRead" | "Serializable", timeout?: number): Promise<T> {
  return withWorkspace(db, userId, workspaceId, allowedRoles, work, false, false, undefined, isolationLevel, timeout);
}

/** Solo para preparar una cafetería pendiente; verifica también al superadministrador. */
export async function withPendingSharedWorkspace<T>(db: Database, adminId: string, ownerId: string, workspaceId: string, work: (tx: Prisma.TransactionClient) => Promise<T>, allowBannedOwner = false): Promise<T> {
  return withWorkspace(db, ownerId, workspaceId, ["owner"], work, true, allowBannedOwner, adminId, undefined, 15000);
}

async function withWorkspace<T>(db: Database, userId: string, workspaceId: string, allowedRoles: readonly WorkspaceRole[], work: (tx: Prisma.TransactionClient, role: WorkspaceRole) => Promise<T>, pending: boolean, allowBannedOwner: boolean, adminId?: string, isolationLevel?: "RepeatableRead" | "Serializable", timeout?: number): Promise<T> {
  return db.$transaction(async (tx) => {
    if (pending) {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`shared-provision:${workspaceId}`}, 0))`;
      const admins = await tx.$queryRaw<Array<{ role: string | null; banned: boolean | null }>>`SELECT role, banned FROM "user" WHERE id = ${adminId} FOR SHARE`;
      if (!admins[0] || admins[0].banned || !admins[0].role?.split(",").includes("admin")) throw new SharedWorkspaceAccessError("Acceso de administración denegado.");
    }
    const members = await tx.$queryRaw<Array<{ role: string; employee_id: string | null; unsafe_role: boolean; owns_catalog: boolean; catalog_count: number }>>`
      SELECT m.role, m.employee_id,
        EXISTS (SELECT 1 FROM pg_roles p WHERE (p.rolsuper OR p.rolbypassrls) AND pg_has_role(current_user, p.oid, 'MEMBER')) AS unsafe_role,
        EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = current_schema() AND c.relname IN ('shared_catalog_categories', 'shared_catalog_products', 'shared_catalog_imports', 'shared_suppliers', 'shared_ingredient_suppliers', 'shared_business_settings', 'shared_inventory_ingredients', 'shared_inventory_recipes', 'shared_inventory_recipe_lines', 'shared_product_stock', 'shared_product_stock_movements', 'shared_inventory_imports', 'shared_employees', 'shared_floor_sectors', 'shared_dining_tables', 'shared_dining_table_items', 'shared_floor_revisions', 'shared_floor_imports', 'shared_sales', 'shared_ingredient_sale_movements', 'shared_table_account_operations', 'shared_floor_operations', 'shared_account_batch_operations', 'shared_attendance_operations', 'shared_attendance_guards', 'shared_cash_shifts', 'shared_cash_movements', 'shared_cash_operations', 'shared_settlement_attempts', 'shared_offline_terminals', 'shared_operations_imports', 'shared_print_settings', 'shared_print_jobs')
            AND pg_has_role(current_user, c.relowner, 'MEMBER')) AS owns_catalog,
        (SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = current_schema() AND c.relname IN ('shared_catalog_categories', 'shared_catalog_products', 'shared_catalog_imports', 'shared_suppliers', 'shared_ingredient_suppliers', 'shared_business_settings', 'shared_inventory_ingredients', 'shared_inventory_recipes', 'shared_inventory_recipe_lines', 'shared_product_stock', 'shared_product_stock_movements', 'shared_inventory_imports', 'shared_employees', 'shared_floor_sectors', 'shared_dining_tables', 'shared_dining_table_items', 'shared_floor_revisions', 'shared_floor_imports', 'shared_sales', 'shared_ingredient_sale_movements', 'shared_table_account_operations', 'shared_floor_operations', 'shared_account_batch_operations', 'shared_attendance_operations', 'shared_attendance_guards', 'shared_cash_shifts', 'shared_cash_movements', 'shared_cash_operations', 'shared_settlement_attempts', 'shared_offline_terminals', 'shared_operations_imports', 'shared_print_settings', 'shared_print_jobs') AND c.relkind = 'r'
            AND c.relrowsecurity AND c.relforcerowsecurity
            AND EXISTS (SELECT 1 FROM pg_policy policy WHERE policy.polrelid = c.oid AND policy.polname = 'workspace_isolation'
              AND policy.polcmd = '*' AND policy.polpermissive AND policy.polroles = ARRAY[0::oid]
              AND pg_get_expr(policy.polqual, policy.polrelid) = ${isolationExpression}
              AND pg_get_expr(policy.polwithcheck, policy.polrelid) = ${isolationExpression})
            AND NOT EXISTS (SELECT 1 FROM pg_policy policy WHERE policy.polrelid = c.oid AND policy.polname <> 'workspace_isolation')) AS catalog_count
      FROM workspace_memberships m
      JOIN workspaces w ON w.id = m.workspace_id
      JOIN "user" u ON u.id = m.user_id
      WHERE m.user_id = ${userId} AND m.workspace_id = ${workspaceId}
        AND w.status = ${pending ? "pending" : "active"} AND (${allowBannedOwner} OR u.banned IS NOT TRUE)
      FOR SHARE OF m, w, u`;
    const member = members[0];
    if (!member || !allowedRoles.includes(member.role as WorkspaceRole)) throw new SharedWorkspaceAccessError("Acceso a cafetería denegado.");
    if (member.unsafe_role || member.owns_catalog || member.catalog_count !== 33) throw new SharedWorkspaceAccessError("La base compartida no está configurada con el aislamiento requerido.");
    await tx.$queryRaw`SELECT set_config('mistro.workspace_id', ${workspaceId}, true)`;
    if (member.role !== "owner") {
      if (!member.employee_id) throw new SharedWorkspaceAccessError("La cuenta no está vinculada a un empleado.");
      const [employee] = await tx.$queryRaw<Array<{ role: string; active: boolean; deleted_at: Date | null }>>`SELECT role, active, deleted_at FROM shared_employees WHERE workspace_id = ${workspaceId} AND id = ${member.employee_id}::uuid FOR SHARE`;
      if (!employee?.active || employee.deleted_at || (member.role === "staff" && employee.role !== "Cajero") || (member.role === "manager" && employee.role !== "Encargado")) {
        throw new SharedWorkspaceAccessError("La cuenta no tiene un empleado activo con el rol requerido.");
      }
    }
    return work(tx, member.role as WorkspaceRole);
  }, isolationLevel || timeout ? { ...(isolationLevel ? { isolationLevel } : {}), ...(timeout ? { timeout } : {}) } : undefined);
}
