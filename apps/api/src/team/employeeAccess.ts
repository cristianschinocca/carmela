import { randomUUID } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import { centralDb } from "@mistro/db/central";
import { withSharedWorkspace } from "../db/sharedWorkspace.js";

export async function createEmployeeAccess(actorId: string, workspaceId: string, employeeId: string, name: string, password: string) {
  const username = `${name.toLowerCase()}.${workspaceId}`;
  if (!/^[a-z0-9_-]{2,30}\.[a-z0-9_-]{1,48}$/.test(username) || password.length < 12 || password.length > 128) return null;
  const passwordHash = await hashPassword(password);
  return withSharedWorkspace(centralDb, actorId, workspaceId, ["owner"], async (tx) => {
    await tx.$queryRaw`SELECT id FROM shared_employees WHERE workspace_id = ${workspaceId} AND id = ${employeeId}::uuid FOR SHARE`;
    const employee = await tx.sharedEmployee.findUnique({ where: { workspaceId_id: { workspaceId, id: employeeId } }, select: { name: true, role: true, active: true, deletedAt: true } });
    if (!employee?.active || employee.deletedAt || !["Cajero", "Encargado"].includes(employee.role)) return null;
    const id = randomUUID();
    // Better Auth requiere correo; este identificador reservado nunca se usa para enviar mensajes.
    await tx.user.create({ data: { id, name: employee.name, username, email: `${id}@accounts.invalid`, emailVerified: false, role: "user" } });
    await tx.account.create({ data: { id: randomUUID(), userId: id, accountId: id, providerId: "credential", password: passwordHash } });
    await tx.workspaceMembership.create({ data: { workspaceId, userId: id, employeeId, role: employee.role === "Encargado" ? "manager" : "staff" } });
    return { username };
  }, undefined, 15000);
}
