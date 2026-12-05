import { useQuery } from "@tanstack/react-query";
import { Package, QrCode } from "lucide-react";
import { catalogClient } from "../catalog/catalogClient";
import { CACHE_FRESH_MS } from "../cache/workspaceCache";

export function MenuAdminPage({ userId }: { userId: string }) {
  const workspaces = useQuery({ queryKey: ["workspaces", userId], staleTime: CACHE_FRESH_MS, queryFn: () => catalogClient.workspaces() });
  const active = workspaces.data?.filter(item => item.status === "active") ?? [];
  const workspace = active.length === 1 ? active[0] : active.find(item => item.id === localStorage.getItem(`mistro.pos.workspace.${userId}`));
  const catalog = useQuery({ queryKey: ["catalog", userId, workspace?.id], enabled: Boolean(workspace), staleTime: CACHE_FRESH_MS, queryFn: async () => {
    const [categories, products] = await Promise.all([catalogClient.categories(workspace!.id), catalogClient.products(workspace!.id)]);
    return { categories, products };
  } });
  if (workspaces.error || catalog.error) return <p role="alert" className="text-xs">No se pudo consultar el menú de la cafetería.</p>;
  if (workspaces.isPending || (workspace && catalog.isPending)) return <p role="status" className="text-xs">Cargando menú…</p>;
  if (!workspace || !catalog.data) return <p className="text-xs text-[var(--muted)]">Seleccioná una cafetería activa desde el punto de venta.</p>;
  return <section className="panel grid gap-4"><div className="flex items-center gap-2"><QrCode size={18}/><h2>Menú público · {workspace.name}</h2></div><p className="flex items-center gap-2 text-xs text-[var(--muted)]"><Package size={16}/>{catalog.data.products.filter(item => item.available && item.onlineVisible).length} productos visibles · {catalog.data.categories.length} categorías</p><a href={`/#menu/${encodeURIComponent(workspace.id)}`} target="_blank" rel="noopener noreferrer" className="button w-fit">Abrir menú público</a></section>;
}
