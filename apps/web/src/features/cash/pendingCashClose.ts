/** Impide cobrar offline sobre un turno cuyo cierre todavía no fue confirmado. */
export function hasPendingCashClose(workspace: string): boolean {
  for (const storage of [localStorage, sessionStorage]) {
    for (let index = 0; index < storage.length; index++) {
      const key = storage.key(index);
      if (!key?.startsWith('mistro.cash.pending.') || !key.endsWith(`.${workspace}`)) continue;
      try { if (JSON.parse(storage.getItem(key) ?? 'null')?.action === 'close') return true; }
      catch { return true; }
    }
  }
  return false;
}
