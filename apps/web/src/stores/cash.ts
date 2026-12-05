// Compatibilidad con registros locales anteriores; sin saldos precargados.
export const CASH_BASE_EXPECTED = 0;
export const CASH_SALES = 0;
export const OTHER_PAYMENTS = 0;

export type CashMovementKind = "proveedor" | "empleado" | "gasto" | "ajuste" | "retiro";

export type CashExpense = {
  kind?: CashMovementKind;
  direction?: "in" | "out";
  id: number;
  time: string;
  supplier: string;
  concept: string;
  category: string;
  amount: number;
  payment: "Efectivo" | "Transferencia" | "Tarjeta";
  receipt: string;
  voidedAt?: string;
  employeePayment?: {
    employeeId: number;
    type: "Sueldo" | "Adelanto" | "Otro";
    periodStart: string;
    periodEnd: string;
    paidAt: string;
  };
};

export function isCashExpense(movement: CashExpense): boolean {
  return !movement.voidedAt && movement.kind !== "ajuste" && movement.kind !== "retiro";
}

export function cashMovementImpact(movement: CashExpense): number {
  if (movement.voidedAt || movement.payment !== "Efectivo") return 0;
  return movement.direction === "in" ? movement.amount : -movement.amount;
}
