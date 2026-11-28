import { CACHE_FRESH_MS, loadWorkspaces } from "../../features/cache/workspaceCache";
import { useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { motion } from "motion/react";
import {
  ArrowDownRight,
  ArrowUpRight,
  Coffee,
  FileBarChart,
  Package,
  ReceiptText,
  UsersRound,
  Wallet,
} from "lucide-react";
import type { Product } from "../../data";
import { money } from "../../data";
import { fadeUp, staggerContainer } from "../../motion";
import { loadSales, type SaleRecord, type SaleLineRecord } from "../../stores/sales";
import { WeeklySalesChart } from "../../features/dashboard/WeeklySalesChart";
import { Button } from "../ui/button";
import { Card } from "../ui/card";
import { ReportDatePicker, dateKey } from "./ReportDatePicker";

const integerFormatter = new Intl.NumberFormat("es-AR");
const barRowClass = "my-[17px] flex items-center gap-3 text-[10px] max-[760px]:gap-2";
const barLabelClass = "w-[82px] shrink-0 truncate font-medium max-[760px]:w-[70px]";
const barTrackClass = "h-2 flex-1 overflow-hidden rounded-lg bg-[var(--brand-wash)] in-data-[theme=dark]:bg-[#34232b]";
const barValueClass = "min-w-[78px] text-right text-[9px] font-[550] text-[var(--text)] tabular-nums max-[760px]:min-w-[70px] max-[760px]:text-[8px]";
const performanceClass = "grid grid-cols-[27px_minmax(0,1fr)_auto] items-center gap-2.5 border-b border-[var(--border)] py-[11px] last:border-b-0";
type ReportSale = Omit<SaleRecord, "items"> & { items: Array<Omit<SaleLineRecord, "productId"> & { productId: string | number }> };
type ReportSummary = { total: number; count: number; covers: number; units: number; daily: Array<{ day: string; total: number; count: number }>; products: Array<{ name: string; category: string; quantity: number; revenue: number }>; categories: Array<{ name: string; amount: number }>; payments: Array<{ name: string; amount: number }>; unsold: Array<{ id: string; name: string; category: string }>; recent: Array<{ id: string; tableName: string; closedAt: string; guests: number; payment: string; total: number }> };

type Period = "day" | "week" | "month" | "range";
function periodBounds(anchor: Date, period: Period) {
  const start = new Date(anchor.getFullYear(), anchor.getMonth(), period === "month" ? 1 : anchor.getDate());
  if (period === "week") start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
  const end = new Date(start);
  if (period === "month") end.setMonth(end.getMonth() + 1); else end.setDate(end.getDate() + (period === "week" ? 7 : 1));
  return { start, end };
}
export function DetailedSalesReport({ products, userId }: { products: Product[]; userId: string }) {
  const queryClient = useQueryClient();
  const [anchor, setAnchor] = useState(() => new Date());
  const [period, setPeriod] = useState<Period>("day");
  const [rangeEnd, setRangeEnd] = useState(() => new Date());
  const [selection, setSelection] = useState<{ start: Date; end: Date; period: Period } | null>(null);
  const bounds = period === "range" ? { start: new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate()), end: new Date(rangeEnd.getFullYear(), rangeEnd.getMonth(), rangeEnd.getDate() + 1) } : periodBounds(anchor, period);
  const rangeError = period === "range" && (bounds.end <= bounds.start ? "La fecha final debe ser igual o posterior a la inicial." : bounds.end.getTime() - bounds.start.getTime() > 32 * 86400000 ? "Elegí un período de hasta 32 días." : "");
  const { start, end } = selection ?? bounds;
  const [sales, setSales] = useState<ReportSale[] | null>(null);
  const [reportProducts, setReportProducts] = useState(products);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [remote, setRemote] = useState(false);
  const [summary, setSummary] = useState<ReportSummary | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  useEffect(() => {
    if (!selection) return;
    let active = true;
    setSales(null); setSummary(null); setError(""); setRefreshing(false);
    let cacheKey: readonly unknown[] | undefined;
    void (async () => {
      const workspaces = (await loadWorkspaces(queryClient, userId)).filter((item) => item.status === "active");
      const last = localStorage.getItem(`mistro.pos.workspace.${userId}`);
      const workspace = workspaces.length === 1 ? workspaces[0] : workspaces.find((item) => item.id === last);
      if (!workspace) throw new Error("Seleccioná una cafetería en el punto de venta para consultar sus reportes.");
      if (workspace.storageMode === "legacy") { if (active) { setSales(loadSales()); setReportProducts(products); setRemote(false); } return; }
      if (workspace.storageMode !== "shared") throw new Error("No se pudo determinar el origen del reporte.");
      const query = new URLSearchParams({ from: start.toISOString(), to: end.toISOString(), timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone });
      cacheKey = ["sales-report", userId, workspace.id, query.toString()] as const;
      const cached = queryClient.getQueryData<ReportSummary>(cacheKey);
      if (active && cached) { setRemote(true); setSummary(cached); setSales([]); setRefreshing(true); }
      const normalized = await queryClient.fetchQuery({ queryKey: cacheKey, staleTime: CACHE_FRESH_MS, queryFn: async () => {
      const response = await fetch(`/api/workspaces/${encodeURIComponent(workspace.id)}/pos/sales/report?${query}`, { credentials: "same-origin", cache: "no-store" });
      if (!response.ok) { const body = await response.json().catch(() => null) as { error?: string } | null; throw new Error(body?.error || "No se pudo cargar el reporte."); }
      const result = await response.json() as { total: string; count: string; covers: string; units: string; daily: Array<{ day: string; total: string; count: string }>; products: Array<{ name: string; category: string; quantity: string; revenue: string }>; categories: Array<{ name: string; amount: string }>; payments: Array<{ name: string; amount: string }>; unsold: ReportSummary["unsold"]; recent: Array<Omit<ReportSummary["recent"][number], "total"> & { total: string }> };
      const number = (value: string) => { const parsed = Number(value); if (!Number.isFinite(parsed) || Math.abs(parsed) > Number.MAX_SAFE_INTEGER) throw new Error("Los importes superan el máximo que esta pantalla puede mostrar."); return parsed; };
      const normalized: ReportSummary = { total: number(result.total), count: number(result.count), covers: number(result.covers), units: number(result.units), daily: result.daily.map((entry) => ({ ...entry, total: number(entry.total), count: number(entry.count) })), products: result.products.map((entry) => ({ ...entry, quantity: number(entry.quantity), revenue: number(entry.revenue) })), categories: result.categories.map((entry) => ({ ...entry, amount: number(entry.amount) })), payments: result.payments.map((entry) => ({ ...entry, amount: number(entry.amount) })), unsold: result.unsold, recent: result.recent.map((entry) => ({ ...entry, total: number(entry.total) })) };
      return normalized;
      } });
      if (active) {
        setRemote(true);
        setSummary(normalized); setSales([]);
      }
    })().catch((reason: unknown) => { if (active) { if (cacheKey) queryClient.removeQueries({ queryKey: cacheKey, exact: true }); setSummary(null); setSales(null); setError(reason instanceof Error ? reason.message : "No se pudo cargar el reporte."); } }).finally(() => { if (active) setRefreshing(false); });
    return () => { active = false; };
  }, [selection, start, end, userId, products, revision, queryClient]);
  const selectedSales = useMemo(
    () =>
      (sales ?? []).filter((sale) => {
        const date = new Date(sale.closedAt);
        return date >= start && date < end;
      }),
    [sales, start, end],
  );
  const totalSales = summary?.total ?? selectedSales.reduce((sum, sale) => sum + sale.total, 0);
  const saleCount = summary?.count ?? selectedSales.length;
  const covers = summary?.covers ?? selectedSales.reduce((sum, sale) => sum + sale.guests, 0);
  const averageTicket = saleCount ? totalSales / saleCount : 0;
  const itemsSold = summary?.units ?? selectedSales.reduce(
    (sum, sale) => sum + sale.items.reduce((lineSum, line) => lineSum + line.quantity, 0),
    0,
  );
  const productStats = useMemo(() => {
    const totals = new Map<number | string, { name: string; category: string; quantity: number; revenue: number }>();
    selectedSales.forEach((sale) => {
      const gross = sale.items.reduce((sum, line) => sum + line.quantity * (line.unitPrice - (line.unitDiscount ?? 0)), 0);
      const netFactor = gross > 0 ? sale.total / gross : 1;
      sale.items.forEach((line) => {
        const current = totals.get(line.productId) ?? {
          name: line.name,
          category: line.category,
          quantity: 0,
          revenue: 0,
        };
        current.quantity += line.quantity;
        current.revenue += line.quantity * (line.unitPrice - (line.unitDiscount ?? 0)) * netFactor;
        totals.set(line.productId, current);
      });
    });
    return totals;
  }, [selectedSales]);
  const topProducts = summary?.products ?? [...productStats.values()]
    .sort((a, b) => b.quantity - a.quantity)
    .slice(0, 5);
  const categories = new Map<string, number>();
  selectedSales.forEach((sale) => {
    const gross = sale.items.reduce((sum, line) => sum + line.quantity * (line.unitPrice - (line.unitDiscount ?? 0)), 0);
    const netFactor = gross > 0 ? sale.total / gross : 1;
    sale.items.forEach((line) =>
      categories.set(
        line.category,
        (categories.get(line.category) ?? 0) + line.quantity * (line.unitPrice - (line.unitDiscount ?? 0)) * netFactor,
      ),
    );
  });
  const noSalesProducts = summary ? summary.unsold : selectedSales.length
    ? reportProducts
        .filter((product) => product.available && !productStats.has(product.id))
        .slice(0, 6)
    : [];
  const categoryStats: Array<[string, number]> = summary ? summary.categories.map((entry) => [entry.name, entry.amount]) : [...categories.entries()].sort((a, b) => b[1] - a[1]);
  const paymentStats: Array<[string, number]> = summary ? summary.payments.map((entry) => [entry.name, entry.amount]) : [...selectedSales.reduce((totals, sale) => {
    totals.set(sale.payment, (totals.get(sale.payment) ?? 0) + sale.total);
    return totals;
  }, new Map<string, number>()).entries()].sort((a, b) => b[1] - a[1]);
  const recentSales = summary?.recent ?? [...selectedSales]
    .sort((a, b) => b.closedAt.localeCompare(a.closedAt))
    .slice(0, 6);

  const daily = summary?.daily ?? (() => {
    const totals = new Map<string, { day: string; total: number; count: number }>();
    for (const sale of selectedSales) { const day = dateKey(new Date(sale.closedAt)); const entry = totals.get(day) ?? { day, total: 0, count: 0 }; entry.total += sale.total; entry.count++; totals.set(day, entry); }
    return [...totals.values()].sort((a, b) => a.day.localeCompare(b.day));
  })();

  return (
    <div className="grid gap-[18px]">
      <Card className="!gap-0 !rounded-2xl !border-[var(--border)] !bg-[var(--surface)] !p-5 !text-[var(--text)] !shadow-none sm:!p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] pb-4">
          <div><h2 className="text-sm font-semibold">Consultar reporte</h2><p className="mt-1 text-xs text-[var(--muted)]">Seleccioná el período para ver las ventas.</p></div>
          <FileBarChart size={19} className="text-[var(--muted)]" aria-hidden="true" />
        </div>
        <div className="mt-5 flex flex-wrap items-end gap-4">
          <div className="grid gap-2"><span className="text-xs font-medium text-[var(--muted)]">Período</span><div className="flex flex-wrap gap-1 rounded-lg border border-[var(--border)] bg-[var(--bg)] p-1" role="group" aria-label="Período del reporte">{([["day", "Día"], ["week", "Semana"], ["month", "Mes"], ["range", "Personalizado"]] as const).map(([value, label]) => <Button key={value} type="button" variant="ghost" size="sm" aria-pressed={period === value} className={`!h-8 !px-3 !text-xs !font-medium transition-colors duration-150 motion-reduce:transition-none ${period === value ? "!bg-[var(--brand-soft)] !text-[var(--brand-deep)]" : "!text-[var(--muted)] hover:!bg-[var(--surface)] hover:!text-[var(--text)]"}`} onClick={() => { setPeriod(value); setSelection(null); }}>{label}</Button>)}</div></div>
          <div className="grid gap-2"><span className="text-xs font-medium text-[var(--muted)]">{period === "range" ? "Desde" : "Fecha"}</span><ReportDatePicker label={period === "range" ? "Fecha inicial" : "Fecha del reporte"} value={anchor} onChange={(date) => { setAnchor(date); setSelection(null); }} /></div>
          {period === "range" && <div className="grid gap-2"><span className="text-xs font-medium text-[var(--muted)]">Hasta</span><ReportDatePicker label="Fecha final" value={rangeEnd} onChange={(date) => { setRangeEnd(date); setSelection(null); }} /></div>}
          <Button type="button" disabled={!!rangeError} className="!h-[42px] !rounded-lg !bg-[var(--brand)] !px-4 !text-xs !font-semibold !text-white transition-[filter,transform] duration-150 hover:!brightness-110 active:scale-[.98] motion-reduce:transition-none motion-reduce:active:scale-100 max-[480px]:w-full" onClick={() => { setSales(null); setSummary(null); setError(""); setSelection({ ...bounds, period }); }}><FileBarChart /> Mostrar reporte</Button>
        </div>
        {rangeError && <p role="alert" className="mt-3 text-xs text-red-500">{rangeError}</p>}
      </Card>
      {selection && <p className="!text-[11px] text-[var(--muted)]">{new Intl.DateTimeFormat('es-AR', { dateStyle: 'medium' }).format(start)}{selection.period !== 'day' && ` – ${new Intl.DateTimeFormat('es-AR', { dateStyle: 'medium' }).format(new Date(end.getFullYear(), end.getMonth(), end.getDate() - 1))}`}</p>}
      {refreshing && <p role="status" className="text-xs text-[var(--muted)]">Actualizando reporte…</p>}
      {!selection ? null : error ? <div role="alert" className="grid gap-3"><p>{error}</p><button type="button" className="button w-fit" onClick={() => setRevision((value) => value + 1)}>Reintentar</button></div> : !sales ? <p role="status">Cargando reporte…</p> : <>
      <motion.div className="metrics !mb-0 !grid-cols-4 max-[1100px]:!grid-cols-2 max-[760px]:!gap-2.5" variants={staggerContainer} initial="hidden" animate="visible">
        <ReportMetric icon={<Wallet size={18} />} label="Ventas del período" value={money(totalSales)} detail={`${saleCount} ${saleCount === 1 ? "cuenta cerrada" : "cuentas cerradas"}`} />
        <ReportMetric icon={<UsersRound size={18} />} label="Cubiertos" value={integerFormatter.format(covers)} detail="Personas registradas en las mesas" />
        <ReportMetric icon={<ReceiptText size={18} />} label="Ticket promedio" value={money(averageTicket)} detail="Promedio por cuenta cerrada" />
        <ReportMetric icon={<Coffee size={18} />} label="Unidades vendidas" value={integerFormatter.format(itemsSold)} detail="Productos comandados y cobrados" />
      </motion.div>

      <div className="grid grid-cols-[minmax(0,1.15fr)_minmax(0,.85fr)] items-stretch gap-4 max-[1100px]:grid-cols-2 max-[760px]:grid-cols-1">
        {selection.period === 'month' ? <WeeklySalesChart key={dateKey(start)} month={start} sales={selectedSales} daily={summary?.daily} /> : <section className="panel min-w-0"><div className="panel-heading !mb-[18px]"><div><h2>Ventas por día</h2><p>Facturación del período seleccionado.</p></div></div>{daily.length ? daily.map((entry) => <div key={entry.day} className="flex items-center justify-between gap-3 border-b border-[var(--border)] py-3 text-xs last:border-b-0"><span>{entry.day.split('-').reverse().join('/')} · {entry.count} {entry.count === 1 ? 'cuenta' : 'cuentas'}</span><strong>{money(entry.total)}</strong></div>) : <ReportEmpty icon={<ReceiptText size={22} />} title="Sin ventas" copy="Todavía no hay cuentas cobradas en este período." />}</section>}

        <section className="panel min-w-0">
          <div className="panel-heading !mb-[18px]"><div><h2>Ventas por categoría</h2><p>Qué parte de la facturación aporta cada rubro.</p></div></div>
          {categoryStats.length ? categoryStats.map(([name, amount]) => (
            <div className={barRowClass} key={name}>
              <strong className={barLabelClass}>{name}</strong>
              <div className={barTrackClass}><span className="block h-full rounded-lg bg-[var(--brand)]" style={{ width: `${totalSales ? amount / totalSales * 100 : 0}%` }} /></div>
              <b className={barValueClass}>{money(amount)}</b>
            </div>
          )) : <ReportEmpty icon={<Package size={22} />} title="Sin ventas por categoría" copy="El detalle se completa al cerrar cuentas." />}
        </section>

        <section className="panel min-w-0">
          <div className="panel-heading !mb-[18px]"><div><h2>Productos más vendidos</h2><p>Ordenados por unidades.</p></div><ArrowUpRight size={17} className="text-[#4d9a69]" /></div>
          {topProducts.length ? topProducts.map((product, index) => (
            <div className={performanceClass} key={product.name}>
              <span className="grid size-[25px] place-items-center rounded-lg bg-[var(--brand-wash)] text-[9px] font-bold text-[var(--brand-deep)]">{index + 1}</span>
              <div className="min-w-0"><strong className="block truncate text-[10px] font-semibold">{product.name}</strong><small className="mt-1 block truncate text-[8px] text-[var(--muted)]">{product.category} · {money(product.revenue)} vendidos</small></div>
              <b className="text-[10px] font-semibold whitespace-nowrap">{integerFormatter.format(product.quantity)} <small className="text-[8px] font-normal text-[var(--muted)]">un.</small></b>
            </div>
          )) : <ReportEmpty icon={<Coffee size={22} />} title="Sin productos vendidos" copy="Los productos aparecerán al cerrar ventas." />}
        </section>

        <section className="panel min-w-0">
          <div className="panel-heading !mb-[18px]"><div><h2>Sin ventas en el período</h2><p>Productos disponibles sin ventas en el período.</p></div><ArrowDownRight size={17} className="text-[var(--muted)]" /></div>
          {saleCount === 0 ? (
            <ReportEmpty icon={<Package size={22} />} title="Sin ventas registradas" copy="Al cerrar ventas, podrás ver qué productos quedaron sin vender." />
          ) : noSalesProducts.length ? noSalesProducts.map((product) => (
            <div className={performanceClass} key={product.id}>
              <span className="size-2 justify-self-center rounded-full border-2 border-[#c8bfc2]" />
              <div className="min-w-0"><strong className="block truncate text-[10px] font-semibold">{product.name}</strong><small className="mt-1 block truncate text-[8px] text-[var(--muted)]">{product.category}</small></div>
              <b className="text-[8px] font-[450] whitespace-nowrap text-[var(--muted)]">Sin ventas</b>
            </div>
          )) : <ReportEmpty icon={<Package size={22} />} title="Sin productos pendientes" copy="Todos los productos disponibles registraron ventas este mes." />}
        </section>

        <section className="panel min-w-0">
          <div className="panel-heading !mb-[18px]"><div><h2>Medios de pago</h2><p>Cómo se cobraron las cuentas del período.</p></div></div>
          {paymentStats.length ? paymentStats.map(([name, amount]) => (
            <div className={barRowClass} key={name}>
              <strong className={barLabelClass}>{name}</strong>
              <div className={barTrackClass}><span className="block h-full rounded-lg bg-[var(--brand)]" style={{ width: `${totalSales ? amount / totalSales * 100 : 0}%` }} /></div>
              <b className={barValueClass}>{money(amount)}</b>
            </div>
          )) : <ReportEmpty icon={<Wallet size={22} />} title="Todavía no hay cobros" copy="El desglose por medio de pago aparece al cerrar ventas." />}
        </section>

        <section className="panel min-w-0">
          <div className="panel-heading !mb-[18px]"><div><h2>Últimas cuentas</h2><p>Ventas cerradas en el período seleccionado.</p></div></div>
          {recentSales.length ? (
            <div className="grid">
              {recentSales.map((sale) => (
                <div className="grid grid-cols-[32px_minmax(0,1fr)_auto_auto] items-center gap-2.5 border-b border-[var(--border)] py-[11px] last:border-b-0 max-[760px]:grid-cols-[30px_minmax(0,1fr)_auto]" key={sale.id}>
                  <span className="grid size-[30px] place-items-center rounded-[9px] bg-[var(--brand-wash)] text-[var(--brand)]"><ReceiptText size={16} /></span>
                  <div className="min-w-0"><strong className="block truncate text-[10px]">{sale.tableName}</strong><small className="mt-[3px] block truncate text-[8px] text-[var(--muted)]">{new Intl.DateTimeFormat("es-AR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(sale.closedAt))} · {sale.guests} {sale.guests === 1 ? "cubierto" : "cubiertos"}</small></div>
                  <span className="mt-[3px] text-[8px] text-[var(--muted)] max-[760px]:hidden">{sale.payment}</span>
                  <b className="text-[10px] whitespace-nowrap">{money(sale.total)}</b>
                </div>
              ))}
            </div>
          ) : <ReportEmpty icon={<ReceiptText size={22} />} title="No hay cuentas para mostrar" copy="Las ventas cobradas van a quedar registradas en este historial." />}
        </section>
      </div>
      <p className="!text-[9px] !text-[var(--muted)] max-[760px]:!text-[8px]">Los cubiertos corresponden a las personas registradas al cobrar. {remote ? "Los datos provienen de las ventas guardadas de la cafetería." : "El historial local solo incluye ventas de este navegador."}</p>
      </>}
    </div>
  );
}

function ReportMetric({ icon, label, value, detail }: { icon: ReactNode; label: string; value: string; detail: string }) {
  return <motion.section variants={fadeUp} className="metric !min-w-0 max-[760px]:!p-3.5"><div className="metric-label"><span>{label}</span><span className="round-icon">{icon}</span></div><strong className="metric-value !text-[25px] !whitespace-nowrap max-[760px]:!text-xl">{value}</strong><span className="metric-bottom max-[760px]:!text-[8px]">{detail}</span></motion.section>;
}

function ReportEmpty({ icon, title, copy }: { icon: ReactNode; title: string; copy: string }) {
  return <div className="flex min-h-[142px] flex-col items-center justify-center gap-[7px] text-center text-[var(--muted)] [&>svg]:mb-0.5 [&>svg]:text-[var(--brand)]">{icon}<strong className="text-[10px] text-[var(--text)]">{title}</strong><p className="max-w-[280px] !text-[9px]">{copy}</p></div>;
}
