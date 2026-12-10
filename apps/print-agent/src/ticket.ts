export type KitchenTicket = {
  table: string;
  operator: string;
  items: Array<{ name: string; quantity: number; note?: string }>;
};

const clean = (value: string) => value.replace(/[\x00-\x1f\x7f-\x9f]/g, " ").replace(/\s+/g, " ").trim();

export function formatKitchenTicket(ticket: KitchenTicket): string {
  if (!clean(ticket.table) || !clean(ticket.operator) || !ticket.items.length) throw new Error("La comanda debe tener mesa, responsable y productos.");
  const lines = ticket.items.flatMap((item) => {
    if (!clean(item.name) || !Number.isSafeInteger(item.quantity) || item.quantity < 1) throw new Error("Producto o cantidad inválidos.");
    const note = item.note && clean(item.note);
    return [`${item.quantity} x ${clean(item.name)}`, ...(note ? [`  Nota: ${note}`] : [])];
  });
  return ["COMANDA DE PRUEBA", "------------------------------", `Mesa: ${clean(ticket.table)}`, `Responsable: ${clean(ticket.operator)}`, "------------------------------", ...lines, "------------------------------", "", ""].join("\n");
}

/** Formatea cambios de una cuenta para cocina, sin importes ni datos de acceso. */
export function formatCommandTicket(ticket: { table: string; operator: string; changes: import("./commandChanges.js").CommandChange[] }): string {
  if (!clean(ticket.table) || !clean(ticket.operator) || !ticket.changes.length) throw new Error("La comanda debe tener mesa, responsable y cambios.");
  const lines = ticket.changes.flatMap((change) => {
    if ((change.action !== "add" && change.action !== "cancel") || !clean(change.name) || !Number.isSafeInteger(change.quantity) || change.quantity < 1) throw new Error("Cambio de comanda inválido.");
    const note = clean(change.note);
    return [`${change.action === "cancel" ? "ANULAR" : "AGREGAR"} ${change.quantity} x ${clean(change.name)}`, ...(note ? [`  Nota: ${note}`] : [])];
  });
  return ["COMANDA", "------------------------------", `Mesa: ${clean(ticket.table)}`, `Responsable: ${clean(ticket.operator)}`, "------------------------------", ...lines, "------------------------------", "", ""].join("\n");
}
