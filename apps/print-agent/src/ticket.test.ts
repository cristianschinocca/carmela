import assert from "node:assert/strict";
import { test } from "node:test";
import { formatKitchenTicket } from "./ticket.js";

test("formatea una comanda y elimina caracteres de control", () => {
  const result = formatKitchenTicket({ table: "Mesa 1", operator: "Ana", items: [{ name: "Café\u001b", quantity: 2, note: "Sin azúcar\nextra" }] });
  assert.match(result, /Mesa: Mesa 1/);
  assert.match(result, /2 x Café\n  Nota: Sin azúcar extra/);
  assert.ok(!result.includes("\u001b"));
});

test("rechaza comandas vacías o con cantidades inválidas", () => {
  assert.throws(() => formatKitchenTicket({ table: "1", operator: "Ana", items: [] }));
  assert.throws(() => formatKitchenTicket({ table: "1", operator: "Ana", items: [{ name: "Café", quantity: 0 }] }));
});
