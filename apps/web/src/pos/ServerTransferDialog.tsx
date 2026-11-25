import { useState } from 'react';
import { ArrowRightLeft, X } from 'lucide-react';
import { accountClient, transferKey, withSettlementLock, type ServerAccount, type ServerLine, type TransferOperation } from './serverAccountClient';
import { accountJournal } from './offline/accountJournal';
import { saleJournal } from './offline/saleJournal';

type Target = { account: ServerAccount; name: string };
export function ServerTransferDialog({ source, targets, canOpenCounter, line, pin, workspace, userId, onClose, onSaved }: { source: ServerAccount; targets: Target[]; canOpenCounter: boolean; line?: ServerLine; pin: string; workspace: string; userId: string; onClose: () => void; onSaved: () => void }) {
  const [targetId, setTargetId] = useState('');
  const [quantity, setQuantity] = useState(line?.quantity ?? 1);
  const [covers, setCovers] = useState(1);
  const [targetPin, setTargetPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const newCounter = targetId === '__new_counter__';
  const target = newCounter ? { id: '', clientKey: '', version: 0, guests: 0, discount: 0, billRequested: false, operator: null, items: [] } satisfies ServerAccount : targets.find((entry) => entry.account.id === targetId)?.account;
  const needsPin = !!target?.operator && target.operator.id !== source.operator?.id;
  const submit = async () => {
    if (!target || !source.operator || busy || (needsPin && targetPin.length !== 4)) return;
    setBusy(true); setError('');
    try {
      await withSettlementLock(workspace, async () => {
        if (localStorage.getItem(transferKey(workspace))) throw new Error('Hay un traslado pendiente de revisar.');
        const pending = await accountJournal.list(userId, workspace);
        if (pending.includes(source.id) || pending.includes(target.id) || (await saleJournal.list(userId, workspace)).length || await saleJournal.hasOtherUser(userId, workspace)) throw new Error('Resolvé los cambios o cobros pendientes antes de trasladar.');
        const moved = line ? [{ ...line, quantity, id: quantity === line.quantity ? line.id : crypto.randomUUID() }] : source.items;
        const remaining = line ? source.items.flatMap((item) => item.id !== line.id ? [item] : quantity < item.quantity ? [{ ...item, quantity: item.quantity - quantity }] : []) : [];
        const remainingSubtotal = remaining.reduce((sum, item) => sum + item.quantity * (item.unitPrice - item.unitDiscount), 0);
        const sourceDiscount = Math.min(source.discount, remainingSubtotal);
        const targetDiscount = target.discount + source.discount - sourceDiscount;
        const targetGuests = target.items.length ? target.guests + (line ? 0 : source.guests) : line ? covers : source.guests;
        if (target.items.length + moved.length > 500 || targetGuests > 1000 || targetDiscount > 2147483647) throw new Error('La cuenta de destino supera el límite de artículos, cubiertos o descuento.');
        const strip = (items: ServerLine[]) => items.map(({ id, productId, quantity: count, unitPrice, unitDiscount, note }) => ({ id, productId, quantity: count, unitPrice, unitDiscount, note }));
        const newCounterId = newCounter ? crypto.randomUUID() : undefined;
        const operation: TransferOperation = { id: crypto.randomUUID(), ...(newCounterId ? { newCounterId } : {}), accounts: [
          { tableId: source.id, expectedVersion: source.version, guests: remaining.length ? source.guests : 0, billRequested: false, discount: sourceDiscount, operatorId: remaining.length ? source.operator!.id : null, items: strip(remaining) },
          { tableId: newCounterId ?? target.id, expectedVersion: target.version, guests: newCounter ? 1 : targetGuests, billRequested: false, discount: targetDiscount, operatorId: target.operator?.id ?? source.operator!.id, items: strip([...target.items, ...moved]) },
        ] };
        const authorizations = [{ employeeId: source.operator!.id, pin }, ...(needsPin && target.operator ? [{ employeeId: target.operator.id, pin: targetPin }] : [])];
        localStorage.setItem(transferKey(workspace), JSON.stringify({ id: operation.id, userId }));
        try {
          await accountClient.transfer(workspace, operation, authorizations);
          localStorage.removeItem(transferKey(workspace));
          onSaved();
        } catch (reason) {
          try {
            const result = await accountClient.reconcileTransfer(workspace, operation.id);
            localStorage.removeItem(transferKey(workspace));
              if (result === 'completed') { onSaved(); return; }
          } catch { onSaved(); return; }
          throw reason;
        }
      });
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'No se pudo trasladar.'); }
    finally { setBusy(false); }
  };
  return <div className="modal-scrim line-editor-scrim" onKeyDown={(event) => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); if (!busy) onClose(); } }} onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}><section className="acrylic-modal line-editor-modal" role="dialog" aria-modal="true" aria-labelledby="transfer-title">
    <button type="button" className="modal-close" aria-label="Cerrar traslado" disabled={busy} onClick={onClose}><X size={19} /></button>
    <span className="eyebrow">TRASLADO</span><h2 id="transfer-title">{line ? 'Mover artículo' : 'Mover cuenta'}</h2>
    <label className="field line-editor-field">Mesa de destino<select value={targetId} disabled={busy} onChange={(event) => { setTargetId(event.target.value); setTargetPin(''); }}><option value="">Elegí una mesa</option>{targets.map((entry) => <option key={entry.account.id} value={entry.account.id}>{entry.name} · {entry.account.items.length ? 'Ocupada' : 'Libre'}</option>)}{canOpenCounter && <option value="__new_counter__">Nueva cuenta de mostrador</option>}</select></label>
    {line && line.quantity > 1 && <label className="field line-editor-field">Cantidad a mover<input type="number" min={1} max={line.quantity} value={quantity} onChange={(event) => setQuantity(Math.min(line.quantity, Math.max(1, Math.floor(Number(event.target.value) || 1))))} /></label>}
    {line && target && !newCounter && !target.items.length && <label className="field line-editor-field">Cubiertos de la mesa destino<input type="number" min={1} max={1000} value={covers} onChange={(event) => setCovers(Math.min(1000, Math.max(1, Math.floor(Number(event.target.value) || 1))))} /></label>}
    {needsPin && <label className="field line-editor-field">Código de {target?.operator?.name}<input type="password" inputMode="numeric" autoComplete="off" maxLength={4} value={targetPin} onChange={(event) => setTargetPin(event.target.value.replace(/\D/g, '').slice(0, 4))} /></label>}
    {error && <p role="alert" className="line-editor-error">{error}</p>}
    <div className="line-editor-actions"><button type="button" className="button" disabled={busy} onClick={onClose}>Cancelar</button><button type="button" className="button primary" disabled={!target || busy || (needsPin && targetPin.length !== 4)} onClick={() => void submit()}><ArrowRightLeft size={15} /> {busy ? 'Trasladando…' : 'Confirmar traslado'}</button></div>
  </section></div>;
}
