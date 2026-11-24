import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { centralDb } from "@mistro/db/central";
import { SharedWorkspaceAccessError, withSharedWorkspace } from "../db/sharedWorkspace.js";
import { FloorConflict, parseFloor } from "./floorSync.js";
import { readSharedFloor, saveSharedFloor } from "./sharedFloorSync.js";

after(() => centralDb.$disconnect());

test("el plano compartido guarda posiciones con versiones y aislamiento", { skip: process.env.SHARED_POS_FLOOR_TEST !== "1" }, async () => {
  const a = <T>(work: Parameters<typeof withSharedWorkspace<T>>[4]) => withSharedWorkspace(centralDb, "pos-user-a", "pos-a", ["owner"], work);
  const b = <T>(work: Parameters<typeof withSharedWorkspace<T>>[4]) => withSharedWorkspace(centralDb, "pos-user-b", "pos-b", ["owner"], work);
  await assert.rejects(readSharedFloor(centralDb, "pos-user-a", "pos-a"), FloorConflict);
  for (const [workspaceId, run] of [["pos-a", a], ["pos-b", b]] as const) await run((tx) => tx.sharedFloorImport.create({ data: { workspaceId, sourceHash: "x".repeat(64) } }));
  const first = parseFloor({ id: randomUUID(), expectedVersion: 0, sectors: [{ id: "salon", label: "Salón", description: "Interior", limit: 60, columns: 9, start: 1, minHeight: 186 }], tables: [{ id: "mesa-1", area: "salon", name: "Mesa 1", x: 30, y: 40, slot: 0 }] })!;
  const simultaneous = await Promise.all([saveSharedFloor(centralDb, "pos-user-a", "pos-a", first), saveSharedFloor(centralDb, "pos-user-a", "pos-a", first)]);
  assert.deepEqual(simultaneous.map((row) => row.replayed).sort(), [false, true]);
  assert.equal((await readSharedFloor(centralDb, "pos-user-a", "pos-a")).tables[0].x, 30);
  assert.equal((await readSharedFloor(centralDb, "pos-user-b", "pos-b")).tables.length, 0);
  assert.equal((await saveSharedFloor(centralDb, "pos-user-b", "pos-b", first)).version, 1);
  await assert.rejects(saveSharedFloor(centralDb, "pos-user-a", "pos-a", { ...first, id: randomUUID() }), FloorConflict);
  await assert.rejects(readSharedFloor(centralDb, "pos-user-b", "pos-a"), SharedWorkspaceAccessError);
  const moved = { ...first, id: randomUUID(), expectedVersion: 1, tables: first.tables.map((row) => ({ ...row, x: 90 })) };
  assert.equal((await saveSharedFloor(centralDb, "pos-user-a", "pos-a", moved)).version, 2);
  const added = { ...moved, id: randomUUID(), expectedVersion: 2, tables: [...moved.tables, { id: "mesa-2", name: "Mesa 2", area: "salon", x: 120, y: 40, slot: 1, number: 2 }] };
  assert.equal((await saveSharedFloor(centralDb, "pos-user-a", "pos-a", added)).version, 3);
  const swapped = { ...added, id: randomUUID(), expectedVersion: 3, tables: added.tables.map((row) => row.id === "mesa-1" ? { ...row, name: "Mesa 2", number: 2 } : { ...row, name: "Mesa 1", number: 1 }) };
  assert.equal((await saveSharedFloor(centralDb, "pos-user-a", "pos-a", swapped)).version, 4);
  await a(async (tx) => { const table = await tx.sharedDiningTable.findFirstOrThrow(); await tx.sharedDiningTable.update({ where: { id: table.id }, data: { guests: 2 } }); });
  await assert.rejects(saveSharedFloor(centralDb, "pos-user-a", "pos-a", { ...swapped, id: randomUUID(), expectedVersion: 4, tables: [] }), FloorConflict);
  assert.equal((await readSharedFloor(centralDb, "pos-user-a", "pos-a")).tables.find((row) => row.id === "mesa-1")?.x, 90);
});
