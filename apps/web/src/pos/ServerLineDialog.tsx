import { useState } from "react";
import { BadgePercent, Check, LayoutGrid, Pencil, X } from "lucide-react";
import { money } from "../data";
import type { ServerLine } from "./serverAccountClient";

export function ServerLineDialog({ line, name, canSplit = true, onClose, onSave }: { line: ServerLine; name: string; canSplit?: boolean; onClose: () => void; onSave: (change: Pick<ServerLine, "unitPrice" | "unitDiscount" | "note">, quantity: number) => void }) {
  const [price, setPrice] = useState(String(line.unitPrice));
  const [discount, setDiscount] = useState(String(line.unitDiscount));
  const [note, setNote] = useState(line.note);
  const [quantity, setQuantity] = useState(line.quantity);
  const unitPrice = Number(price), unitDiscount = Number(discount);
  const valid = price !== "" && discount !== "" && Number.isSafeInteger(unitPrice) && unitPrice >= 0 && unitPrice <= 2147483647 && Number.isSafeInteger(unitDiscount) && unitDiscount >= 0 && unitDiscount <= unitPrice;
  return <div className="modal-scrim line-editor-scrim" onClick={onClose} onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onClose(); } }}><section className="acrylic-modal line-editor-modal line-item-modal" role="dialog" aria-modal="true" aria-labelledby="server-line-title" onClick={(event) => event.stopPropagation()}>
    <button type="button" className="modal-close" aria-label="Cerrar detalle del artículo" onClick={onClose}><X size={19} /></button>
    <span className="eyebrow">ARTÍCULO DE LA CUENTA</span><h2 id="server-line-title">{name}</h2><p className="line-editor-subtitle">{line.quantity} {line.quantity === 1 ? "unidad" : "unidades"} · {money(line.unitPrice)} por unidad</p>
    <div className="line-item-section"><div className="line-item-section-heading"><strong><BadgePercent size={16} /> Precio y descuento</strong><span>Por unidad</span></div><div className="line-price-fields">
      <label className="field line-editor-field">Precio<span className="line-money-input"><span>$</span><input autoFocus aria-label="Precio por unidad ($)" type="number" min="0" max="2147483647" step="1" value={price} onChange={(event) => setPrice(event.target.value)} /></span></label>
      <label className="field line-editor-field">Descuento<span className="line-money-input"><span>$</span><input aria-label="Descuento por unidad ($)" type="number" min="0" step="1" value={discount} onChange={(event) => setDiscount(event.target.value)} /></span></label>
    </div><div className="line-item-price-summary"><span>Precio final por unidad</span><strong>{money(valid ? unitPrice - unitDiscount : 0)}</strong></div></div>
    <label className="field line-editor-field line-item-note"><span className="line-item-label"><Pencil size={15} /> Aclaración</span><span className="line-item-optional">Opcional</span><textarea aria-label="Aclaración" maxLength={500} value={note} onChange={(event) => setNote(event.target.value)} placeholder="Ej. sin azúcar, leche vegetal…" /></label>
    {line.quantity > 1 && <label className="line-item-quantity"><span><strong><LayoutGrid size={15} /> Aplicar cambios</strong><small>{canSplit ? "Elegí cuántas unidades modificar" : "No hay espacio para separar unidades"}</small></span><span className="line-item-quantity-input"><input aria-label="Aplicar a cuántas unidades" type="number" min={1} max={line.quantity} disabled={!canSplit} value={quantity} onChange={(event) => setQuantity(Math.min(line.quantity, Math.max(1, Math.floor(Number(event.target.value) || 1))))} /><span>de {line.quantity}</span></span></label>}
    <div className="line-editor-actions"><button type="button" className="button" onClick={onClose}>Cancelar</button><button type="button" className="button primary" disabled={!valid} onClick={() => onSave({ unitPrice, unitDiscount, note }, quantity)}><Check size={15} /> Guardar cambios</button></div>
  </section></div>;
}
