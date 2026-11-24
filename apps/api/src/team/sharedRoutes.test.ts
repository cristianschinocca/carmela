import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import express from "express";
import { centralDb } from "@mistro/db/central";
import { withSharedWorkspace } from "../db/sharedWorkspace.js";
import { createSharedTeamRoutes } from "./sharedRoutes.js";

after(() => centralDb.$disconnect());

test("equipo compartido protege PIN, fichaje y cafeterías", { skip: process.env.SHARED_TEAM_ROUTES_TEST !== "1" }, async () => {
  const setup = (user: string, workspaceId: string, nextEmployeeLegacyId: bigint | null) => withSharedWorkspace(centralDb, user, workspaceId, ["owner"], (tx) => tx.sharedFloorImport.create({ data: { workspaceId, sourceHash: "x".repeat(64), nextEmployeeLegacyId } }));
  await setup("team-a", "team-w-a", 1n); await setup("team-b", "team-w-b", null);
  const app = express(); app.use(express.json()); app.use("/:workspaceId/team", createSharedTeamRoutes({
    getSession: async (cookie) => cookie === "a" ? { user: { id: "team-a" } } : cookie === "b" ? { user: { id: "team-b" } } : null,
    allowedOrigin: (origin) => origin === "http://localhost:5174",
  }));
  const server = app.listen(0, "127.0.0.1"); await new Promise<void>((resolve) => server.once("listening", resolve));
  const address = server.address(); if (!address || typeof address === "string") throw new Error("Sin servidor de pruebas");
  const base = `http://127.0.0.1:${address.port}/team-w-a/team`;
  const send = (method: string, path: string, body?: unknown, cookie = "a", origin = "http://localhost:5174") => fetch(`${base}${path}`, { method, headers: { cookie, origin, "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  try {
    assert.equal((await fetch(`${base}/employees`)).status, 401);
    assert.equal((await send("GET", "/employees", undefined, "b")).status, 404);
    const employee = { name: "Ana", role: "Mozo", active: true, pay: null, pin: "1937" };
    assert.equal((await send("POST", "/employees", employee, "a", "http://evil.invalid")).status, 403);
    const created = await Promise.all([send("POST", "/employees", employee), send("POST", "/employees", { ...employee, name: "Luis", pin: "2846" })]);
    assert.deepEqual(created.map((entry) => entry.status), [201, 201]);
    const entries = await Promise.all(created.map((entry) => entry.json() as Promise<{ id: string; legacyId: number }>));
    assert.deepEqual(entries.map((entry) => entry.legacyId).sort(), [1, 2]);
    assert.equal((await send("POST", "/employees", employee)).status, 409);
    const missingSequence = await fetch(`http://127.0.0.1:${address.port}/team-w-b/team/employees`, { method: "POST", headers: { cookie: "b", origin: "http://localhost:5174", "content-type": "application/json" }, body: JSON.stringify(employee) });
    assert.equal(missingSequence.status, 409);
    const listing = await send("GET", "/employees"); const text = await listing.text();
    assert.equal(listing.status, 200); assert.equal(listing.headers.get("cache-control"), "no-store");
    assert.ok(!text.includes("1937") && !text.includes("pinHash") && !text.includes("pinLookup"));
    assert.equal((await send("POST", "/employees/verify-code", { employeeId: entries[0].legacyId, pin: "1937" })).status, 204);
    const clock = { id: randomUUID(), pin: "1937" };
    const first = await send("POST", "/attendance/clock", clock); assert.equal(first.status, 200);
    assert.equal(((await first.json()) as { kind: string }).kind, "Entrada");
    const replay = await send("POST", "/attendance/clock", clock); assert.equal(((await replay.json()) as { replayed: boolean }).replayed, true);
    assert.equal((await send("PUT", `/employees/${entries[0].id}`, { ...employee, active: false, version: 1 })).status, 409);
    assert.equal((await send("DELETE", `/employees/${entries[0].id}`, { version: 1 })).status, 409);
    assert.equal((await send("POST", "/attendance/clock", { id: randomUUID(), pin: "1937" })).status, 200);
    assert.equal((await send("PUT", `/employees/${entries[0].id}`, { name: "Ana", role: "Mozo", active: false, pay: null, version: 2 })).status, 204);
    assert.equal((await send("PUT", `/employees/${entries[0].id}`, { name: "Ana", role: "Mozo", active: false, pay: null, version: 2 })).status, 409);
    assert.equal((await send("DELETE", `/employees/${entries[0].id}`, { version: 3 })).status, 204);
    const replacement = await send("POST", "/employees", { ...employee, name: "Nuevo" });
    assert.equal(replacement.status, 201); assert.equal(((await replacement.json()) as { legacyId: number }).legacyId, 3);
  } finally { await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())); }
});
