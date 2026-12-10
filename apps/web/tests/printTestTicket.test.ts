import assert from "node:assert/strict";
import { test } from "node:test";
import { formatTestTicket } from "../src/pos/printTestTicket.js";

test("la comanda de prueba incluye productos y aclaraciones sin precios ni caracteres de control", () => {
  const text = formatTestTicket({ table: "Mesa 4", operator: "Ana", items: [{ name: "Tostado\u001b", quantity: 2, note: "Sin sal\nextra" }] });
  assert.match(text, /COMANDA DE PRUEBA/);
  assert.match(text, /NO ES UNA COMANDA ENVIADA/);
  assert.match(text, /2 x Tostado\n  Nota: Sin sal extra/);
  assert.ok(!text.includes("\u001b"));
  assert.throws(() => formatTestTicket({ table: "Mesa 4", operator: "Ana", items: [] }));
});
