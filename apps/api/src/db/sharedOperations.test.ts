import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { centralDb } from "@mistro/db/central";
import { withSharedWorkspace } from "./sharedWorkspace.js";

after(() => centralDb.$disconnect());

test("ventas, caja y fichaje quedan aislados y conservan las claves de operación", { skip: process.env.SHARED_OPERATIONS_TEST !== "1" }, async () => {
  const a = <T>(work: Parameters<typeof withSharedWorkspace<T>>[4]) => withSharedWorkspace(centralDb, "ops-user-a", "ops-a", ["owner"], work);
  const b = <T>(work: Parameters<typeof withSharedWorkspace<T>>[4]) => withSharedWorkspace(centralDb, "ops-user-b", "ops-b", ["owner"], work);
  const shift = randomUUID(), sale = randomUUID(), employee = randomUUID(), operation = randomUUID();
  await a(async (tx) => {
    await tx.sharedEmployee.create({ data: { id: employee, workspaceId: "ops-a", legacyId: 1, name: "Empleado", role: "Mozo", pinHash: "hash" } });
    await tx.sharedCashShift.create({ data: { workspaceId: "ops-a", id: shift, openingAmount: 5000, openedBy: "test" } });
    await tx.sharedSale.create({ data: { workspaceId: "ops-a", id: sale, tableId: randomUUID(), tableName: "1", payloadHash: "hash", guests: 2, subtotal: 1000, discount: 0, total: 1000, payment: "Efectivo", cashShiftId: shift, operatorId: employee, items: [] } });
    await tx.sharedFloorOperation.create({ data: { workspaceId: "ops-a", id: operation, payloadHash: "hash", resultVersion: 1 } });
  });
  await b(async (tx) => {
    await tx.sharedCashShift.create({ data: { workspaceId: "ops-b", id: randomUUID(), openingAmount: 0, openedBy: "test" } });
    await tx.sharedFloorOperation.create({ data: { workspaceId: "ops-b", id: operation, payloadHash: "other", resultVersion: 1 } });
    assert.equal(await tx.sharedSale.count({ where: { id: sale } }), 0);
  });
  assert.equal(await centralDb.sharedSale.count(), 0);
  await assert.rejects(a((tx) => tx.sharedCashShift.create({ data: { workspaceId: "ops-a", id: randomUUID(), openingAmount: 0, openedBy: "test" } })));
  await assert.rejects(a((tx) => tx.sharedFloorOperation.create({ data: { workspaceId: "ops-a", id: operation, payloadHash: "hash", resultVersion: 1 } })));
  await assert.rejects(b((tx) => tx.sharedSale.create({ data: { workspaceId: "ops-b", id: randomUUID(), tableId: randomUUID(), tableName: "1", payloadHash: "hash", guests: 1, subtotal: 1, discount: 0, total: 1, payment: "Efectivo", cashShiftId: shift, items: [] } })));
  await assert.rejects(b((tx) => tx.sharedAttendanceOperation.create({ data: { workspaceId: "ops-b", id: randomUUID(), status: "completed", payloadHash: "hash", employeeId: employee, employeeName: "Empleado", kind: "Entrada", occurredAt: new Date(), actorId: "test" } })));
  await assert.rejects(a((tx) => tx.sharedSale.update({ where: { workspaceId_id: { workspaceId: "ops-a", id: sale } }, data: { total: 2 } })));
});
