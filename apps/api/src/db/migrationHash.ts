import { createHash } from "node:crypto";

export function hash(value: unknown): string {
  const json = JSON.stringify(value, (_, item: unknown) => {
    if (typeof item === "bigint") return item.toString();
    if (item && typeof item === "object" && !Array.isArray(item)) {
      return Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b)));
    }
    return item;
  });
  return createHash("sha256").update(json).digest("hex");
}
