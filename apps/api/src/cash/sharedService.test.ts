import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { centralDb } from "@mistro/db/central";
import { SharedWorkspaceAccessError, withSharedWorkspace } from "../db/sharedWorkspace.js";
import { CashConflict, parseCashOperation } from "./service.js";
import { readSharedCash, sharedCashOperation } from "./sharedService.js";
import express from "express";
import { createSharedCashRoutes } from "./sharedRoutes.js";
import { createSharedTerminalRoutes } from "../offline/sharedRoutes.js";

after(() => centralDb.$disconnect());

test("caja compartida mantiene saldos, idempotencia y aislamiento", { skip: process.env.SHARED_CASH_TEST !== "1" }, async () => {
  const a = <T>(work: Parameters<typeof withSharedWorkspace<T>>[4]) => withSharedWorkspace(centralDb, "cash-user-a", "cash-a", ["owner"], work);
  const b = <T>(work: Parameters<typeof withSharedWorkspace<T>>[4]) => withSharedWorkspace(centralDb, "cash-user-b", "cash-b", ["owner"], work);
  await a((tx) => tx.sharedOperationsImport.create({ data: { workspaceId: "cash-a", sourceHash: "x".repeat(64) } }));
  await b((tx) => tx.sharedOperationsImport.create({ data: { workspaceId: "cash-b", sourceHash: "x".repeat(64) } }));
  const open = parseCashOperation({ id: randomUUID(), action: "open", openingAmount: 5000 })!;
  await assert.rejects(sharedCashOperation(centralDb, "cash-user-b", "cash-a", open), SharedWorkspaceAccessError);
  const opened = await sharedCashOperation(centralDb, "cash-user-a", "cash-a", open);
  assert.equal((await sharedCashOperation(centralDb, "cash-user-a", "cash-a", open)).replayed, true);
  assert.equal(await readSharedCash(centralDb, "cash-user-b", "cash-b"), null);
  const record = parseCashOperation({ id: randomUUID(), action: "record", shiftId: opened.shiftId, expectedVersion: 0, movementId: randomUUID(), movement: { kind: "gasto", direction: "out", amount: 1000, payment: "Efectivo", concept: "Compra", party: "", receipt: "" } })!;
  const saved = await sharedCashOperation(centralDb, "cash-user-a", "cash-a", record);
  assert.equal(saved.version, 1);
  assert.equal((await readSharedCash(centralDb, "cash-user-a", "cash-a"))?.expectedAmount, "4000");
  const app = express(); app.use(express.json());
  const deps = { getSession: async (cookie: string | undefined) => cookie === "a" ? { user: { id: "cash-user-a" } } : cookie === "b" ? { user: { id: "cash-user-b" } } : null, allowedOrigin: (origin: string | undefined) => origin === "http://localhost:5174" };
  app.use("/:workspaceId/cash", createSharedCashRoutes(deps)); app.use("/:workspaceId/offline-terminal", createSharedTerminalRoutes(deps));
  const server = app.listen(0, "127.0.0.1"); await new Promise<void>((resolve) => server.once("listening", resolve));
  const address = server.address(); if (!address || typeof address === "string") throw new Error("Sin servidor de pruebas");
  const base = `http://127.0.0.1:${address.port}/cash-a`;
  try {
    assert.equal((await fetch(`${base}/cash/current`)).status, 401);
    assert.equal((await fetch(`${base}/cash/current`, { headers: { cookie: "b" } })).status, 404);
    const current = await fetch(`${base}/cash/current`, { headers: { cookie: "a" } });
    assert.equal(((await current.json()) as { expectedAmount: string }).expectedAmount, "4000");
    const send = (path: string, body: unknown, origin = "http://localhost:5174") => fetch(`${base}${path}`, { method: "POST", headers: { cookie: "a", origin, "content-type": "application/json" }, body: JSON.stringify(body) });
    assert.equal((await send("/cash/operations", record, "http://evil.invalid")).status, 403);
    const replay = await send("/cash/operations", record); assert.equal(replay.status, 200); assert.equal(((await replay.json()) as { replayed: boolean }).replayed, true);
    const identity = { deviceId: randomUUID(), token: "a".repeat(64) };
    const registered = await send("/offline-terminal", identity); assert.equal(registered.status, 200);
    assert.equal(JSON.stringify(await registered.json()).includes(identity.token), false);
    assert.equal((await send("/offline-terminal", { deviceId: randomUUID(), token: "b".repeat(64) })).status, 409);
    const status = await fetch(`${base}/offline-terminal`, { headers: { cookie: "a", "x-terminal-id": identity.deviceId, "x-terminal-token": identity.token } });
    assert.equal(((await status.json()) as { isCurrent: boolean }).isCurrent, true);
    assert.equal((await fetch(`${base}/offline-terminal`, { headers: { cookie: "b" } })).status, 404);
  } finally { await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())); }
  const stale = parseCashOperation({ id: randomUUID(), action: "close", shiftId: opened.shiftId, expectedVersion: 0, countedAmount: 4000, differenceReason: "" })!;
  await assert.rejects(sharedCashOperation(centralDb, "cash-user-a", "cash-a", stale), CashConflict);
  const close = parseCashOperation({ ...stale, id: randomUUID(), expectedVersion: 1 })!;
  assert.equal((await sharedCashOperation(centralDb, "cash-user-a", "cash-a", close)).version, 2);
  assert.equal(await readSharedCash(centralDb, "cash-user-a", "cash-a"), null);
});
