type Line = { productId: string; quantity: number; note: string };
export type CommandDelta = { productId: string; note: string; quantity: number; action: "add" | "cancel" };

/** Las divisiones y agrupaciones de líneas no son comandas nuevas. */
export function commandDiff(previous: Line[], current: Line[]): CommandDelta[] {
  const totals = (lines: Line[]) => {
    const result = new Map<string, { productId: string; note: string; quantity: number }>();
    for (const line of lines) {
      const key = JSON.stringify([line.productId, line.note]);
      const existing = result.get(key);
      if (existing) existing.quantity += line.quantity;
      else result.set(key, { productId: line.productId, note: line.note, quantity: line.quantity });
    }
    return result;
  };
  const before = totals(previous), after = totals(current), changes: CommandDelta[] = [];
  for (const [key, line] of before) {
    const difference = line.quantity - (after.get(key)?.quantity ?? 0);
    if (difference > 0) changes.push({ ...line, quantity: difference, action: "cancel" });
  }
  for (const [key, line] of after) {
    const difference = line.quantity - (before.get(key)?.quantity ?? 0);
    if (difference > 0) changes.push({ ...line, quantity: difference, action: "add" });
  }
  return changes;
}
