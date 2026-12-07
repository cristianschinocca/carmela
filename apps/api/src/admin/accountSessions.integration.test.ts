import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import express from "express";

test("pausar una cuenta revoca sus sesiones sin permitir pausar administradores", { skip: process.env.AUTH_SESSION_TEST !== "1" }, async () => {
  const { auth } = await import("../auth.js");
  const { centralDb } = await import("@mistro/db/central");
  const { adminAccounts } = await import("./accounts.js");
  const ids: string[] = [];
  const password = `Test-${randomUUID()}!`;
  const origin = process.env.FRONTEND_ORIGIN!;
  const app = express();
  app.use(express.json()); app.use("/api/admin", adminAccounts);
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  try {
    const create = async (role: "admin" | "user") => {
      const { user } = await auth.api.createUser({ body: { name: "Prueba", email: `${randomUUID()}@example.test`, password, role } });
      ids.push(user.id);
      const response = await auth.handler(new Request(`${process.env.BETTER_AUTH_URL}/api/auth/sign-in/email`, { method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify({ email: user.email, password }) }));
      assert.equal(response.status, 200);
      const cookie = response.headers.getSetCookie().find((value) => value.startsWith("better-auth.session_token="));
      assert.ok(cookie);
      return { ...user, cookie: cookie.split(";")[0] };
    };
    const admin = await create("admin"), otherAdmin = await create("admin"), user = await create("user");
    const address = server.address(); if (!address || typeof address === "string") throw new Error("Sin puerto");
    const update = (id: string, cookie: string, paused: boolean, requestOrigin = origin) => fetch(`http://127.0.0.1:${address.port}/api/admin/accounts/${id}/access`, { method: "PATCH", headers: { cookie, origin: requestOrigin, "content-type": "application/json" }, body: JSON.stringify({ paused }) });
    assert.equal((await update(user.id, user.cookie, true)).status, 403);
    assert.equal((await update(user.id, admin.cookie, true, "https://example.invalid")).status, 403);
    assert.equal((await update(otherAdmin.id, admin.cookie, true)).status, 404);
    assert.equal((await update(user.id, admin.cookie, true)).status, 204);
    assert.equal(await centralDb.session.count({ where: { userId: user.id } }), 0);
    assert.equal(await auth.api.getSession({ headers: new Headers({ cookie: user.cookie }) }), null);
    assert.equal((await update(user.id, admin.cookie, false)).status, 204);
    assert.equal(await auth.api.getSession({ headers: new Headers({ cookie: user.cookie }) }), null);
    await centralDb.session.updateMany({ where: { userId: otherAdmin.id }, data: { expiresAt: new Date(0) } });
    assert.equal(await auth.api.getSession({ headers: new Headers({ cookie: otherAdmin.cookie }) }), null);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await centralDb.user.deleteMany({ where: { id: { in: ids } } });
    await centralDb.$disconnect();
  }
});
