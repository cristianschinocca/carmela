import { CACHE_FRESH_MS, cachedSingleWorkspace, loadWorkspaces } from "../../features/cache/workspaceCache";
import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, CalendarDays, ReceiptText, UsersRound, Wallet, ChartNoAxesCombined } from "lucide-react";
import { money, type Product } from "../../data";
import { loadSales } from "../../stores/sales";
import { DetailedSalesReport } from "./DetailedSalesReport";
import { Button } from "../ui/button";
import { Card } from "../ui/card";

type Summary = { total: number; count: number; covers: number; local: boolean };

export function SalesReports({ products, userId }: { products: Product[]; userId: string }) {
  const queryClient = useQueryClient();
  const cachedToday = () => {
    const workspace = cachedSingleWorkspace(queryClient, userId);
    if (!workspace || workspace.storageMode !== "shared") return null;
    const start = new Date(); start.setHours(0, 0, 0, 0);
    return queryClient.getQueryData<Summary>(["sales-summary", userId, workspace.id, start.toISOString()]) ?? null;
  };
  const [summary, setSummary] = useState<Summary | null>(cachedToday);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [detail, setDetail] = useState(false);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    if (detail) return;
    let active = true;
    setSummary(cachedToday()); setError(""); setRefreshing(false);
    let cacheKey: readonly unknown[] | undefined;
    void (async () => {
      const workspaces = (await loadWorkspaces(queryClient, userId)).filter((item) => item.status === "active");
      const last = localStorage.getItem(`mistro.pos.workspace.${userId}`);
      const workspace = workspaces.length === 1 ? workspaces[0] : workspaces.find((item) => item.id === last);
      if (!workspace) throw new Error("Seleccioná una cafetería en el punto de venta para consultar sus reportes.");
      const from = new Date(); from.setHours(0, 0, 0, 0);
      const to = new Date(from); to.setDate(to.getDate() + 1);
      if (workspace.storageMode === "legacy") {
        const sales = loadSales().filter((sale) => new Date(sale.closedAt) >= from && new Date(sale.closedAt) < to);
        if (active) setSummary({ total: sales.reduce((sum, sale) => sum + sale.total, 0), count: sales.length, covers: sales.reduce((sum, sale) => sum + sale.guests, 0), local: true });
        return;
      }
      if (workspace.storageMode !== "shared") throw new Error("No se pudo determinar el origen del resumen.");
      const query = new URLSearchParams({ from: from.toISOString(), to: to.toISOString() });
      cacheKey = ["sales-summary", userId, workspace.id, from.toISOString()] as const;
      const cached = queryClient.getQueryData<Summary>(cacheKey);
      if (active && cached) { setSummary(cached); setRefreshing(true); }
      const resultSummary = await queryClient.fetchQuery({ queryKey: cacheKey, staleTime: CACHE_FRESH_MS, queryFn: async () => {
      const response = await fetch(`/api/workspaces/${encodeURIComponent(workspace.id)}/pos/sales/summary?${query}`, { credentials: "same-origin", cache: "no-store" });
      if (!response.ok) throw new Error("No se pudo cargar el resumen de ventas.");
      const result = await response.json() as { total: string; count: string; covers: string };
      const values = [result.total, result.count, result.covers].map(Number);
      if (values.some((value) => !Number.isSafeInteger(value) || value < 0)) throw new Error("Los importes superan el máximo que esta pantalla puede mostrar.");
      return { total: values[0], count: values[1], covers: values[2], local: false };
      } });
      if (active) setSummary(resultSummary);
    })().catch((reason: unknown) => { if (active) { if (cacheKey) queryClient.removeQueries({ queryKey: cacheKey, exact: true }); setSummary(null); setError(reason instanceof Error ? reason.message : "No se pudo cargar el resumen."); } }).finally(() => { if (active) setRefreshing(false); });
    return () => { active = false; };
  }, [detail, userId, revision, queryClient]);

  if (detail) return <div className="grid gap-6"><Button type="button" variant="ghost" className="w-fit !px-0 text-[var(--muted)] hover:!bg-transparent hover:text-[var(--text)]" onClick={() => { setDetail(false); setRevision((value) => value + 1); }}><ArrowLeft /> Volver al resumen</Button><DetailedSalesReport products={products} userId={userId} /></div>;
  return <div className="grid gap-5">
    <div className="flex flex-wrap items-end justify-between gap-4"><div><div className="flex items-center gap-2 text-[var(--text)]"><CalendarDays size={17} className="text-[var(--brand)]" /><h2 className="text-base font-semibold">Ventas de hoy</h2></div><p className="mt-1.5 text-xs text-[var(--muted)]">Un vistazo a las cuentas cobradas durante el día.</p></div><Button type="button" variant="outline" className="h-10 !border-[var(--border)] !bg-[var(--surface)] !text-[var(--text)] hover:!bg-[var(--brand-soft)] hover:!text-[var(--brand)] transition-colors duration-150 motion-reduce:transition-none [&_svg]:transition-transform [&_svg]:duration-150 hover:[&_svg]:translate-x-0.5 motion-reduce:[&_svg]:transition-none motion-reduce:hover:[&_svg]:translate-x-0" onClick={() => setDetail(true)}>Consultar reporte <ArrowRight /></Button></div>
    {error ? <div role="alert" className="grid gap-3"><p>{error}</p><button type="button" className="button w-fit" onClick={() => setRevision((value) => value + 1)}>Reintentar</button></div> : !summary ? <p role="status">Cargando resumen…</p> : <>
      <div className="metrics !mb-0 !grid-cols-4 max-[1100px]:!grid-cols-2 max-[760px]:!gap-2.5">
        {[
          { label: "Ventas", value: money(summary.total), icon: <Wallet size={18} /> },
          { label: "Cuentas cobradas", value: summary.count.toLocaleString("es-AR"), icon: <ReceiptText size={18} /> },
          { label: "Cubiertos", value: summary.covers.toLocaleString("es-AR"), icon: <UsersRound size={18} /> },
          { label: "Ticket promedio", value: money(summary.count ? summary.total / summary.count : 0), icon: <ChartNoAxesCombined size={18} /> },
        ].map((item) => <Card key={item.label} className="!min-w-0 !gap-4 !rounded-[18px] !border-[var(--border)] !bg-[var(--surface)] !p-5 !text-[var(--text)] !shadow-none max-[760px]:!p-4"><div className="flex items-center justify-between gap-2 text-xs text-[var(--muted)]"><span>{item.label}</span><span className="grid size-9 shrink-0 place-items-center rounded-xl bg-[var(--brand-wash)] text-[var(--brand)]">{item.icon}</span></div><strong className="text-[26px] font-semibold tracking-tight tabular-nums max-[760px]:text-xl">{item.value}</strong></Card>)}
      </div>
      {refreshing && <p role="status" className="text-xs text-[var(--muted)]">Actualizando ventas…</p>}
      {summary.local && <p className="text-xs text-[var(--muted)]">El resumen corresponde a las ventas guardadas en este navegador.</p>}
    </>}
  </div>;
}
