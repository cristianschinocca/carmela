import { centralDb } from "@mistro/db/central";
import { withSharedWorkspace } from "../db/sharedWorkspace.js";
import { validId } from "../catalog/validation.js";
import { verifyPin } from "./employee.js";
import { failAttendanceGuard, lockAttendanceGuard, resetAttendanceGuard } from "./sharedAttendanceGuard.js";

/** Uso interno: el hash verificado no debe enviarse al cliente. */
export async function verifySharedEmployeeCode(db: typeof centralDb, userId: string, workspaceId: string, employeeId: string, pin: string) {
  if (!validId(employeeId) || !/^\d{4}$/.test(pin)) return { status: "invalid" as const };
  return withSharedWorkspace(db, userId, workspaceId, ["owner"], async (tx) => {
    const now = new Date();
    const guard = await lockAttendanceGuard(tx, workspaceId, userId, now);
    if (guard.blocked_until && guard.blocked_until > now) return { status: "blocked" as const };
    const employee = await tx.sharedEmployee.findUnique({ where: { id: employeeId }, select: { active: true, deletedAt: true, pinHash: true } });
    const valid = await verifyPin(pin, employee?.pinHash);
    if (!valid || !employee?.active || employee.deletedAt) {
      return { status: await failAttendanceGuard(tx, workspaceId, guard, now) ? "blocked" as const : "invalid" as const };
    }
    await resetAttendanceGuard(tx, workspaceId, guard, now);
    return { status: "valid" as const, pinHash: employee.pinHash };
  }, undefined, 15000);
}

/** Verifica todos los códigos bajo el mismo bloqueo de intentos. */
export async function verifySharedEmployeeCodes(db: typeof centralDb, userId: string, workspaceId: string, entries: Array<{ employeeId: string; pin: string }>) {
  return withSharedWorkspace(db, userId, workspaceId, ["owner"], async (tx) => {
    const now = new Date();
    const guard = await lockAttendanceGuard(tx, workspaceId, userId, now);
    if (guard.blocked_until && guard.blocked_until > now) return { status: "blocked" as const };
    const verified = new Map<string, string>();
    let failures = 0;
    for (const entry of entries) {
      const employee = await tx.sharedEmployee.findUnique({ where: { id: entry.employeeId }, select: { active: true, deletedAt: true, pinHash: true } });
      const matches = await verifyPin(entry.pin, employee?.pinHash);
      if (!matches || !employee?.active || employee.deletedAt) failures++;
      else verified.set(entry.employeeId, employee.pinHash);
    }
    if (failures) return { status: await failAttendanceGuard(tx, workspaceId, guard, now, failures) ? "blocked" as const : "invalid" as const };
    await resetAttendanceGuard(tx, workspaceId, guard, now);
    return { status: "valid" as const, verified };
  }, undefined, 15000);
}
