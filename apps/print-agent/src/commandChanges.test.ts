import assert from "node:assert/strict";
import { test } from "node:test";
import { commandChanges, type CommandLine } from "./commandChanges.js";

const coffee: CommandLine = { id: "1", productId: "coffee", name: "Café", quantity: 2, note: "Sin azúcar" };
test("genera solo las diferencias de cantidad y no imprime cuentas sin cambios", () => {
  assert.deepEqual(commandChanges([coffee], [coffee]), []);
  assert.deepEqual(commandChanges([coffee], [{ ...coffee, quantity: 3 }]), [{ action: "add", productId: "coffee", name: "Café", quantity: 1, note: "Sin azúcar" }]);
  assert.deepEqual(commandChanges([coffee], [{ ...coffee, quantity: 1 }]), [{ action: "cancel", productId: "coffee", name: "Café", quantity: 1, note: "Sin azúcar" }]);
});
test("un cambio de aclaración anula la comanda anterior y envía la nueva", () => {
  const changes = commandChanges([coffee], [{ ...coffee, note: "Con leche" }]);
  assert.deepEqual(changes.map(({ action, quantity, note }) => ({ action, quantity, note })), [
    { action: "cancel", quantity: 2, note: "Sin azúcar" }, { action: "add", quantity: 2, note: "Con leche" },
  ]);
});
test("registra eliminaciones y rechaza identificadores duplicados", () => {
  assert.equal(commandChanges([coffee], [])[0].action, "cancel");
  assert.throws(() => commandChanges([], [coffee, coffee]));
});
