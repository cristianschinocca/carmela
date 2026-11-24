import { useState } from "react";
import { money } from "../data";
import { accountClient, type ServerAccount } from "./serverAccountClient";
import type { OfflineSale } from "./offline/saleJournal";

export function OfflineAccountReview({ sale }: { sale: OfflineSale }) {
  const [account, setAccount] = useState<ServerAccount | null | undefined>(undefined);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const inspect = async () => {
    setLoading(true); setError("");
    try { setAccount((await accountClient.list(sale.workspace)).find((item) => item.id === sale.account.tableId) ?? null); }
    catch { setError("No se pudo consultar la mesa. Reintentá cuando haya conexión."); }
    finally { setLoading(false); }
  };
  const total = account?.items.reduce((sum, item) => sum + item.quantity * (item.unitPrice - item.unitDiscount), 0) ?? 0;
  return <section className="grid gap-3 rounded-lg border border-[var(--border)] p-4 text-sm" aria-labelledby="server-account-review-title">
    <div><h3 id="server-account-review-title" className="font-semibold">Mesa en el servidor</h3><p className="mt-1 text-[var(--muted)]">Consultá el estado actual antes de decidir cómo proceder. No se modificará ninguna cuenta.</p></div>
    <button type="button" className="button w-fit" disabled={loading} onClick={() => void inspect()}>{loading ? "Consultando…" : account === undefined ? "Consultar mesa" : "Actualizar mesa"}</button>
    {account === null && <p role="status">La mesa ya no está disponible en el servidor.</p>}
    {account && <div className="grid gap-1 border-t border-[var(--border)] pt-3"><p>{account.guests} cubiertos · {account.operator?.name ?? "Sin responsable"} · Total {money(Math.max(0, total - account.discount))}</p>{account.items.length ? <ul className="grid gap-1 text-[var(--muted)]">{account.items.map((item) => <li key={item.id}>{item.quantity} × {sale.productNames?.[item.productId] ?? "Otro producto"} · {money(item.unitPrice - item.unitDiscount)} por unidad</li>)}</ul> : <p className="text-[var(--muted)]">Sin artículos en la cuenta actual.</p>}</div>}
    {error && <p role="alert" className="text-red-500">{error}</p>}
  </section>;
}
