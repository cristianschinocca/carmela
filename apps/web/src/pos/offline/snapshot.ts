import type { CatalogProduct } from "../../features/catalog/catalogClient";
import type { FloorRequest, RemoteFloor } from "../floorClient";
import type { ServerAccount, ServerEmployee, OfflineInventory } from "../serverAccountClient";
import { openDatabase } from "./accountJournal";

export type Snapshot = { floor: RemoteFloor; accounts: ServerAccount[]; products: CatalogProduct[]; employees: ServerEmployee[]; inventory?: OfflineInventory | null; savedAt: number; offlineSequence?: number; reconciliationRequired?: boolean };
const keyFor = (userId: string, workspace: string) => JSON.stringify([userId, workspace]);

// Las respuestas de la API pueden incorporar campos; la copia solo necesita estos datos del equipo y las cuentas.
function safeSnapshot(snapshot: Snapshot): Snapshot {
  return {
    floor: snapshot.floor, products: snapshot.products, inventory: snapshot.inventory, savedAt: snapshot.savedAt,
    ...(snapshot.offlineSequence === undefined ? {} : { offlineSequence: snapshot.offlineSequence }),
    ...(snapshot.reconciliationRequired === undefined ? {} : { reconciliationRequired: snapshot.reconciliationRequired }),
    employees: snapshot.employees.map(({ id, legacyId, name, role, clockedIn }) => ({ id, legacyId, name, role, ...(clockedIn === undefined ? {} : { clockedIn }) })),
    accounts: snapshot.accounts.map(({ id, clientKey, version, guests, discount, billRequested, operator, items }) => ({
      id, clientKey, version, guests, discount, billRequested,
      operator: operator && { id: operator.id, legacyId: operator.legacyId, name: operator.name, active: operator.active },
      items: items.map(({ id: lineId, productId, productLegacyId, quantity, unitPrice, unitDiscount, note }) => ({ id: lineId, productId, productLegacyId, quantity, unitPrice, unitDiscount, note })),
    })),
  };
}
async function access(userId: string, workspace: string, value?: Snapshot): Promise<Snapshot | null> {
  const db = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(value ? ["snapshots", "offline-sales"] : ["snapshots"], value ? "readwrite" : "readonly");
      const store = tx.objectStore("snapshots");
      let result: Snapshot | null = null;
      let reason: Error | null = null;
      if (value) {
        const pending = tx.objectStore("offline-sales").getAll();
        pending.onsuccess = () => {
          if ((pending.result as { userId: string; workspace: string }[]).some((sale) => sale.userId === userId && sale.workspace === workspace)) { reason = new Error("Hay cobros pendientes; la copia local no se reemplazó."); tx.abort(); return; }
          store.put(safeSnapshot(value), keyFor(userId, workspace));
        };
      }
      else {
        const request = store.get(keyFor(userId, workspace));
        request.onsuccess = () => { result = (request.result as Snapshot | undefined) ?? null; };
      }
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(reason ?? tx.error ?? new Error("No se pudo acceder a la copia local."));
    });
  } finally { db.close(); }
}
export const posSnapshot = {
  save: (userId: string, workspace: string, snapshot: Snapshot) => access(userId, workspace, snapshot),
  load: (userId: string, workspace: string) => access(userId, workspace),
  invalidateCash: async (workspace: string, shiftId: string) => {
    const db = await openDatabase();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction("snapshots", "readwrite");
        const cursor = tx.objectStore("snapshots").openCursor();
        cursor.onsuccess = () => {
          const item = cursor.result;
          if (!item) return;
          const key: unknown = typeof item.key === "string" ? JSON.parse(item.key) : null;
          const snapshot = item.value as Snapshot;
          if (Array.isArray(key) && key[1] === workspace && snapshot.inventory?.cash?.id === shiftId) item.update({ ...snapshot, inventory: { ...snapshot.inventory, cash: null } });
          item.continue();
        };
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error ?? new Error("No se pudo actualizar la caja de la copia sin conexión. Reintentá la confirmación."));
      });
    } finally { db.close(); }
  },
  updateFloor: async (userId: string, workspace: string, plan: FloorRequest, version: number) => {
    const db = await openDatabase();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(["snapshots", "offline-sales"], "readwrite");
        const store = tx.objectStore("snapshots");
        const request = store.get(keyFor(userId, workspace));
        const pending = tx.objectStore("offline-sales").getAll();
        let reason: Error | null = null;
        pending.onsuccess = () => {
          if ((pending.result as { userId: string; workspace: string }[]).some((sale) => sale.userId === userId && sale.workspace === workspace)) {
            reason = new Error("Hay cobros pendientes en esta terminal."); tx.abort(); return;
          }
          const snapshot = request.result as Snapshot | undefined;
          if (!snapshot) return;
          const changes = new Map(plan.tables.map((table) => [table.id, table]));
          if (snapshot.floor.version !== plan.expectedVersion || snapshot.floor.tables.length !== changes.size || snapshot.floor.tables.some((table) => !changes.has(table.id))) {
            reason = new Error("La copia sin conexión necesita actualizarse."); tx.abort(); return;
          }
          store.put({ ...snapshot, floor: { ...snapshot.floor, version, sectors: plan.sectors, tables: snapshot.floor.tables.map((table) => ({ ...table, ...changes.get(table.id) })) } }, keyFor(userId, workspace));
        };
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(reason ?? tx.error ?? new Error("No se pudo actualizar la copia local."));
      });
    } finally { db.close(); }
  },
};
