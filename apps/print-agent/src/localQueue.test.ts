import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { LocalPrintQueue } from "./localQueue.js";

const id = "2e4d8000-bd46-40b7-9ccb-03e8d3172431";
test("persiste, aísla cafeterías y no envía dos veces ante reintentos concurrentes", async () => {
  const path = await mkdtemp(join(tmpdir(), "mistro-print-"));
  try {
    const queue = new LocalPrintQueue(path), job = { id, workspaceId: "cafe-1", ticket: "Comanda" };
    await queue.enqueue(job); await queue.enqueue(job);
    await assert.rejects(queue.enqueue({ ...job, ticket: "Otra" }));
    await assert.rejects(queue.state("cafe-2", id));
    let calls = 0;
    await Promise.all([queue.send(job.workspaceId, id, async () => { calls++; }), queue.send(job.workspaceId, id, async () => { calls++; })]);
    assert.equal(calls, 1);
    assert.equal(await new LocalPrintQueue(path).state(job.workspaceId, id), "sent");
    assert.equal(await queue.send(job.workspaceId, id, async () => { calls++; }), "sent");
    assert.equal(calls, 1);
  } finally { await rm(path, { recursive: true, force: true }); }
});
test("un fallo durante el envío queda incierto y no se reimprime automáticamente", async () => {
  const path = await mkdtemp(join(tmpdir(), "mistro-print-"));
  try {
    const queue = new LocalPrintQueue(path);
    await queue.enqueue({ id, workspaceId: "cafe", ticket: "Comanda" });
    await assert.rejects(queue.send("cafe", id, async () => { throw new Error("Sin respuesta"); }));
    assert.equal(await queue.state("cafe", id), "uncertain");
    let calls = 0;
    assert.equal(await new LocalPrintQueue(path).send("cafe", id, async () => { calls++; }), "uncertain");
    assert.equal(calls, 0);
    await assert.rejects(queue.enqueue({ id: "../otro", workspaceId: "cafe", ticket: "X" }));
  } finally { await rm(path, { recursive: true, force: true }); }
});
