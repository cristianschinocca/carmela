import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { centralDb } from "@mistro/db/central";
import { SharedWorkspaceAccessError, withSharedWorkspace } from "../db/sharedWorkspace.js";
import { createEmployeeAccess } from "./employeeAccess.js";
import express from "express";
import { createSharedSettingsRoutes } from "../settings/sharedRoutes.js";

after(() => centralDb.$disconnect());

test("el dueño crea un acceso individual limitado a un cajero activo de su cafetería", { skip: process.env.SHARED_DATABASE_TEST !== "1" }, async () => {
  const employeeId = randomUUID();
  const name = `u${randomUUID().replaceAll("-", "").slice(0, 12)}`;
  const password = `Password-${randomUUID()}`;
  let userId: string | undefined;
  try {
    await withSharedWorkspace(centralDb, "shared-user-a", "shared-cafe-a", ["owner"], (tx) => tx.sharedEmployee.create({ data: { id: employeeId, workspaceId: "shared-cafe-a", legacyId: 999998, name: "Cajero de prueba", role: "Cajero", pinHash: "test" } }));
    await assert.rejects(createEmployeeAccess("shared-user-b", "shared-cafe-a", employeeId, name, password), SharedWorkspaceAccessError);
    assert.equal(await createEmployeeAccess("shared-user-a", "shared-cafe-a", employeeId, name, "corta"), null);
    const result = await createEmployeeAccess("shared-user-a", "shared-cafe-a", employeeId, name, password);
    assert.equal(result?.username, `${name}.shared-cafe-a`);
    const user = await centralDb.user.findUniqueOrThrow({ where: { username: result!.username } });
    userId = user.id;
    const { auth } = await import("../auth.js");
    const login = await auth.handler(new Request(`${process.env.BETTER_AUTH_URL}/api/auth/sign-in/username`, { method: "POST", headers: { "content-type": "application/json", origin: process.env.FRONTEND_ORIGIN! }, body: JSON.stringify({ username: result!.username, password }) }));
    assert.equal(login.status, 200);
    assert.equal(await withSharedWorkspace(centralDb, user.id, "shared-cafe-a", ["staff"], async (_tx, role) => role), "staff");
    await assert.rejects(withSharedWorkspace(centralDb, user.id, "shared-cafe-a", ["owner"], async () => undefined), SharedWorkspaceAccessError);
    await assert.rejects(withSharedWorkspace(centralDb, user.id, "shared-cafe-b", ["staff"], async () => undefined), SharedWorkspaceAccessError);
    const app = express();
    app.use("/:workspaceId/settings", createSharedSettingsRoutes({ getSession: async () => ({ user: { id: user.id } }), allowedOrigin: () => true }));
    const server = app.listen(0, "127.0.0.1");
    await new Promise<void>((resolve) => server.once("listening", resolve));
    try {
      const address = server.address(); if (!address || typeof address === "string") throw new Error("Sin puerto");
      assert.equal((await fetch(`http://127.0.0.1:${address.port}/shared-cafe-a/settings`)).status, 404);
    } finally { await new Promise<void>((resolve) => server.close(() => resolve())); }
    await assert.rejects(createEmployeeAccess("shared-user-a", "shared-cafe-a", employeeId, `${name}b`, password));
    await withSharedWorkspace(centralDb, "shared-user-a", "shared-cafe-a", ["owner"], (tx) => tx.sharedEmployee.update({ where: { id: employeeId }, data: { role: "Mozo" } }));
    await assert.rejects(withSharedWorkspace(centralDb, user.id, "shared-cafe-a", ["staff"], async () => undefined), SharedWorkspaceAccessError);
    await withSharedWorkspace(centralDb, "shared-user-a", "shared-cafe-a", ["owner"], (tx) => tx.sharedEmployee.update({ where: { id: employeeId }, data: { active: false } }));
    await assert.rejects(withSharedWorkspace(centralDb, user.id, "shared-cafe-a", ["staff"], async () => undefined), SharedWorkspaceAccessError);
    const inactiveLogin = await auth.handler(new Request(`${process.env.BETTER_AUTH_URL}/api/auth/sign-in/username`, { method: "POST", headers: { "content-type": "application/json", origin: process.env.FRONTEND_ORIGIN! }, body: JSON.stringify({ username: result!.username, password }) }));
    assert.notEqual(inactiveLogin.status, 200);
  } finally {
    if (userId) await centralDb.user.deleteMany({ where: { id: userId } });
    await withSharedWorkspace(centralDb, "shared-user-a", "shared-cafe-a", ["owner"], (tx) => tx.sharedEmployee.deleteMany({ where: { id: employeeId } }));
  }
});

test("el acceso de encargado depende del rol activo y de la cafetería", { skip: process.env.SHARED_DATABASE_TEST !== "1" }, async () => {
  const employeeId = randomUUID();
  const name = `e${randomUUID().replaceAll("-", "").slice(0, 12)}`;
  let userId: string | undefined;
  try {
    await withSharedWorkspace(centralDb, "shared-user-a", "shared-cafe-a", ["owner"], (tx) => tx.sharedEmployee.create({ data: { id: employeeId, workspaceId: "shared-cafe-a", legacyId: 999997, name: "Encargado de prueba", role: "Encargado", pinHash: "test" } }));
    const created = await createEmployeeAccess("shared-user-a", "shared-cafe-a", employeeId, name, `Password-${randomUUID()}`);
    const user = await centralDb.user.findUniqueOrThrow({ where: { username: created!.username } });
    userId = user.id;
    assert.equal(await withSharedWorkspace(centralDb, user.id, "shared-cafe-a", ["manager"], async (_tx, role) => role), "manager");
    await assert.rejects(withSharedWorkspace(centralDb, user.id, "shared-cafe-a", ["owner"], async () => undefined), SharedWorkspaceAccessError);
    await assert.rejects(withSharedWorkspace(centralDb, user.id, "shared-cafe-b", ["manager"], async () => undefined), SharedWorkspaceAccessError);
    await withSharedWorkspace(centralDb, "shared-user-a", "shared-cafe-a", ["owner"], (tx) => tx.sharedEmployee.update({ where: { id: employeeId }, data: { role: "Cajero" } }));
    await assert.rejects(withSharedWorkspace(centralDb, user.id, "shared-cafe-a", ["manager"], async () => undefined), SharedWorkspaceAccessError);
  } finally {
    if (userId) await centralDb.user.deleteMany({ where: { id: userId } });
    await withSharedWorkspace(centralDb, "shared-user-a", "shared-cafe-a", ["owner"], (tx) => tx.sharedEmployee.deleteMany({ where: { id: employeeId } }));
  }
});
