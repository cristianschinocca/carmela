import { catalogClient } from "../catalog/catalogClient";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, ChartNoAxesCombined, ShoppingBag, UsersRound, Wallet } from "lucide-react";
import { Metric } from "../../components/shared/Operations";
import { money } from "../../data";
import { CACHE_FRESH_MS } from "../cache/workspaceCache";

async function read<T>(path: string): Promise<T> {
  const response = await fetch(path, { credentials: "same-origin", cache: "no-store" });
  if (!response.ok) throw new Error("No se pudo cargar el resumen de la cafetería.");
  return response.json() as Promise<T>;
}
const amount = (value: string) => {
  const number = Number(value);
  if (!Number.isSafeInteger(number)) throw new Error("El importe supera el máximo permitido en esta pantalla.");
  return number;
};
export function OverviewPage({ userId, period, go, openCash }: { userId: string; period: string; go: (page: string) => void; openCash: () => void }) {
  const workspaces = useQuery({ queryKey: ["workspaces", userId], staleTime: CACHE_FRESH_MS, queryFn: () => catalogClient.workspaces() });
  const active = workspaces.data?.filter(item => item.status === "active") ?? [];
  const workspace = active.length === 1 ? active[0] : active.find(item => item.id === localStorage.getItem(`mistro.pos.workspace.${userId}`));
  const from = new Date(); from.setHours(0, 0, 0, 0);
  if (period === "Ayer") from.setDate(from.getDate() - 1);
  const to = new Date(from); to.setDate(to.getDate() + 1);
  const overview = useQuery({ queryKey: ["overview", userId, workspace?.id, from.toISOString()], enabled: Boolean(workspace), staleTime: CACHE_FRESH_MS, queryFn: async () => {
    const base = `/api/workspaces/${encodeURIComponent(workspace!.id)}`;
    const query = new URLSearchParams({ from: from.toISOString(), to: to.toISOString() });
    const [summary, cash] = await Promise.all([
      read<{ total: string; count: string; covers: string }>(`${base}/pos/sales/summary?${query}`),
      read<{ expectedAmount: string; cashSales: string } | null>(`${base}/cash/current`),
    ]);
    return { total: amount(summary.total), count: amount(summary.count), covers: amount(summary.covers), cash: cash && { expected: amount(cash.expectedAmount), sales: amount(cash.cashSales) } };
  } });
  const error = workspaces.error || overview.error;
  if (error) return <div role="alert" className="grid gap-3 text-xs"><h2>Ventas del día</h2><p>{error.message}</p><button className="button w-fit" onClick={() => { void workspaces.refetch(); void overview.refetch(); }}>Reintentar</button></div>;
  if (workspaces.isPending || (workspace && overview.isPending)) return <p role="status" className="text-xs text-[var(--muted)]">Cargando resumen…</p>;
  if (!workspace || !overview.data) return <p className="text-xs text-[var(--muted)]">Seleccioná una cafetería activa en el punto de venta para ver su resumen.</p>;
  const data = overview.data;
  return <div className="grid gap-5">
    <div className="grid grid-cols-4 gap-4 max-[1000px]:grid-cols-2">
      <Metric icon={<Wallet size={19}/>} label="Ventas del día" value={money(data.total)} sub={period}/>
      <Metric icon={<ShoppingBag size={19}/>} label="Ventas registradas" value={data.count} sub="Cuentas cobradas"/>
      <Metric icon={<UsersRound size={19}/>} label="Cubiertos" value={data.covers} sub="En cuentas cobradas"/>
      <Metric icon={<ChartNoAxesCombined size={19}/>} label="Ticket promedio" value={money(data.count ? Math.round(data.total / data.count) : 0)} sub={period}/>
    </div>
    <div className="grid grid-cols-2 gap-5 max-[760px]:grid-cols-1">
      <section className="panel grid content-start gap-4"><h2>Caja del turno</h2><p className="text-xs text-[var(--muted)]">{data.cash ? "Efectivo esperado en caja" : "No hay una caja abierta."}</p>{data.cash && <><strong className="text-3xl tabular-nums">{money(data.cash.expected)}</strong><p className="text-xs text-[var(--muted)]">Ventas en efectivo: {money(data.cash.sales)}</p></>}<button className="button w-fit" onClick={openCash}>Gestionar caja <ArrowRight size={16}/></button></section>
      <section className="panel grid content-start gap-4"><h2>Mesas</h2><p className="text-xs text-[var(--muted)]">Consultá las cuentas abiertas y la distribución actual desde el punto de venta.</p><button className="button w-fit" onClick={() => go("Punto de venta")}>Gestionar mesas <ArrowRight size={16}/></button></section>
    </div>
    <button className="button w-fit" onClick={() => go("Reportes")}>Consultar reporte de ventas <ArrowRight size={16}/></button>
  </div>;
}
