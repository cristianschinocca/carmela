import { centralDb } from "@mistro/db/central";
import { withSharedWorkspace } from "../db/sharedWorkspace.js";

/** Lectura de prueba: la operación del POS todavía utiliza la base anterior. */
export async function readSharedTables(db: typeof centralDb, userId: string, workspaceId: string) {
  return withSharedWorkspace(db, userId, workspaceId, ["owner"], async (tx) => {
    if (!await tx.sharedFloorImport.findUnique({ where: { workspaceId } })) throw new Error("El plano todavía no fue copiado a la base compartida.");
    const sectors = await tx.sharedFloorSector.findMany({
      orderBy: [{ position: "asc" }, { id: "asc" }],
      include: { tables: { orderBy: { number: "asc" }, include: { items: true } } },
    });
    return sectors.map(({ workspaceId: _workspaceId, tables, ...sector }) => ({
      ...sector,
      tables: tables.map(({ workspaceId: _tableWorkspaceId, items, ...table }) => ({
        ...table,
        items: items.map(({ workspaceId: _itemWorkspaceId, ...item }) => item),
      })),
    }));
  });
}
