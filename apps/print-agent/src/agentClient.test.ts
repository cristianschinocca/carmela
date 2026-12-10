import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { LocalPrintQueue } from "./localQueue.js";
import { PrintAgentClient } from "./agentClient.js";

const id = "2e4d8000-bd46-40b7-9ccb-03e8d3172431";
test("recibe, imprime y confirma sin compartir la sesión del usuario", async () => {
  const path = await mkdtemp(join(tmpdir(), "mistro-agent-"));
  const finishes: string[] = [];
  const server = createServer((req, res) => {
    assert.equal(req.headers.authorization, `Bearer ${"a".repeat(64)}`);
    if (req.url === "/api/print-agent/claim") { res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ job: { id, payload: { table: "Mesa 1", operator: "Ana", changes: [{ action: "add", productId: "p", name: "Café", quantity: 1, note: "" }] } } })); return; }
    let body = ""; req.on("data", (chunk) => { body += chunk; }); req.on("end", () => { finishes.push(JSON.parse(body).state); res.writeHead(204).end(); });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const client = new PrintAgentClient({ apiUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, actorId: "owner", workspaceId: "cafe", token: "a".repeat(64) }, new LocalPrintQueue(path));
    let count = 0;
    assert.equal(await client.processNext(async (ticket) => { count++; assert.match(ticket, /AGREGAR 1 x Café/); }), "sent");
    assert.equal(await client.processNext(async () => { count++; }), "sent");
    assert.equal(count, 1); assert.deepEqual(finishes, ["sent", "sent"]);
    assert.throws(() => new PrintAgentClient({ apiUrl: "http://remote.example", actorId: "owner", workspaceId: "cafe", token: "a".repeat(64) }, new LocalPrintQueue(path)));
  } finally { await new Promise<void>((resolve) => server.close(() => resolve())); await rm(path, { recursive: true, force: true }); }
});

test("un error de impresora informa resultado incierto y no reimprime al reintentar", async () => {
  const path = await mkdtemp(join(tmpdir(), "mistro-agent-"));
  const finishes: string[] = [];
  const server = createServer((req, res) => {
    if (req.url === "/api/print-agent/claim") { res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ job: { id, payload: { table: "Mesa 1", operator: "Ana", changes: [{ action: "add", productId: "p", name: "Café", quantity: 1, note: "" }] } } })); return; }
    let body = ""; req.on("data", (chunk) => { body += chunk; }); req.on("end", () => { finishes.push(JSON.parse(body).state); res.writeHead(204).end(); });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const client = new PrintAgentClient({ apiUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, actorId: "owner", workspaceId: "cafe", token: "a".repeat(64) }, new LocalPrintQueue(path));
    let calls = 0;
    assert.equal(await client.processNext(async () => { calls++; throw new Error("Desconectada"); }), "uncertain");
    assert.equal(await client.processNext(async () => { calls++; }), "uncertain");
    assert.equal(calls, 1); assert.deepEqual(finishes, ["uncertain", "uncertain"]);
  } finally { await new Promise<void>((resolve) => server.close(() => resolve())); await rm(path, { recursive: true, force: true }); }
});
