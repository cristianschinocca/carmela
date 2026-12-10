import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { centralDb } from "@mistro/db/central";
import { PrintAgentClient } from "../../../print-agent/src/agentClient.js";
import { LocalPrintQueue } from "../../../print-agent/src/localQueue.js";
import { withSharedWorkspace } from "../db/sharedWorkspace.js";
import { pairPrintDevice, revokePrintDevice } from "./deviceService.js";

after(() => centralDb.$disconnect());
test("la terminal autenticada entrega una comanda a través del túnel", { skip: process.env.PRINT_NGROK_TEST !== "1" }, async () => {
  const url = process.env.PRINT_NGROK_URL;
  assert.ok(url);
  const workspaceId = "mistro-print-ngrok-probe-20261210", actorId = "mistro_print_probe_user_20261210", id = randomUUID();
  const scoped = <T>(work: Parameters<typeof withSharedWorkspace<T>>[4]) => withSharedWorkspace(centralDb, actorId, workspaceId, ["owner"], work);
  const dir = await mkdtemp(join(tmpdir(), "mistro-ngrok-agent-"));
  try {
    const device = await pairPrintDevice(centralDb, actorId, workspaceId);
    await scoped((tx) => tx.sharedPrintJob.create({ data: { workspaceId, id, tableId: randomUUID(), payload: { table: "Mesa prueba", operator: "Prueba", changes: [{ action: "add", productId: "test", name: "Café", quantity: 2, note: "Sin azúcar" }] } } }));
    const agent = new PrintAgentClient({ ...device, apiUrl: url }, new LocalPrintQueue(dir));
    let printed = 0;
    assert.equal(await agent.processNext(async (ticket) => { printed++; assert.match(ticket, /AGREGAR 2 x Café/); }), "sent");
    assert.equal(printed, 1);
    const job = await scoped((tx) => tx.sharedPrintJob.findUniqueOrThrow({ where: { workspaceId_id: { workspaceId, id } } }));
    assert.equal(job.state, "sent");
    assert.equal(await agent.processNext(async () => { printed++; }), "empty");
    assert.equal(printed, 1);
  } finally {
    await revokePrintDevice(centralDb, actorId, workspaceId);
    await scoped(async (tx) => { await tx.sharedPrintJob.deleteMany({ where: { workspaceId } }); await tx.sharedPrintSettings.deleteMany({ where: { workspaceId } }); });
    await rm(dir, { recursive: true, force: true });
  }
});
