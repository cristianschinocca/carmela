import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { centralDb } from "@mistro/db/central";
import { SharedWorkspaceAccessError, withSharedWorkspace } from "../db/sharedWorkspace.js";
import { hashPin, pinLookup } from "./employee.js";
import { clockSharedEmployee, reconcileSharedClock } from "./sharedAttendance.js";
import { verifySharedEmployeeCode, verifySharedEmployeeCodes } from "./sharedVerify.js";

after(() => centralDb.$disconnect());

test("fichaje compartido limita intentos y conserva reintentos por cafetería", { skip: process.env.SHARED_ATTENDANCE_TEST !== "1" }, async () => {
  const a = <T>(work: Parameters<typeof withSharedWorkspace<T>>[4]) => withSharedWorkspace(centralDb, "clock-user", "clock-a", ["owner"], work);
  const b = <T>(work: Parameters<typeof withSharedWorkspace<T>>[4]) => withSharedWorkspace(centralDb, "clock-user", "clock-b", ["owner"], work);
  const employeeA = randomUUID(), employeeB = randomUUID(), pinHash = await hashPin("1937");
  for (const [workspaceId, id, run] of [["clock-a", employeeA, a], ["clock-b", employeeB, b]] as const) {
    await run(async (tx) => {
      await tx.sharedFloorImport.create({ data: { workspaceId, sourceHash: "x".repeat(64) } });
      await tx.sharedEmployee.create({ data: { id, workspaceId, legacyId: 1, name: "Ana", role: "Mozo", pinHash, pinLookup: pinLookup("1937", workspaceId) } });
    });
  }
  await assert.rejects(clockSharedEmployee(centralDb, "other-user", "clock-a", { id: randomUUID(), pin: "1937" }), SharedWorkspaceAccessError);
  const id = randomUUID();
  const simultaneous = await Promise.all([1, 2].map(() => clockSharedEmployee(centralDb, "clock-user", "clock-a", { id, pin: "1937" })));
  assert.deepEqual(simultaneous.map((row) => row.status === "completed" && row.replayed).sort(), [false, true]);
  assert.equal((await a((tx) => tx.sharedEmployee.findUniqueOrThrow({ where: { id: employeeA } }))).clockedIn, true);
  const sameIdOtherTenant = await clockSharedEmployee(centralDb, "clock-user", "clock-b", { id, pin: "1937" });
  assert.equal(sameIdOtherTenant.status, "completed");
  if (sameIdOtherTenant.status === "completed") assert.equal(sameIdOtherTenant.replayed, false);
  const cancelled = randomUUID();
  assert.equal((await reconcileSharedClock(centralDb, "clock-user", "clock-a", cancelled)).status, "cancelled");
  assert.equal((await clockSharedEmployee(centralDb, "clock-user", "clock-a", { id: cancelled, pin: "1937" })).status, "cancelled");
  assert.equal((await verifySharedEmployeeCodes(centralDb, "clock-user", "clock-a", Array.from({ length: 4 }, () => ({ employeeId: randomUUID(), pin: "0000" })))).status, "invalid");
  assert.equal((await verifySharedEmployeeCode(centralDb, "clock-user", "clock-a", employeeA, "0000")).status, "blocked");
  await a((tx) => tx.sharedAttendanceGuard.deleteMany({ where: { workspaceId: "clock-a" } }));
  for (let i = 0; i < 2; i++) assert.equal((await verifySharedEmployeeCode(centralDb, "clock-user", "clock-a", employeeA, "0000")).status, "invalid");
  for (let i = 0; i < 2; i++) assert.equal((await clockSharedEmployee(centralDb, "clock-user", "clock-a", { id: randomUUID(), pin: "0000" })).status, "invalid");
  assert.equal((await clockSharedEmployee(centralDb, "clock-user", "clock-a", { id: randomUUID(), pin: "0000" })).status, "blocked");
  assert.equal((await verifySharedEmployeeCode(centralDb, "clock-user", "clock-a", employeeA, "1937")).status, "blocked");
  assert.equal((await verifySharedEmployeeCode(centralDb, "clock-user", "clock-b", employeeB, "1937")).status, "valid");
});
