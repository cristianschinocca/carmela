import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { centralDb } from "@mistro/db/central";
import { withSharedWorkspace } from "./sharedWorkspace.js";

after(() => centralDb.$disconnect());

test("sectores y cuentas abiertas no pueden cruzar cafeterías", { skip: process.env.SHARED_FLOOR_TEST !== "1" }, async () => {
  const category = randomUUID(), product = randomUUID(), employee = randomUUID(), sector = randomUUID(), table = randomUUID(), item = randomUUID();
  const a = <T>(work: Parameters<typeof withSharedWorkspace<T>>[4]) => withSharedWorkspace(centralDb, "inventory-user-a", "inventory-a", ["owner"], work);
  const b = <T>(work: Parameters<typeof withSharedWorkspace<T>>[4]) => withSharedWorkspace(centralDb, "inventory-user-b", "inventory-b", ["owner"], work);
  await a(async (tx) => {
    await tx.sharedCatalogCategory.create({ data: { id: category, workspaceId: "inventory-a", name: category } });
    await tx.sharedCatalogProduct.create({ data: { id: product, workspaceId: "inventory-a", categoryId: category, legacyId: Date.now(), name: "Café", price: 100 } });
    await tx.sharedEmployee.create({ data: { id: employee, workspaceId: "inventory-a", legacyId: 1, name: "Mozo", role: "Mozo", pinHash: "hash" } });
    await tx.sharedFloorSector.create({ data: { id: sector, workspaceId: "inventory-a", name: "Salón", clientKey: "salon" } });
    await tx.sharedDiningTable.create({ data: { id: table, workspaceId: "inventory-a", sectorId: sector, number: 1, operatorId: employee, guests: 2, x: 40, y: 80 } });
    await tx.sharedDiningTableItem.create({ data: { id: item, workspaceId: "inventory-a", tableId: table, productId: product, quantity: 2, unitPrice: 100 } });
  });
  assert.equal(await centralDb.sharedDiningTable.count({ where: { id: table } }), 0);
  assert.equal(await b((tx) => tx.sharedDiningTable.count({ where: { id: table } })), 0);
  const sectorB = randomUUID(), tableB = randomUUID();
  await b(async (tx) => {
    await tx.sharedFloorSector.create({ data: { id: sectorB, workspaceId: "inventory-b", name: "Salón", clientKey: "salon" } });
    await tx.sharedDiningTable.create({ data: { id: tableB, workspaceId: "inventory-b", sectorId: sectorB, number: 1 } });
  });
  await assert.rejects(b((tx) => tx.sharedDiningTable.create({ data: { workspaceId: "inventory-b", sectorId: sectorB, number: 2, operatorId: employee } })));
  await assert.rejects(b((tx) => tx.sharedDiningTableItem.create({ data: { workspaceId: "inventory-b", tableId: tableB, productId: product, quantity: 1, unitPrice: 100 } })));
  await assert.rejects(b((tx) => tx.sharedDiningTable.create({ data: { workspaceId: "inventory-b", sectorId: sector, number: 2 } })));
  await assert.rejects(a((tx) => tx.sharedDiningTableItem.update({ where: { id: item }, data: { unitDiscount: 101 } })));
  const saved = await a((tx) => tx.sharedDiningTable.findUniqueOrThrow({ where: { id: table }, include: { items: true } }));
  assert.equal(saved.operatorId, employee);
  assert.equal(saved.items[0].quantity, 2);
  assert.equal(saved.items[0].unitDiscount, 0);
});
