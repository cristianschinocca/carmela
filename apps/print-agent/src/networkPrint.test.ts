import assert from "node:assert/strict";
import { createServer, type AddressInfo } from "node:net";
import { test } from "node:test";
import { networkPrint } from "./networkPrint.js";

test("envía una comanda ESC/POS y limpia caracteres de control", async () => {
  const chunks: Buffer[] = [];
  let done!: () => void;
  const received = new Promise<void>((resolve) => { done = resolve; });
  const server = createServer((socket) => { socket.on("data", (part) => chunks.push(Buffer.isBuffer(part) ? part : Buffer.from(part))); socket.on("end", done); });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    await networkPrint("127.0.0.1", (server.address() as AddressInfo).port, "Café\u001b\n");
    await received;
    const output = Buffer.concat(chunks);
    assert.deepEqual([...output.subarray(0, 2)], [0x1b, 0x40]);
    assert.match(output.toString("ascii"), /Cafe\?/);
    assert.deepEqual([...output.subarray(-3)], [0x1d, 0x56, 0]);
  } finally { await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())); }
});
test("rechaza destinos y datos inválidos", async () => {
  await assert.rejects(networkPrint("invalid-host", 9100, "x"));
  await assert.rejects(networkPrint("127.0.0.1", 0, "x"));
  await assert.rejects(networkPrint("127.0.0.1", 9100, ""));
});
