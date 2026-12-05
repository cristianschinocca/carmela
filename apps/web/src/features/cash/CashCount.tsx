import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowLeft, Banknote, Check, ClipboardCheck, TriangleAlert } from "lucide-react";
import { Button } from "../../components/ui/button";
import { money } from "../../data";

export const CASH_DENOMINATIONS = [10, 20, 50, 100, 200, 1000, 2000, 10000, 20000] as const;
type Props = { shiftId: string; version: number; expectedAmount: string; disabled: boolean; onConfirm: (countedAmount: number, differenceReason: string, denominations: Record<string, number>) => Promise<boolean> };
export function CashCount({ shiftId, version, expectedAmount, disabled, onConfirm }: Props) {
  const [counts, setCounts] = useState<Record<string, string>>({});
  const [review, setReview] = useState(false);
  const [reason, setReason] = useState("");
  const [acknowledged, setAcknowledged] = useState(false);
  const inputs = useRef<Array<HTMLInputElement | null>>([]);
  const reviewButton = useRef<HTMLButtonElement>(null);
  useEffect(() => { setReview(false); setAcknowledged(false); }, [version, expectedAmount]);
  useEffect(() => { setCounts({}); setReason(""); setReview(false); setAcknowledged(false); }, [shiftId]);
  const values = Object.fromEntries(CASH_DENOMINATIONS.map(value => [value, Number(counts[value] || 0)]));
  const total = CASH_DENOMINATIONS.reduce((sum, value) => sum + value * values[value], 0);
  const valid = Object.values(values).every(value => Number.isSafeInteger(value) && value >= 0 && value <= 1_000_000) && Number.isSafeInteger(total) && total <= 1_000_000_000_000;
  const expected = Number(expectedAmount), difference = total - expected;
  const validExpected = Number.isSafeInteger(expected);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (disabled || !valid || !validExpected) return;
    if (!review) { setReview(true); return; }
    if (difference !== 0 && (reason.trim().length < 3 || !acknowledged)) return;
    await onConfirm(total, reason.trim(), values);
  };
  return <form onSubmit={submit} className="mt-5 grid gap-4" aria-label="Arqueo de caja">
    <div className="grid grid-cols-3 gap-2 text-xs max-[420px]:grid-cols-1">
      {[['Esperado', validExpected ? money(expected) : 'No disponible'], ['Contado', money(total)], ['Diferencia', validExpected ? money(difference) : 'No disponible']].map(([label, value]) => <div key={label} className={`rounded-lg border p-3 ${label === 'Diferencia' && difference !== 0 ? 'border-red-400/40 bg-red-500/10' : 'border-[var(--border)]'}`}><span className="text-[var(--muted)]">{label}</span><strong className="mt-1 block text-base tabular-nums">{value}</strong></div>)}
    </div>
    {!review ? <><div className="flex items-center gap-2 text-xs font-medium"><Banknote size={16}/>Conteo de billetes</div><div className="divide-y divide-[var(--border)] rounded-lg border border-[var(--border)]">
      <div className="grid grid-cols-[1fr_88px_1fr] gap-3 px-3 py-2 text-[10px] text-[var(--muted)]"><span>Billete</span><span>Cantidad</span><span className="text-right">Subtotal</span></div>
      {CASH_DENOMINATIONS.map((value, index) => <label key={value} className="grid grid-cols-[1fr_88px_1fr] items-center gap-3 px-3 py-1.5 text-xs"><span>{money(value)}</span><input ref={node => { inputs.current[index] = node; }} aria-label={`Cantidad de billetes de ${value} pesos`} type="number" inputMode="numeric" min={0} max={1_000_000} step={1} value={counts[value] ?? ''} placeholder="0" disabled={disabled} className="h-8 min-w-0 rounded-md border border-[var(--border)] bg-[var(--bg)] px-2 text-center tabular-nums" onFocus={event => event.target.select()} onChange={event => setCounts(previous => ({ ...previous, [value]: event.target.value }))} onKeyDown={event => { if (event.key !== 'Enter') return; event.preventDefault(); if (index + 1 < CASH_DENOMINATIONS.length) { inputs.current[index + 1]?.focus(); inputs.current[index + 1]?.select(); } else reviewButton.current?.focus(); }}/><span className="text-right tabular-nums text-[var(--muted)]">{money(value * values[value])}</span></label>)}
    </div></> : <div className="grid gap-4 rounded-lg border border-[var(--border)] p-4 text-xs"><h3 className="flex items-center gap-2 font-semibold"><ClipboardCheck size={17}/>Revisá el cierre</h3><p className="text-[var(--muted)]">Al confirmar se cerrará el turno de caja seleccionado.</p>{difference !== 0 && <><p role="alert" className="flex items-start gap-2 text-red-500"><TriangleAlert size={16} className="shrink-0"/>Estás por cerrar con una diferencia de {money(difference)}.</p><label className="grid gap-2">Motivo de la diferencia<textarea required minLength={3} maxLength={500} value={reason} disabled={disabled} onChange={event => setReason(event.target.value)} className="rounded-md border border-[var(--border)] bg-[var(--bg)] p-2" placeholder="Ej. Faltante detectado al contar el efectivo"/></label><label className="flex items-start gap-2"><input type="checkbox" required checked={acknowledged} disabled={disabled} onChange={event => setAcknowledged(event.target.checked)}/>Confirmo que revisé la diferencia.</label></>}</div>}
    {(!valid || !validExpected) && <p role="alert" className="text-xs text-red-500">Revisá las cantidades antes de continuar.</p>}
    <div className="flex justify-end gap-2 border-t border-[var(--border)] pt-4">{review && <Button type="button" variant="outline" className="button text-xs" disabled={disabled} onClick={() => setReview(false)}><ArrowLeft size={15}/>Volver al conteo</Button>}<Button ref={reviewButton} type="submit" className="button primary text-xs" disabled={disabled || !valid || !validExpected || (review && difference !== 0 && (!acknowledged || reason.trim().length < 3))}>{review ? <Check size={15}/> : <ClipboardCheck size={15}/>} {disabled ? 'Verificando…' : review ? 'Confirmar cierre' : 'Revisar cierre'}</Button></div>
  </form>;
}
