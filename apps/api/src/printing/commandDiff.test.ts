import assert from "node:assert/strict";
import { test } from "node:test";
import { commandDiff } from "./commandDiff.js";
const line = { productId: "p1", quantity: 2, note: "sin azúcar" };
test("comanda solo diferencias y no reimprime al dividir o agrupar líneas", () => {
  assert.deepEqual(commandDiff([line], [{ ...line, quantity: 1 }, { ...line, quantity: 1 }]), []);
  assert.deepEqual(commandDiff([line], [{ ...line, quantity: 3 }]), [{ ...line, quantity: 1, action: "add" }]);
  assert.deepEqual(commandDiff([line], []), [{ ...line, action: "cancel" }]);
});
test("cambiar aclaración anula la anterior y crea una nueva", () => {
  assert.deepEqual(commandDiff([line], [{ ...line, note: "con leche" }]), [{ ...line, action: "cancel" }, { ...line, note: "con leche", action: "add" }]);
});
