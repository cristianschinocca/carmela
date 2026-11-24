import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { centralDb } from "@mistro/db/central";
import { closeDatabases, tenantDatabase } from "@mistro/db/tenant";
import { CatalogCopyError, copyLegacyCatalog } from "./copyLegacyCatalog.js";
import { SharedWorkspaceAccessError, withSharedWorkspace } from "./sharedWorkspace.js";

const enabled = process.env.SHARED_IMPORT_TEST === "1";
after(async () => { await centralDb.$disconnect(); await closeDatabases(); });

test("copia el catálogo de forma aislada, atómica e idempotente", { skip: !enabled }, async () => {
  const source = tenantDatabase("catalog_test");
  const categoryId = randomUUID(), productId = randomUUID();
  await source.workspaceIdentity.create({ data: { workspaceId: "import-cafe-a" } });
  await source.catalogCategory.create({ data: { id: categoryId, name: "Café", position: 2 } });
  await source.catalogProduct.create({ data: { id: productId, legacyId: 19n, categoryId, name: "Cortado", price: 2500, description: "Doble", onlineVisible: false } });

  await assert.rejects(copyLegacyCatalog(centralDb, source, "import-user-b", "import-cafe-a"), SharedWorkspaceAccessError);
  await assert.rejects(copyLegacyCatalog(centralDb, source, "import-user-b", "import-cafe-b"), /origen/);
  const inA = <T>(work: Parameters<typeof withSharedWorkspace<T>>[4]) => withSharedWorkspace(centralDb, "import-user-a", "import-cafe-a", ["owner"], work);
  await inA((tx) => tx.sharedCatalogCategory.create({ data: { workspaceId: "import-cafe-a", name: "Existente" } }));
  await assert.rejects(copyLegacyCatalog(centralDb, source, "import-user-a", "import-cafe-a"), /no está vacío/);
  assert.equal(await inA((tx) => tx.sharedCatalogImport.count()), 0);
  await inA((tx) => tx.sharedCatalogCategory.deleteMany());

  const results = await Promise.all([1, 2].map(() => copyLegacyCatalog(centralDb, source, "import-user-a", "import-cafe-a")));
  assert.deepEqual(results.map((result) => result.copied).sort(), [false, true]);
  const copied = await inA((tx) => tx.sharedCatalogProduct.findUniqueOrThrow({ where: { id: productId } }));
  assert.equal(copied.legacyId, 19n);
  assert.equal(copied.categoryId, categoryId);
  assert.equal(copied.description, "Doble");
  assert.equal(copied.onlineVisible, false);
  assert.equal(await withSharedWorkspace(centralDb, "import-user-b", "import-cafe-b", ["owner"], (tx) => tx.sharedCatalogProduct.count()), 0);

  await source.catalogProduct.update({ where: { id: productId }, data: { price: 3000 } });
  await assert.rejects(copyLegacyCatalog(centralDb, source, "import-user-a", "import-cafe-a"), CatalogCopyError);
  assert.equal((await inA((tx) => tx.sharedCatalogProduct.findUniqueOrThrow({ where: { id: productId } }))).price, 2500);
});
