/** Datos mínimos de una línea guardada; el identificador identifica la línea, no el producto. */
export type CommandLine = { id: string; productId: string; name: string; quantity: number; note: string };
export type CommandChange = { action: "add" | "cancel"; productId: string; name: string; quantity: number; note: string };

function validate(lines: CommandLine[]) {
  const ids = new Set<string>();
  for (const line of lines) {
    if (!line.id || !line.productId || !line.name.trim() || !Number.isSafeInteger(line.quantity) || line.quantity < 1 || ids.has(line.id)) {
      throw new Error("Línea de comanda inválida o duplicada.");
    }
    ids.add(line.id);
  }
}

/** Compara dos versiones confirmadas de una misma cuenta; no interpreta precios ni descuentos. */
export function commandChanges(previous: CommandLine[], next: CommandLine[]): CommandChange[] {
  validate(previous);
  validate(next);
  const before = new Map(previous.map((line) => [line.id, line]));
  const after = new Map(next.map((line) => [line.id, line]));
  const changes: CommandChange[] = [];
  const append = (action: CommandChange["action"], line: CommandLine, quantity: number) => {
    if (quantity > 0) changes.push({ action, productId: line.productId, name: line.name, quantity, note: line.note });
  };
  for (const oldLine of previous) {
    const newLine = after.get(oldLine.id);
    if (!newLine || newLine.productId !== oldLine.productId || newLine.note !== oldLine.note) append("cancel", oldLine, oldLine.quantity);
    else append("cancel", oldLine, oldLine.quantity - newLine.quantity);
  }
  for (const newLine of next) {
    const oldLine = before.get(newLine.id);
    if (!oldLine || newLine.productId !== oldLine.productId || newLine.note !== oldLine.note) append("add", newLine, newLine.quantity);
    else append("add", newLine, newLine.quantity - oldLine.quantity);
  }
  return changes;
}
