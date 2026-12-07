import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";

test("las solicitudes HTTP no pueden elevar ni cambiar roles de cuentas", { skip: process.env.AUTH_ROLE_TEST !== "1" }, async () => {
  const { auth } = await import("../auth.js");
  const { centralDb } = await import("@mistro/db/central");
  const base = process.env.BETTER_AUTH_URL!;
  const origin = process.env.FRONTEND_ORIGIN!;
  const password = `Test-${randomUUID()}!`;
  const suffix = randomUUID();
  const ids: string[] = [];
  const request = (path: string, body: object, cookie?: string) => auth.handler(new Request(`${base}/api/auth${path}`, {
    method: "POST", headers: { "content-type": "application/json", origin, ...(cookie ? { cookie } : {}), "x-forwarded-for": "198.51.100.12" },
    body: JSON.stringify(body),
  }));
  try {
    // El alta interna sigue disponible para el proceso administrativo del servidor.
    const user = await auth.api.createUser({ body: { name: "Prueba", email: `user-${suffix}@example.test`, password, role: "user" } });
    ids.push(user.user.id);
    const admin = await auth.api.createUser({ body: { name: "Prueba", email: `admin-${suffix}@example.test`, password, role: "admin" } });
    ids.push(admin.user.id);
    const login = async (email: string) => {
      const response = await request("/sign-in/email", { email, password });
      assert.equal(response.status, 200);
      const cookie = response.headers.getSetCookie().find((value) => value.startsWith("better-auth.session_token="));
      assert.ok(cookie);
      return cookie.split(";")[0];
    };
    const userCookie = await login(user.user.email);
    const adminCookie = await login(admin.user.email);
    await request("/update-user", { name: "Prueba", role: "admin" }, userCookie);
    for (const cookie of [userCookie, adminCookie]) {
      assert.equal((await request("/admin/set-role", { userId: user.user.id, role: "admin" }, cookie)).status, 404);
      assert.equal((await request("/admin/update-user", { userId: user.user.id, data: { role: "admin" } }, cookie)).status, 404);
      assert.equal((await request("/admin/create-user", { name: "Intruso", email: `other-${suffix}@example.test`, password, role: "admin" }, cookie)).status, 404);
      assert.equal((await request("/admin/remove-user", { userId: user.user.id }, cookie)).status, 404);
    }
    assert.equal((await request("/admin/ban-user", { userId: admin.user.id }, userCookie)).status, 404);
    assert.equal((await request("/admin/ban-user", { userId: admin.user.id }, adminCookie)).status, 404);
    assert.equal((await request("/admin/unban-user", { userId: user.user.id }, adminCookie)).status, 404);
    assert.equal((await centralDb.user.findUniqueOrThrow({ where: { id: user.user.id }, select: { role: true } })).role, "user");
  } finally {
    await centralDb.user.deleteMany({ where: { id: { in: ids } } });
    await centralDb.$disconnect();
  }
});
