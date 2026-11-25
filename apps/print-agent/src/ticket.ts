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
