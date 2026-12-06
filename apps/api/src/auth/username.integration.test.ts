import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";

test("una cuenta con usuario no puede iniciar sesión sin empleado vinculado", { skip: process.env.AUTH_USERNAME_TEST !== "1" }, async () => {
  const { auth } = await import("../auth.js");
  const { centralDb } = await import("@mistro/db/central");
  const suffix = randomUUID().replaceAll("-", "").slice(0, 10);
  const username = `laura.cafe${suffix}`;
  const password = `Test-${randomUUID()}!`;
  let userId: string | undefined;
  const request = (path: string, body: object, cookie?: string) => auth.handler(new Request(`${process.env.BETTER_AUTH_URL}/api/auth${path}`, {
    method: "POST", headers: { "content-type": "application/json", origin: process.env.FRONTEND_ORIGIN!, "x-forwarded-for": `198.51.100.${Math.floor(Math.random() * 200) + 1}`, ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body),
  }));
  try {
    const created = await auth.api.createUser({ body: { name: "Prueba", email: `${suffix}@example.test`, password, role: "user" } });
    userId = created.user.id;
    await centralDb.user.update({ where: { id: userId }, data: { username } });
    assert.notEqual((await request("/sign-in/username", { username, password: "incorrecta" })).status, 200);
    const response = await request("/sign-in/username", { username: username.toUpperCase(), password });
    assert.notEqual(response.status, 200);
    assert.equal((await request("/update-user", { username: "otra.cafeteria" })).status, 404);
    assert.equal((await centralDb.user.findUniqueOrThrow({ where: { id: userId } })).username, username);
    assert.equal((await request("/is-username-available", { username })).status, 404);
  } finally {
    if (userId) await centralDb.user.deleteMany({ where: { id: userId } });
    await centralDb.$disconnect();
  }
});
