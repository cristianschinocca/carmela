import assert from "node:assert/strict";
import { after, test } from "node:test";
import { centralDb } from "@mistro/db/central";
import { SharedWorkspaceAccessError, withPendingSharedWorkspace, withSharedWorkspace } from "../db/sharedWorkspace.js";
import { activatePreparedWorkspace, discardSharedPreparation, prepareSharedWorkspace, SharedPreparationError } from "./prepareSharedWorkspace.js";
import { readSharedFloor } from "../pos/sharedFloorSync.js";

after(() => centralDb.$disconnect());
test("prepara una cafetería pendiente vacía solo para un superadmin activo", { skip: process.env.SHARED_PREPARATION_TEST !== "1" }, async () => {
  await assert.rejects(prepareSharedWorkspace(centralDb, "prep-owner", "prep-a"), SharedWorkspaceAccessError);
  await assert.rejects(prepareSharedWorkspace(centralDb, "prep-banned", "prep-a"), SharedWorkspaceAccessError);
  await assert.rejects(withSharedWorkspace(centralDb, "prep-owner", "prep-a", ["owner"], async () => undefined), SharedWorkspaceAccessError);
  await centralDb.user.update({ where: { id: "prep-owner" }, data: { role: "admin" } });
  try { await assert.rejects(prepareSharedWorkspace(centralDb, "prep-admin", "prep-a"), SharedPreparationError); }
  finally { await centralDb.user.update({ where: { id: "prep-owner" }, data: { role: "user" } }); }
  await assert.rejects(activatePreparedWorkspace(centralDb, "prep-admin", "prep-c"), SharedPreparationError);
  await prepareSharedWorkspace(centralDb, "prep-admin", "prep-c");
  await assert.rejects(activatePreparedWorkspace(centralDb, "prep-owner", "prep-c"), SharedWorkspaceAccessError);
  await activatePreparedWorkspace(centralDb, "prep-admin", "prep-c");
  const active = await centralDb.workspace.findUniqueOrThrow({ where: { id: "prep-c" }, select: { status: true, storageMode: true } });
  assert.deepEqual(active, { status: "active", storageMode: "shared" });
  const floor = await readSharedFloor(centralDb, "prep-owner", "prep-c");
  assert.equal(floor.initialized, true);
  assert.deepEqual(floor.tables, []);
  assert.equal(floor.sectors.length, 3);
  const attempts = await Promise.all([1, 2].map(() => prepareSharedWorkspace(centralDb, "prep-admin", "prep-a")));
  assert.deepEqual(attempts.map((entry) => entry.replayed).sort(), [false, true]);
  const markers = await withPendingSharedWorkspace(centralDb, "prep-admin", "prep-owner", "prep-a", async (tx) => ({
    catalog: await tx.sharedCatalogImport.findUnique({ where: { workspaceId: "prep-a" } }),
    floor: await tx.sharedFloorImport.findUnique({ where: { workspaceId: "prep-a" } }),
  }));
  assert.equal(markers.catalog?.nextLegacyId, 1n); assert.equal(markers.floor?.nextEmployeeLegacyId, 1n);
  assert.equal((await centralDb.workspace.findUniqueOrThrow({ where: { id: "prep-a" } })).status, "pending");
  await withPendingSharedWorkspace(centralDb, "prep-admin", "prep-owner", "prep-b", (tx) => tx.sharedCatalogCategory.create({ data: { workspaceId: "prep-b", name: "No borrar" } }));
  await assert.rejects(prepareSharedWorkspace(centralDb, "prep-admin", "prep-b"), SharedPreparationError);
  const count = await withPendingSharedWorkspace(centralDb, "prep-admin", "prep-owner", "prep-b", (tx) => tx.sharedCatalogCategory.count());
  assert.equal(count, 1);
  await assert.rejects(discardSharedPreparation(centralDb, "prep-admin", "prep-b"), SharedPreparationError);
  await centralDb.user.update({ where: { id: "prep-owner" }, data: { banned: true } });
  await discardSharedPreparation(centralDb, "prep-admin", "prep-a");
  assert.equal((await centralDb.workspace.findUniqueOrThrow({ where: { id: "prep-a" } })).status, "disabled");
  await assert.rejects(prepareSharedWorkspace(centralDb, "prep-admin", "prep-a"), SharedWorkspaceAccessError);
});
