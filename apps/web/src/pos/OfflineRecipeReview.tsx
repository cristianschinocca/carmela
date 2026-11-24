import { useState } from "react";
import { AlertTriangle, ArrowRight, RefreshCw } from "lucide-react";
import type { OfflineInventory } from "./serverAccountClient";
import { accountClient, withSettlementLock } from "./serverAccountClient";
import { posSnapshot } from "./offline/snapshot";
import { saleJournal, type OfflineSale } from "./offline/saleJournal";

function recipeText(inventory: OfflineInventory, productId: string) {
  const recipe = inventory.recipes.find((entry) => entry.productId === productId);
  if (!recipe) return "Sin receta: no se descontarán insumos.";
  return recipe.ingredients.map((line) => `${line.quantity} ${line.unit} de ${inventory.ingredients.find((item) => item.id === line.ingredientId)?.name ?? "insumo no disponible"}`).join(" · ");
}

export function OfflineRecipeReview({ sale, busy, onUpdated }: { sale: OfflineSale; busy: boolean; onUpdated: (sale: OfflineSale) => void }) {
  const [comparison, setComparison] = useState<{ original: OfflineInventory; current: OfflineInventory } | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const inspect = async () => {
    setLoading(true); setError(""); setConfirm(false);
    try {
      const [snapshot, current] = await Promise.all([posSnapshot.load(sale.userId, sale.workspace), accountClient.offlineInventory(sale.workspace)]);
      const original = snapshot?.inventory;
      if (!original || (sale.originalRecipeVersions ?? sale.recipeVersions).some((expected) => {
        const recipe = original.recipes.find((item) => item.productId === expected.productId);
        return (recipe?.id ?? null) !== expected.recipeId || (recipe?.version ?? null) !== expected.version;
      })) throw new Error("No está disponible la copia original de las recetas. El cobro permanece guardado; revisalo con soporte.");
      setComparison({ original, current });
    } catch (reason) { setError(reason instanceof Error ? reason.message : "No se pudieron consultar las recetas."); }
    finally { setLoading(false); }
  };
  const accept = async () => {
    if (!comparison || !confirm) return;
    setLoading(true); setError("");
    try {
      const versions = sale.recipeVersions.map(({ productId }) => {
        const recipe = comparison.current.recipes.find((entry) => entry.productId === productId);
        if (recipe && !recipe.id) throw new Error("La receta actual está incompleta. Volvé a consultar.");
        return { productId, recipeId: recipe?.id ?? null, version: recipe?.version ?? null };
      });
      const updated = await withSettlementLock(sale.workspace, () => saleJournal.updateRecipes(sale, versions));
      setComparison(null); setConfirm(false); onUpdated(updated);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "No se pudo guardar la revisión."); }
    finally { setLoading(false); }
  };
  return <section className="grid gap-3 rounded-lg border border-amber-500/40 bg-amber-500/5 p-4" aria-labelledby="recipe-review-title">
    <div className="flex items-start gap-2"><AlertTriangle size={18} className="mt-0.5 shrink-0 text-amber-500" aria-hidden="true" /><div><h3 id="recipe-review-title" className="text-sm font-semibold">Las recetas cambiaron</h3><p className="mt-1 text-sm text-[var(--muted)]">Compará los ingredientes usados al cobrar con los actuales. El importe de la venta no cambia.</p></div></div>
    {!comparison && <button type="button" className="button w-fit" disabled={busy || loading} onClick={() => void inspect()}><RefreshCw size={15} /> {loading ? "Consultando…" : "Comparar recetas"}</button>}
    {comparison && <>
      <div className="grid gap-3">{sale.recipeVersions.map(({ productId }) => <div key={productId} className="border-t border-[var(--border)] pt-3 text-sm"><strong>{sale.productNames?.[productId] ?? "Producto"}</strong><div className="mt-2 grid gap-2 sm:grid-cols-2"><p><span className="block text-xs text-[var(--muted)]">Al cobrar · por unidad</span>{recipeText(comparison.original, productId)}</p><p><span className="block text-xs text-[var(--muted)]">Ahora · por unidad</span>{recipeText(comparison.current, productId)}</p></div></div>)}</div>
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={confirm} onChange={(event) => setConfirm(event.target.checked)} className="mt-1" /> Entiendo que se descontarán los ingredientes actuales al sincronizar.</label>
      <div className="flex flex-wrap gap-2"><button type="button" className="button primary" disabled={!confirm || busy || loading} onClick={() => void accept()}>Usar recetas actuales <ArrowRight size={15} /></button><button type="button" className="button" disabled={loading} onClick={() => setComparison(null)}>Volver</button></div>
      <p className="text-xs text-[var(--muted)]">Después de confirmar, ingresá el código para sincronizar. Es necesario completar la sincronización antes de volver a operar sin conexión.</p>
    </>}
    {error && <p role="alert" className="text-sm text-red-500">{error}</p>}
  </section>;
}
