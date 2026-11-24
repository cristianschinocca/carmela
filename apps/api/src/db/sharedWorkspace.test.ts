import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { centralDb } from "@mistro/db/central";
import { SharedWorkspaceAccessError, withSharedWorkspace } from "./sharedWorkspace.js";

const enabled = process.env.SHARED_DATABASE_TEST === "1";
after(() => centralDb.$disconnect());

test("el catálogo compartido aísla cafeterías y valida membresía, rol y conexiones", { skip: !enabled }, async () => {
  const categoryA = randomUUID(), categoryB = randomUUID(), productA = randomUUID();
  assert.deepEqual(await centralDb.sharedCatalogCategory.findMany(), []);
  await withSharedWorkspace(centralDb, "shared-user-a", "shared-cafe-a", ["owner"], async (tx) => {
    await tx.sharedCatalogCategory.create({ data: { id: categoryA, workspaceId: "shared-cafe-a", name: "Café" } });
    await tx.sharedCatalogProduct.create({ data: { id: productA, workspaceId: "shared-cafe-a", categoryId: categoryA, legacyId: 1, name: "Cortado", price: 1000 } });
  });
  await withSharedWorkspace(centralDb, "shared-user-b", "shared-cafe-b", ["owner"], async (tx) => {
    assert.equal(await tx.sharedCatalogCategory.count(), 0);
    assert.equal(await tx.sharedCatalogProduct.count(), 0);
    await tx.sharedCatalogCategory.create({ data: { id: categoryB, workspaceId: "shared-cafe-b", name: "Café" } });
    const changed = await tx.sharedCatalogProduct.updateMany({ where: { id: productA }, data: { price: 1 } });
    assert.equal(changed.count, 0);
  });
  await assert.rejects(withSharedWorkspace(centralDb, "shared-user-b", "shared-cafe-b", ["owner"], async (tx) => {
    await tx.sharedCatalogProduct.create({ data: { workspaceId: "shared-cafe-b", categoryId: categoryA, legacyId: 1, name: "Cruce", price: 1 } });
  }));
  await assert.rejects(withSharedWorkspace(centralDb, "shared-user-b", "shared-cafe-b", ["owner"], async (tx) => {
    await tx.sharedCatalogCategory.create({ data: { workspaceId: "shared-cafe-a", name: "Cruce" } });
  }));
  await assert.rejects(withSharedWorkspace(centralDb, "shared-user-a", "shared-cafe-a", ["owner"], async (tx) => {
    await tx.sharedCatalogCategory.create({ data: { workspaceId: "shared-cafe-a", name: "Revertir" } });
    throw new Error("Cancelar operación");
  }), /Cancelar operación/);
  await assert.rejects(withSharedWorkspace(centralDb, "shared-user-a", "shared-cafe-b", ["owner"], async () => undefined), SharedWorkspaceAccessError);
  await assert.rejects(withSharedWorkspace(centralDb, "shared-user-a", "shared-cafe-a", ["staff"], async () => undefined), SharedWorkspaceAccessError);
  await assert.rejects(withSharedWorkspace(centralDb, "shared-banned", "shared-cafe-a", ["owner"], async () => undefined), SharedWorkspaceAccessError);
  await assert.rejects(withSharedWorkspace(centralDb, "shared-user-a", "shared-disabled", ["owner"], async () => undefined), SharedWorkspaceAccessError);
  assert.equal(await centralDb.sharedCatalogCategory.count(), 0);
  assert.equal(await withSharedWorkspace(centralDb, "shared-user-a", "shared-cafe-a", ["owner"], (tx) => tx.sharedCatalogProduct.count()), 1);
  assert.equal(await withSharedWorkspace(centralDb, "shared-user-b", "shared-cafe-b", ["owner"], (tx) => tx.sharedCatalogProduct.count()), 0);
  const parallel = await Promise.all(Array.from({ length: 12 }, (_, index) => {
    const a = index % 2 === 0;
    return withSharedWorkspace(centralDb, a ? "shared-user-a" : "shared-user-b", a ? "shared-cafe-a" : "shared-cafe-b", ["owner"], (tx) => tx.sharedCatalogProduct.count());
  }));
  assert.deepEqual(parallel, [1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0]);
});

test("una conexión privilegiada no puede ejecutar operaciones compartidas", { skip: process.env.SHARED_EXPECT_UNSAFE !== "1" }, async () => {
  await assert.rejects(withSharedWorkspace(centralDb, "shared-user-a", "shared-cafe-a", ["owner"], async () => undefined), SharedWorkspaceAccessError);
});

test("el acceso falla si las políticas RLS no están activas", { skip: process.env.SHARED_EXPECT_MISCONFIG !== "1" }, async () => {
  await assert.rejects(withSharedWorkspace(centralDb, "shared-user-a", "shared-cafe-a", ["owner"], async () => undefined), SharedWorkspaceAccessError);
});
