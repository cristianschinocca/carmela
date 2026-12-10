import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { networkPrint } from "./networkPrint.js";
import { formatCommandTicket } from "./ticket.js";

const marker = `Prueba ${randomUUID().slice(0, 8)}`;
const ticket = formatCommandTicket({ table: marker, operator: "Ana", changes: [
  { action: "add", productId: "1", name: "Cafe", quantity: 2, note: "Sin azucar" },
  { action: "cancel", productId: "2", name: "Tostado", quantity: 1, note: "" },
] });
await networkPrint("127.0.0.1", 19100, ticket);
let found = false;
for (let attempt = 0; attempt < 30; attempt++) {
  const response = await fetch("http://127.0.0.1:13010/api/printers/default/receipts/last");
  if (response.ok) {
    const receipt = JSON.stringify(await response.json());
    if (receipt.includes(marker)) {
      assert.match(receipt, /AGREGAR 2 x Cafe/);
      assert.match(receipt, /Nota: Sin azucar/);
      assert.match(receipt, /ANULAR 1 x Tostado/);
      found = true;
      break;
    }
  }
  await new Promise((resolve) => setTimeout(resolve, 100));
}
assert.ok(found, "El emulador no mostró la comanda enviada.");
console.log("Emulador: comanda, aclaración y anulación verificadas.");
