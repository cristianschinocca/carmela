import { createHash } from "node:crypto";
import { centralDb } from "@mistro/db/central";
import { Prisma } from "@mistro/db/tenant";
import { withSharedWorkspace } from "../db/sharedWorkspace.js";
import { FloorConflict, type FloorChange } from "./floorSync.js";

export async function readSharedFloor(db: typeof centralDb, userId: string, workspaceId: string) {
  return withSharedWorkspace(db, userId, workspaceId, ["owner"], async (tx) => {
    if (!await tx.sharedFloorImport.findUnique({ where: { workspaceId } })) throw new FloorConflict("El plano todavía no fue copiado a la base compartida.");
    const revision = await tx.sharedFloorRevision.findUnique({ where: { workspaceId } });
    const sectors = await tx.sharedFloorSector.findMany({ orderBy: { position: "asc" }, include: { tables: { orderBy: [{ slot: "asc" }, { number: "asc" }], include: { items: { select: { id: true }, take: 1 } } } } });
    if (sectors.some((sector) => !sector.clientKey || !sector.config || sector.tables.some((table) => !table.clientKey))) throw new FloorConflict("Hay mesas del servidor que requieren migración antes de usar este plano.");
    return { version: revision?.version ?? 0, initialized: sectors.length > 0, sectors: sectors.map((sector) => sector.config), tables: sectors.flatMap((sector) => sector.tables.filter((table) => sector.kind !== "counter" || table.items.length > 0 || table.guests > 0 || table.billRequested).map((table) => ({ id: table.clientKey, area: sector.clientKey, name: table.name, x: table.x, y: table.y, slot: table.slot, hasAccount: table.items.length > 0 || (sector.kind === "counter" && (table.guests > 0 || table.billRequested)) }))) };
  }, "RepeatableRead");
}

export async function saveSharedFloor(db: typeof centralDb, userId: string, workspaceId: string, input: FloorChange) {
  const hash = createHash("sha256").update(JSON.stringify(input)).digest("hex");
  return withSharedWorkspace(db, userId, workspaceId, ["owner"], async (tx) => {
    if (!await tx.sharedFloorImport.findUnique({ where: { workspaceId } })) throw new FloorConflict("El plano todavía no fue copiado a la base compartida.");
    await tx.$executeRaw`INSERT INTO shared_floor_revisions (workspace_id, version) VALUES (${workspaceId}, 0) ON CONFLICT (workspace_id) DO NOTHING`;
    await tx.$queryRaw`SELECT workspace_id FROM shared_floor_revisions WHERE workspace_id = ${workspaceId} FOR UPDATE`;
    const previous = await tx.sharedFloorOperation.findUnique({ where: { workspaceId_id: { workspaceId, id: input.id } } });
    if (previous) { if (previous.payloadHash !== hash) throw new FloorConflict("La operación corresponde a otros datos."); return { version: previous.resultVersion, replayed: true }; }
    const revision = await tx.sharedFloorRevision.findUniqueOrThrow({ where: { workspaceId } });
    if (revision.version !== input.expectedVersion) throw new FloorConflict("El plano cambió en otra terminal. Actualizá antes de guardar.");
    await tx.$queryRaw`SELECT id FROM shared_dining_tables WHERE workspace_id = ${workspaceId} ORDER BY id FOR UPDATE`;
    const existing = await tx.sharedFloorSector.findMany({ include: { tables: { include: { items: { select: { id: true }, take: 1 } } } } });
    if (existing.some((s) => !s.clientKey || !s.config || s.tables.some((t) => !t.clientKey))) throw new FloorConflict("Hay mesas del servidor que requieren migración antes de guardar el plano.");
    const counter = existing.find((s) => s.clientKey === "counter");
    if (counter?.tables.length && !input.sectors.some((sector) => sector.id === "counter")) throw new FloorConflict("No se puede eliminar el mostrador con cuentas registradas.");
    const allTables = existing.filter((s) => s.clientKey !== "counter").flatMap((s) => s.tables);
    const removed = allTables.filter((t) => !input.tables.some((entry) => entry.id === t.clientKey));
    if (removed.some((t) => t.items.length || t.guests > 0 || t.billRequested)) throw new FloorConflict("No se puede eliminar una mesa con cuenta abierta.");
    for (const table of removed) await tx.sharedDiningTable.delete({ where: { id: table.id } });
    for (const table of allTables.filter((t) => !removed.includes(t))) {
      const next = input.tables.find((t) => t.id === table.clientKey)!;
      if ((table.items.length || table.guests > 0 || table.billRequested) && existing.find((s) => s.id === table.sectorId)?.clientKey !== next.area) throw new FloorConflict("No se puede mover de sector una mesa con cuenta abierta.");
    }
    const renumbered = allTables.filter((table) => {
      const next = input.tables.find((entry) => entry.id === table.clientKey);
      return next && (table.number !== next.number || existing.find((sector) => sector.id === table.sectorId)?.clientKey !== next.area);
    });
    for (const [index, table] of renumbered.entries()) await tx.sharedDiningTable.update({ where: { id: table.id }, data: { number: 1000000000 + index } });
    const sectorIds = new Map<string, string>();
    for (const [position, sector] of input.sectors.entries()) {
      const old = existing.find((s) => s.clientKey === sector.id);
      const data = { name: sector.label, description: sector.description, kind: sector.id === "counter" ? "counter" : "tables", position, layout: sector.layout ?? Prisma.DbNull, config: sector as Prisma.InputJsonValue };
      const saved = old ? await tx.sharedFloorSector.update({ where: { id: old.id }, data: { ...data, version: { increment: 1 } } }) : await tx.sharedFloorSector.create({ data: { ...data, workspaceId, clientKey: sector.id } });
      sectorIds.set(sector.id, saved.id);
    }
    for (const table of input.tables) {
      const old = allTables.find((t) => t.clientKey === table.id);
      const data = { name: table.name, sectorId: sectorIds.get(table.area)!, number: table.number, x: table.x, y: table.y, slot: table.slot };
      if (old) {
        if (old.name !== data.name || old.sectorId !== data.sectorId || old.number !== data.number || old.x !== data.x || old.y !== data.y || old.slot !== data.slot)
          await tx.sharedDiningTable.update({ where: { id: old.id }, data: { ...data, version: { increment: 1 } } });
      } else await tx.sharedDiningTable.create({ data: { ...data, workspaceId, clientKey: table.id } });
    }
    for (const sector of existing.filter((s) => !sectorIds.has(s.clientKey!))) await tx.sharedFloorSector.delete({ where: { id: sector.id } });
    const result = await tx.sharedFloorRevision.update({ where: { workspaceId }, data: { version: { increment: 1 } } });
    await tx.sharedFloorOperation.create({ data: { workspaceId, id: input.id, payloadHash: hash, resultVersion: result.version } });
    return { version: result.version, replayed: false };
  });
}
