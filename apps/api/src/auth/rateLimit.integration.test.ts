import assert from "node:assert/strict";
import { test } from "node:test";

test("el límite de ingreso es persistente y resiste intentos concurrentes", { skip: process.env.AUTH_RATE_LIMIT_TEST !== "1" }, async () => {
  const { auth } = await import("../auth.js");
  const { centralDb } = await import("@mistro/db/central");
  const ip = `198.51.100.${Math.floor(Math.random() * 200) + 1}`;
  const otherIp = `203.0.113.${Math.floor(Math.random() * 200) + 1}`;
  const ipHeader = process.env.NODE_ENV === "production" ? "x-real-ip" : "x-forwarded-for";
  const attempt = (address: string) => auth.handler(new Request(`${process.env.BETTER_AUTH_URL}/api/auth/sign-in/email`, {
    method: "POST", headers: { "content-type": "application/json", origin: process.env.FRONTEND_ORIGIN!, [ipHeader]: address },
    body: JSON.stringify({ email: "inexistente@example.test", password: "invalid-password" }),
  }));
  try {
    const responses = await Promise.all(Array.from({ length: 12 }, () => attempt(ip)));
    assert.equal(responses.filter(response => response.status !== 429).length, 10);
    assert.equal(responses.filter(response => response.status === 429).length, 2);
    assert.equal((await attempt(ip)).status, 429);
    assert.notEqual((await attempt(otherIp)).status, 429);
    assert.ok(await centralDb.rateLimit.count({ where: { key: { startsWith: ip + "|" } } }) >= 1);
  } finally { await centralDb.rateLimit.deleteMany({ where: { OR: [{ key: { startsWith: ip + "|" } }, { key: { startsWith: otherIp + "|" } }] } }); await centralDb.$disconnect(); }
});
