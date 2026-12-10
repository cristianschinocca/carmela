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

test("identifica anulaciones y limpia caracteres de control en comandas", async () => {
  const { formatCommandTicket } = await import("./ticket.js");
  const result = formatCommandTicket({ table: "Salón 1", operator: "Ana", changes: [
    { action: "cancel", productId: "1", name: "Café\u001b", quantity: 1, note: "Sin azúcar\nextra" },
    { action: "add", productId: "2", name: "Tostado", quantity: 2, note: "" },
  ] });
  assert.match(result, /ANULAR 1 x Café\n  Nota: Sin azúcar extra/);
  assert.match(result, /AGREGAR 2 x Tostado/);
  assert.ok(!result.includes("\u001b"));
  assert.throws(() => formatCommandTicket({ table: "1", operator: "Ana", changes: [] }));
});
