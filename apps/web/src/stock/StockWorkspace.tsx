import { useState } from "react";
import { Boxes, ChefHat, Package, Truck } from "lucide-react";
import type { Product } from "../data";
import type { Stock } from "../stores/inventory";
import { ServerStockCatalog } from "../features/inventory/ServerStockCatalog";
import { ServerProductStock } from "../features/inventory/ServerProductStock";

type Props = { userId: string; products: Product[]; stock: Stock; onStockChange: (stock: Stock) => void; onToast: (message: string) => void };
type Section = "productos" | "insumos" | "recetas" | "proveedores";
const sections = [
  { id: "productos", label: "Productos", icon: Package }, { id: "insumos", label: "Insumos", icon: Boxes },
  { id: "recetas", label: "Recetas", icon: ChefHat }, { id: "proveedores", label: "Proveedores", icon: Truck },
] as const;
export function StockWorkspace({ userId, onToast }: Props) {
  const [section, setSection] = useState<Section>("productos");
  return <div className="grid gap-4">
    <nav aria-label="Secciones de stock" className="stock-navigation">{sections.map(item => <button key={item.id} type="button" aria-current={section === item.id ? "page" : undefined} onClick={() => setSection(item.id)}><item.icon size={16} aria-hidden="true"/>{item.label}</button>)}</nav>
    {section === "productos" && <ServerProductStock userId={userId}/>}
    {(section === "insumos" || section === "recetas" || section === "proveedores") && <ServerStockCatalog userId={userId} section={section} notify={onToast}/>}
  </div>;
}
