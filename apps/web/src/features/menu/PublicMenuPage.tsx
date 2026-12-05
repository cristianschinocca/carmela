import { useQuery } from "@tanstack/react-query";
import { PublicMenu } from "../../components/menu/PublicMenu";
import type { Product } from "../../data";

type Menu = {
  business: { name: string; address: string; hours: string; instagram: string };
  categories: { id: string; name: string }[];
  products: { id: string; categoryId: string; name: string; description: string; price: number; image: string }[];
};

export function PublicMenuPage({ workspace, onBack, onSelect }: { workspace: string; onBack: () => void; onSelect: (product: Product) => void }) {
  const query = useQuery({ queryKey: ["public-menu", workspace], enabled: !!workspace, staleTime: 30_000, retry: false, queryFn: async () => {
    const response = await fetch(`/api/public/menu/${encodeURIComponent(workspace)}`, { credentials: "omit" });
    if (!response.ok) throw new Error("No se pudo cargar el menú.");
    return response.json() as Promise<Menu>;
  } });
  if (!workspace) return <main className="grid min-h-dvh content-center justify-items-center gap-4 p-6"><h1 className="text-xl">Menú público</h1><p>Ingresá desde el enlace de la cafetería.</p><button className="button" onClick={onBack}>Volver</button></main>;
  if (query.isPending) return <main className="grid min-h-dvh place-items-center" role="status">Cargando menú…</main>;
  if (query.isError) return <main className="grid min-h-dvh content-center justify-items-center gap-4 p-6" role="alert"><p>No se pudo cargar este menú.</p><button className="button" onClick={() => void query.refetch()}>Reintentar</button></main>;
  const { business, categories, products } = query.data;
  const mapped = products.map((product, index) => ({ ...product, id: index + 1, category: categories.find(category => category.id === product.categoryId)?.name ?? "", available: true }));
  return <PublicMenu business={business} products={mapped} categories={categories.map(category => category.name)} onBack={onBack} onSelect={onSelect}/>;
}
