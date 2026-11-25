import { useState } from 'react';
import { accountClient, transferKey, withSettlementLock } from './serverAccountClient';

export function TransferRecovery({ workspace, userId, onResolved }: { workspace: string; userId: string; onResolved: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const check = async () => {
    setBusy(true); setError('');
    try {
      await withSettlementLock(workspace, async () => {
        const raw = localStorage.getItem(transferKey(workspace));
        if (!raw) { onResolved(); return; }
        const pending = JSON.parse(raw) as { id?: string; userId?: string };
        if (!pending.id || pending.userId !== userId) throw new Error('Este traslado pertenece a otra sesión. Iniciá esa sesión para revisarlo.');
        const status = await accountClient.reconcileTransfer(workspace, pending.id);
        if (localStorage.getItem(transferKey(workspace)) === raw) localStorage.removeItem(transferKey(workspace));
        setNotice(status === 'completed' ? 'La operación se completó correctamente.' : 'La operación no se completó. Podés volver a intentarla.');
      });
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'No se pudo revisar el traslado.'); }
    finally { setBusy(false); }
  };
  return <section className="panel grid max-w-xl gap-4 p-6" aria-labelledby="transfer-recovery-title"><h2 id="transfer-recovery-title">Revisar operación pendiente</h2><p>La conexión se interrumpió durante un cambio de cuenta. Revisalo antes de continuar para evitar movimientos duplicados.</p>{error && <p role="alert">{error}</p>}{notice ? <><p role="status">{notice}</p><button className="button primary w-fit" onClick={onResolved}>Volver al plano</button></> : <button className="button primary w-fit" disabled={busy} onClick={() => void check()}>{busy ? 'Revisando…' : 'Revisar operación'}</button>}</section>;
}
