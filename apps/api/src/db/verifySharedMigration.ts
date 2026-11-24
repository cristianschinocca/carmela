import { centralDb } from "@mistro/db/central";
import { tenantDatabase } from "@mistro/db/tenant";
import { copyLegacyCatalog } from "./copyLegacyCatalog.js";
import { copyLegacyInventory } from "./copyLegacyInventory.js";
import { copyLegacyFloor } from "./copyLegacyFloor.js";
import { copyLegacyOperations } from "./copyLegacyOperations.js";

/** Solo verifica; para una comprobación consistente deben detenerse las escrituras en ambas bases. */
export async function verifySharedMigration(db: typeof centralDb, source: ReturnType<typeof tenantDatabase>, userId: string, workspaceId: string) {
  const catalog = await copyLegacyCatalog(db, source, userId, workspaceId, true);
  const inventory = await copyLegacyInventory(db, source, userId, workspaceId, true);
  const floor = await copyLegacyFloor(db, source, userId, workspaceId, true);
  const operations = await copyLegacyOperations(db, source, userId, workspaceId, true);
  return { catalog, inventory, floor, operations };
}
