import type { AccountOperation } from "../serverAccountClient";

/** Solo los campos necesarios para sincronizar pueden persistirse sin conexión. */
export function offlineAccount(account: AccountOperation): AccountOperation {
  return {
    id: account.id, tableId: account.tableId, expectedVersion: account.expectedVersion,
    guests: account.guests, billRequested: account.billRequested, discount: account.discount,
    operatorId: account.operatorId,
    items: account.items.map(({ id, productId, quantity, unitPrice, unitDiscount, note }) => ({ id, productId, quantity, unitPrice, unitDiscount, note })),
  };
}
