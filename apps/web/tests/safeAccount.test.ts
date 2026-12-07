import assert from "node:assert/strict";
import { test } from "node:test";
import { offlineAccount } from "../src/pos/offline/safeAccount";

test("la copia de una cuenta excluye PIN y campos adicionales", () => {
  const account = { id: "op", tableId: "mesa", expectedVersion: 1, guests: 2, billRequested: false, discount: 0, operatorId: "empleado", employeePin: "1937", items: [{ id: "linea", productId: "producto", quantity: 1, unitPrice: 100, unitDiscount: 0, note: "", pinHash: "secreto" }] };
  const saved = offlineAccount(account);
  assert.deepEqual(Object.keys(saved), ["id", "tableId", "expectedVersion", "guests", "billRequested", "discount", "operatorId", "items"]);
  assert.equal(JSON.stringify(saved).includes("1937"), false);
  assert.equal(JSON.stringify(saved).includes("secreto"), false);
  assert.equal(saved.items[0].unitPrice, 100);
});
