import { useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { motion } from "motion/react";
import {
  ArrowDownRight,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Coffee,
  Package,
  ReceiptText,
  UsersRound,
  Wallet,
} from "lucide-react";
import type { Product } from "../../data";
import { money } from "../../data";
import { fadeUp, press, staggerContainer } from "../../motion";
import { loadSales, type SaleRecord, type SaleLineRecord } from "../../stores/sales";
import { catalogClient } from "../../features/catalog/catalogClient";
import { WeeklySalesChart } from "../../features/dashboard/WeeklySalesChart";

const monthFormatter = new Intl.DateTimeFormat("es-AR", {
  month: "long",
  year: "numeric",
});
const integerFormatter = new Intl.NumberFormat("es-AR");
const barRowClass = "my-[17px] flex items-center gap-3 text-[10px] max-[760px]:gap-2";
const barLabelClass = "w-[82px] shrink-0 truncate font-medium max-[760px]:w-[70px]";
const barTrackClass = "h-2 flex-1 overflow-hidden rounded-lg bg-[var(--brand-wash)] in-data-[theme=dark]:bg-[#34232b]";
const barValueClass = "min-w-[78px] text-right text-[9px] font-[550] text-[var(--text)] tabular-nums max-[760px]:min-w-[70px] max-[760px]:text-[8px]";
const performanceClass = "grid grid-cols-[27px_minmax(0,1fr)_auto] items-center gap-2.5 border-b border-[var(--border)] py-[11px] last:border-b-0";
type ReportSale = Omit<SaleRecord, "items"> & { items: Array<Omit<SaleLineRecord, "productId"> & { productId: string | number }> };
type ReportSummary = { total: number; count: number; covers: number; units: number; daily: Array<{ day: string; total: number; count: number }>; products: Array<{ name: string; category: string; quantity: number; revenue: number }>; categories: Array<{ name: string; amount: number }>; payments: Array<{ name: string; amount: number }>; unsold: Array<{ id: string; name: string; category: string }>; recent: Array<{ id: string; tableName: string; closedAt: string; guests: number; payment: string; total: number }> };

export function SalesReports({ products, userId }: { products: Product[]; userId: string }) {
  const [month, setMonth] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [sales, setSales] = useState<ReportSale[] | null>(null);
  const [reportProducts, setReportProducts] = useState(products);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [remote, setRemote] = useState(false);
  const [summary, setSummary] = useState<ReportSummary | null>(null);
  useEffect(() => {
    let active = true;
    setSales(null); setSummary(null); setError("");
    void (async () => {
      const workspaces = (await catalogClient.workspaces()).filter((item) => item.status === "active");
      const last = localStorage.getItem(`mistro.pos.workspace.${userId}`);
      const workspace = workspaces.length === 1 ? workspaces[0] : workspaces.find((item) => item.id === last);
      if (!workspace) throw new Error("Seleccioná una cafetería en el punto de venta para consultar sus reportes.");
      if (workspace.storageMode === "legacy") { if (active) { setSales(loadSales()); setReportProducts(products); setRemote(false); } return; }
      if (workspace.storageMode !== "shared") throw new Error("No se pudo determinar el origen del reporte.");
      const from = new Date(month.getFullYear(), month.getMonth(), 1), to = new Date(month.getFullYear(), month.getMonth() + 1, 1);
      const query = new URLSearchParams({ from: from.toISOString(), to: to.toISOString(), timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone });
      const response = await fetch(`/api/workspaces/${encodeURIComponent(workspace.id)}/pos/sales/report?${query}`, { credentials: "same-origin", cache: "no-store" });
      if (!response.ok) { const body = await response.json().catch(() => null) as { error?: string } | null; throw new Error(body?.error || "No se pudo cargar el reporte."); }
      const result = await response.json() as { total: string; count: string; covers: string; units: string; daily: Array<{ day: string; total: string; count: string }>; products: Array<{ name: string; category: string; quantity: string; revenue: string }>; categories: Array<{ name: string; amount: string }>; payments: Array<{ name: string; amount: string }>; unsold: ReportSummary["unsold"]; recent: Array<Omit<ReportSummary["recent"][number], "total"> & { total: string }> };
      const number = (value: string) => { const parsed = Number(value); if (!Number.isFinite(parsed) || Math.abs(parsed) > Number.MAX_SAFE_INTEGER) throw new Error("Los importes superan el máximo que esta pantalla puede mostrar."); return parsed; };
      const normalized: ReportSummary = { total: number(result.total), count: number(result.count), covers: number(result.covers), units: number(result.units), daily: result.daily.map((entry) => ({ ...entry, total: number(entry.total), count: number(entry.count) })), products: result.products.map((entry) => ({ ...entry, quantity: number(entry.quantity), revenue: number(entry.revenue) })), categories: result.categories.map((entry) => ({ ...entry, amount: number(entry.amount) })), payments: result.payments.map((entry) => ({ ...entry, amount: number(entry.amount) })), unsold: result.unsold, recent: result.recent.map((entry) => ({ ...entry, total: number(entry.total) })) };
      if (active) {
        setRemote(true);
        setSummary(normalized); setSales([]);
      }
    })().catch((reason: unknown) => { if (active) setError(reason instanceof Error ? reason.message : "No se pudo cargar el reporte."); });
    return () => { active = false; };
  }, [month, userId, products, revision]);
  const selectedSales = useMemo(
    () =>
      (sales ?? []).filter((sale) => {
        const date = new Date(sale.closedAt);
        return (
          date.getFullYear() === month.getFullYear() &&
          date.getMonth() === month.getMonth()
        );
      }),
    [sales, month],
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

  const moveMonth = (amount: number) =>
    setMonth((current) => new Date(current.getFullYear(), current.getMonth() + amount, 1));

  if (error) return <div role="alert" className="grid gap-3"><p>{error}</p><div className="flex flex-wrap gap-2"><button type="button" className="button w-fit" onClick={() => setRevision((value) => value + 1)}>Reintentar</button><button type="button" className="button w-fit" onClick={() => { const now = new Date(); setMonth(new Date(now.getFullYear(), now.getMonth(), 1)); }}>Volver al mes actual</button></div></div>;
  if (!sales) return <p role="status">Cargando reporte…</p>;

  return (
    <div className="grid gap-[18px]">
      <div className="flex items-center justify-between gap-[18px] max-[760px]:flex-col max-[760px]:items-start">
        <div>
          <p className="!text-[11px]">Seleccioná un mes para consultar los datos.</p>
        </div>
        <div className="flex items-center gap-2 rounded-[11px] border border-[var(--border)] bg-[var(--surface)] p-1 max-[760px]:self-stretch max-[760px]:justify-between" aria-label="Período del reporte">
          <motion.button className="!grid size-[30px] place-items-center rounded-lg !text-[var(--muted)] hover:!bg-[var(--brand-wash)] hover:!text-[var(--brand)]" whileTap={press} aria-label="Mes anterior" onClick={() => moveMonth(-1)}>
            <ChevronLeft size={17} />
          </motion.button>
          <strong className="min-w-[130px] text-center text-[11px] font-semibold capitalize">{monthFormatter.format(month)}</strong>
          <motion.button
            className="!grid size-[30px] place-items-center rounded-lg !text-[var(--muted)] hover:enabled:!bg-[var(--brand-wash)] hover:enabled:!text-[var(--brand)]"
            whileTap={press}
            aria-label="Mes siguiente"
            disabled={month.getFullYear() === new Date().getFullYear() && month.getMonth() === new Date().getMonth()}
            onClick={() => moveMonth(1)}
          >
            <ChevronRight size={17} />
          </motion.button>
        </div>
      </div>

      <motion.div className="metrics !mb-0 !grid-cols-4 max-[1100px]:!grid-cols-2 max-[760px]:!gap-2.5" variants={staggerContainer} initial="hidden" animate="visible">
        <ReportMetric icon={<Wallet size={18} />} label="Ventas del mes" value={money(totalSales)} detail={`${saleCount} ${saleCount === 1 ? "cuenta cerrada" : "cuentas cerradas"}`} />
        <ReportMetric icon={<UsersRound size={18} />} label="Cubiertos" value={integerFormatter.format(covers)} detail="Personas registradas en las mesas" />
        <ReportMetric icon={<ReceiptText size={18} />} label="Ticket promedio" value={money(averageTicket)} detail="Promedio por cuenta cerrada" />
        <ReportMetric icon={<Coffee size={18} />} label="Unidades vendidas" value={integerFormatter.format(itemsSold)} detail="Productos comandados y cobrados" />
      </motion.div>

      <div className="grid grid-cols-[minmax(0,1.15fr)_minmax(0,.85fr)] items-stretch gap-4 max-[1100px]:grid-cols-2 max-[760px]:grid-cols-1">
        <WeeklySalesChart key={`${month.getFullYear()}-${month.getMonth()}`} month={month} sales={selectedSales} daily={summary?.daily} />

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
          <div className="panel-heading !mb-[18px]"><div><h2>Sin ventas este mes</h2><p>Productos disponibles sin ventas en el mes.</p></div><ArrowDownRight size={17} className="text-[var(--muted)]" /></div>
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
          <div className="panel-heading !mb-[18px]"><div><h2>Medios de pago</h2><p>Cómo se cobraron las cuentas del mes.</p></div></div>
          {paymentStats.length ? paymentStats.map(([name, amount]) => (
            <div className={barRowClass} key={name}>
              <strong className={barLabelClass}>{name}</strong>
              <div className={barTrackClass}><span className="block h-full rounded-lg bg-[var(--brand)]" style={{ width: `${totalSales ? amount / totalSales * 100 : 0}%` }} /></div>
              <b className={barValueClass}>{money(amount)}</b>
            </div>
          )) : <ReportEmpty icon={<Wallet size={22} />} title="Todavía no hay cobros" copy="El desglose por medio de pago aparece al cerrar ventas." />}
        </section>

        <section className="panel min-w-0">
          <div className="panel-heading !mb-[18px]"><div><h2>Últimas cuentas del mes</h2><p>Ventas cerradas en el período seleccionado.</p></div></div>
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
    </div>
  );
}

function ReportMetric({ icon, label, value, detail }: { icon: ReactNode; label: string; value: string; detail: string }) {
  return <motion.section variants={fadeUp} className="metric !min-w-0 max-[760px]:!p-3.5"><div className="metric-label"><span>{label}</span><span className="round-icon">{icon}</span></div><strong className="metric-value !text-[25px] !whitespace-nowrap max-[760px]:!text-xl">{value}</strong><span className="metric-bottom max-[760px]:!text-[8px]">{detail}</span></motion.section>;
}

function ReportEmpty({ icon, title, copy }: { icon: ReactNode; title: string; copy: string }) {
  return <div className="flex min-h-[142px] flex-col items-center justify-center gap-[7px] text-center text-[var(--muted)] [&>svg]:mb-0.5 [&>svg]:text-[var(--brand)]">{icon}<strong className="text-[10px] text-[var(--text)]">{title}</strong><p className="max-w-[280px] !text-[9px]">{copy}</p></div>;
}
