import { useEffect, useState, type FormEvent } from "react";
import { Check, KeyRound, UserRound, X } from "lucide-react";
import { AccountRequestError, type ServerEmployee } from "./serverAccountClient";

export function CounterOpenDialog({ userId, workspace, employees, onClose, onOpened }: { userId: string; workspace: string; employees: ServerEmployee[]; onClose: () => void; onOpened: (clientKey: string) => void }) {
  const key = `mistro.pos.counter.pending.${encodeURIComponent(userId)}.${encodeURIComponent(workspace)}`;
  const [pending, setPending] = useState<{ id: string; operatorId: string } | null>(() => {
    try { return JSON.parse(localStorage.getItem(key) ?? "null") as { id: string; operatorId: string } | null; } catch { return null; }
  });
  const [operatorId, setOperatorId] = useState(pending?.operatorId ?? "");
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const employee = employees.find((person) => person.id === operatorId);
  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => { if (event.key === "Escape" && !busy) { event.preventDefault(); if (operatorId && !pending) { setOperatorId(""); setPin(""); setError(""); } else onClose(); } };
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, [busy, onClose, operatorId, pending]);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || !operatorId || !/^\d{4}$/.test(pin)) return;
    const operation = pending ?? { id: crypto.randomUUID(), operatorId };
    setBusy(true); setError("");
    try {
      localStorage.setItem(key, JSON.stringify(operation)); setPending(operation);
      const response = await fetch(`/api/workspaces/${encodeURIComponent(workspace)}/pos/counter`, { method: "POST", credentials: "same-origin", cache: "no-store", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...operation, employeePin: pin }) });
      if (!response.ok) { const body = await response.json().catch(() => null) as { error?: string } | null; throw new AccountRequestError(body?.error || "No se pudo abrir la cuenta.", response.status); }
      const result = await response.json() as { clientKey: string };
      localStorage.removeItem(key); onOpened(result.clientKey);
    } catch (reason) {
      if (reason instanceof AccountRequestError && reason.status >= 400 && reason.status < 500 && reason.status !== 429 && !pending) { localStorage.removeItem(key); setPending(null); }
      setError(reason instanceof Error ? reason.message : "No se pudo confirmar la apertura. Reintentá con el mismo responsable.");
    } finally { setBusy(false); }
  };
  return <div className="modal-scrim operator-pin-scrim" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
    <section role="dialog" aria-modal="true" aria-labelledby="counter-open-title" className={`acrylic-modal ${operatorId ? "operator-pin-modal" : "operator-modal employee-picker-modal"}`}>
      <button type="button" className="modal-close" aria-label="Cerrar" disabled={busy} onClick={onClose}><X size={19} /></button>
      {!operatorId ? <>
        <header className="operator-heading"><h2 id="counter-open-title">¿Quién va a atender?</h2><p>Elegí un empleado para abrir la cuenta de mostrador.</p></header>
        <div className="employee-picker-list">
          {employees.map((person) => <button key={person.id} type="button" className="employee-picker-item" aria-label={`Trabajar como ${person.name}`} onClick={() => { setOperatorId(person.id); setError(""); }}>
            <span className="employee-picker-square"><span className="employee-picker-initials" aria-hidden="true">{person.name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase()}</span><span className={`employee-picker-status${person.clockedIn ? " on-shift" : ""}`} aria-hidden="true" /></span><strong>{person.name}</strong>
          </button>)}
          {!employees.length && <div className="operator-empty"><UserRound size={23} /><strong>No hay empleados activos</strong><p>Creá o activá un usuario desde Equipo.</p></div>}
        </div>
      </> : <>
        <div className="operator-pin-icon"><KeyRound size={21} /></div>
        <h2 id="counter-open-title">Código de {employee?.name ?? "empleado"}</h2>
        <p>{pending ? "Hay una apertura pendiente. Confirmala con el código del mismo responsable." : "Ingresá tu código para abrir la cuenta de mostrador."}</p>
        <form onSubmit={submit}>
          <label className="field operator-pin-field !text-center">Código de cuatro dígitos
            <span className="relative mx-auto block w-full max-w-[240px] rounded-xl focus-within:outline-2 focus-within:outline-offset-4 focus-within:outline-[var(--brand)]">
              <input className="!absolute !inset-0 !z-10 !h-full !w-full cursor-text !opacity-0" autoFocus disabled={busy} aria-label="Código de cuatro dígitos" aria-invalid={Boolean(error)} aria-describedby={error ? "counter-open-error" : undefined} type="password" inputMode="numeric" autoComplete="off" maxLength={4} value={pin} onChange={(event) => setPin(event.target.value.replace(/\D/g, "").slice(0, 4))} />
              <span className="grid grid-cols-4 gap-2" aria-hidden="true">{Array.from({ length: 4 }, (_, index) => <span key={index} className={`grid h-13 place-items-center rounded-xl border text-xl font-semibold ${error ? "border-red-400 text-red-400" : "border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"}`}>{index < pin.length ? "●" : <span className="text-[var(--muted)] opacity-40">·</span>}</span>)}</span>
            </span>
          </label>
          {error && <p id="counter-open-error" role="alert" className="operator-pin-error">{error}</p>}
          <div className="operator-pin-actions"><button type="button" className="button" disabled={busy} onClick={() => { if (pending) onClose(); else { setOperatorId(""); setPin(""); setError(""); } }}>{pending ? "Volver al plano" : "Volver"}</button><button className="button primary" disabled={busy || pin.length !== 4}><Check size={16} />{busy ? "Abriendo…" : pending ? "Reintentar apertura" : "Abrir cuenta"}</button></div>
        </form>
      </>}
    </section>
  </div>;
}
