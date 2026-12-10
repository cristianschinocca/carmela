export type TestTicket = { table: string; operator: string; items: Array<{ name: string; quantity: number; note?: string }> };

/** El texto se presenta como prueba para no confundirlo con una comanda enviada. */
export function formatTestTicket(ticket: TestTicket): string {
  if (!ticket.table.trim() || !ticket.operator.trim() || !ticket.items.length) throw new Error("Agregá productos antes de imprimir la prueba.");
  const lines = ticket.items.flatMap((item) => {
    if (!item.name.trim() || !Number.isSafeInteger(item.quantity) || item.quantity < 1) throw new Error("La cuenta tiene un producto inválido.");
    const clean = (value: string) => value.replace(/[\x00-\x1f\x7f-\x9f]/g, " ").replace(/\s+/g, " ").trim();
    const note = item.note && clean(item.note);
    return [`${item.quantity} x ${clean(item.name)}`, ...(note ? [`  Nota: ${note}`] : [])];
  });
  const cleanHeader = (value: string) => value.replace(/[\x00-\x1f\x7f-\x9f]/g, " ").replace(/\s+/g, " ").trim();
  return ["COMANDA DE PRUEBA", "NO ES UNA COMANDA ENVIADA", "------------------------------", `Mesa: ${cleanHeader(ticket.table)}`, `Responsable: ${cleanHeader(ticket.operator)}`, "------------------------------", ...lines, "------------------------------"].join("\n");
}

/** Usa el diálogo del navegador; no envía datos a la cola del agente. */
export function printTestTicket(ticket: TestTicket): void {
  const text = formatTestTicket(ticket);
  const target = window.open("", "_blank", "width=480,height=640");
  if (!target) throw new Error("Permití las ventanas emergentes para imprimir la prueba.");
  target.opener = null;
  target.document.title = "Comanda de prueba · Mistro";
  const style = target.document.createElement("style");
  style.textContent = "@page{margin:4mm}body{margin:0;background:white;color:black}pre{font:12px/1.4 monospace;white-space:pre-wrap;overflow-wrap:anywhere}";
  const content = target.document.createElement("pre");
  content.textContent = text;
  target.document.head.append(style);
  target.document.body.append(content);
  target.addEventListener("afterprint", () => target.close(), { once: true });
  target.focus();
  target.print();
}
