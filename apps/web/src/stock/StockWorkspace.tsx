import { useState } from "react";
import { Boxes, ChefHat, Package, Truck } from "lucide-react";
import type { Product } from "../data";
import { StockManager } from "../components/stock/StockManager";
import { ServerStockCatalog } from "../features/inventory/ServerStockCatalog";
import { ServerProductStock } from "../features/inventory/ServerProductStock";
import type { Stock } from "../stores/inventory";
import { useStockCatalog } from "./useStockCatalog";
import { Ingredients } from "./components/Ingredients";
import { Recipes } from "./components/Recipes";
import { Suppliers } from "./components/Suppliers";

type Props = { userId: string; products: Product[]; stock: Stock; onStockChange: (stock: Stock) => void; onToast: (message: string) => void };
type Section = "productos" | "insumos" | "recetas" | "proveedores";
const sections: { id: Section; label: string; icon: typeof Package }[] = [
  { id: "productos", label: "Productos", icon: Package }, { id: "insumos", label: "Insumos", icon: Boxes },
  { id: "recetas", label: "Recetas", icon: ChefHat }, { id: "proveedores", label: "Proveedores", icon: Truck },
];

export function StockWorkspace({ userId, products, stock, onStockChange, onToast }: Props) {
  const [section, setSection] = useState<Section>("productos");
  const [productSource, setProductSource] = useState<"servidor" | "local">("servidor");
  const { catalog, update, error, loading, readFailed } = useStockCatalog();
  return <div className="grid gap-4">
    <nav aria-label="Secciones de stock" className="stock-navigation">{sections.map((item) => <button key={item.id} type="button" aria-current={section === item.id ? "page" : undefined} onClick={() => setSection(item.id)}><item.icon size={16} aria-hidden="true" />{item.label}</button>)}</nav>
    {error && <p role="alert" className="rounded-lg border border-red-400/40 px-4 py-3 text-sm text-red-500">{error}</p>}
    {section === "productos" && <>
      <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--muted)]"><span>Origen de los datos</span><div role="group" aria-label="Origen de los datos" className="inline-flex gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-1">{([ ["servidor", "Cafetería"], ["local", "Datos locales"] ] as const).map(([value, label]) => <button key={value} type="button" aria-pressed={productSource === value} onClick={() => setProductSource(value)} className="rounded-md px-3 py-2 text-xs font-medium text-[var(--muted)] transition-colors hover:bg-[var(--bg)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand)] aria-pressed:!bg-[var(--brand-soft)] aria-pressed:!text-[var(--brand-deep)]">{label}</button>)}</div></div>
      {productSource === "servidor" ? <ServerProductStock userId={userId} /> : <><p className="text-sm text-[var(--muted)]">Estos datos permanecen en este navegador y todavía no se sincronizan con la cafetería.</p>{!loading && !readFailed && <StockManager products={products} stock={stock} catalog={catalog} onStockChange={onStockChange} onToast={onToast} />}</>}
    </>}
    {loading && section !== "productos" && <p role="status">Cargando stock…</p>}
    {(section === "insumos" || section === "recetas") && <>
      <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--muted)]"><span>Origen de los datos</span><div role="group" aria-label="Origen de los datos" className="inline-flex gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-1">{([ ["servidor", "Cafetería"], ["local", "Datos locales"] ] as const).map(([value, label]) => <button key={value} type="button" aria-pressed={productSource === value} onClick={() => setProductSource(value)} className="rounded-md px-3 py-2 text-xs font-medium text-[var(--muted)] transition-colors hover:bg-[var(--bg)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brand)] aria-pressed:!bg-[var(--brand-soft)] aria-pressed:!text-[var(--brand-deep)]">{label}</button>)}</div></div>
      {productSource === "servidor" ? <ServerStockCatalog userId={userId} section={section} notify={onToast} /> : !loading && !readFailed && <><p className="text-sm text-[var(--muted)]">Datos guardados solo en este navegador.</p>{section === "insumos" ? <Ingredients catalog={catalog} update={update} notify={onToast} /> : <Recipes catalog={catalog} products={products} update={update} notify={onToast} />}</>}
    </>}
    {!loading && !readFailed && section === "proveedores" && <Suppliers catalog={catalog} update={update} notify={onToast} />}
  </div>;
}
