import { useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { LoaderCircle, Save, Store } from "lucide-react";
import { catalogClient } from "../catalog/catalogClient";
import { CACHE_FRESH_MS } from "../cache/workspaceCache";
import { OfflineTerminalSettings } from "./OfflineTerminalSettings";
import { clearUnsavedForm } from "../auth/unsavedForms";

type Settings = { name: string; address: string; hours: string; instagram: string; version: number };
async function request(workspace: string, init?: RequestInit): Promise<Settings> {
  const response = await fetch(`/api/workspaces/${encodeURIComponent(workspace)}/settings`, { credentials: "same-origin", cache: "no-store", ...init });
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { error?: string } | null;
    throw new Error(body?.error || "No se pudieron cargar los datos del local.");
  }
  return response.json() as Promise<Settings>;
}
function BusinessForm({ userId, workspace }: { userId: string; workspace: string }) {
  const client = useQueryClient();
  const [draft, setDraft] = useState<Settings | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const query = useQuery({ queryKey: ["business-settings", userId, workspace], queryFn: () => request(workspace), staleTime: CACHE_FRESH_MS });
  const values = draft ?? query.data;
  const change = (field: keyof Omit<Settings, "version">, value: string) => { if (values) { setDraft({ ...values, [field]: value }); setMessage(""); setError(""); } };
  const save = async (event: FormEvent) => {
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement;
    if (!values || busy) return;
    setBusy(true); setError(""); setMessage("");
    try {
      const saved = await request(workspace, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(values) });
      client.setQueryData(["business-settings", userId, workspace], saved); setDraft(null); clearUnsavedForm(form); setMessage("Cambios guardados.");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "No se pudo guardar. Intentá nuevamente."); }
    finally { setBusy(false); }
  };
  return <section className="flex gap-3 pb-5" aria-labelledby="business-settings-title">
    <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-[var(--bg)] text-[var(--muted)]"><Store size={17} aria-hidden="true" /></span>
    <div className="min-w-0 flex-1"><h2 id="business-settings-title" className="text-sm font-semibold">Datos del local</h2>
      {query.isPending && <p role="status" className="mt-3 text-xs">Cargando datos…</p>}
      {query.isError && <p role="alert" className="mt-3 text-xs">No se pudieron cargar los datos. <button type="button" className="underline" onClick={() => void query.refetch()}>Reintentar</button></p>}
      {values && <form onSubmit={event => void save(event)} className="mt-4 grid gap-3">
        <fieldset disabled={busy} className="grid gap-3">
        <label className="field">Nombre del local<input required maxLength={120} value={values.name} onChange={event => change("name", event.target.value)} /></label>
        <label className="field">Dirección<input maxLength={240} value={values.address} onChange={event => change("address", event.target.value)} placeholder="Ej. Av. Vélez Sarsfield 457" /></label>
        <label className="field">Horario de atención<input maxLength={500} value={values.hours} onChange={event => change("hours", event.target.value)} placeholder="Ej. Lunes a sábado, 8 a 20 h" /></label>
        <label className="field">Instagram<input maxLength={30} value={values.instagram} onChange={event => change("instagram", event.target.value)} placeholder="Ej. carmela.salumeria" /></label>
        </fieldset>
        {error && <p role="alert" className="text-xs text-red-500">{error}</p>}{message && <p role="status" className="text-xs">{message}</p>}
        <button type="submit" className="button primary w-fit" disabled={busy || !draft}>{busy ? <LoaderCircle className="spinner" size={15}/> : <Save size={15}/>} {busy ? "Guardando…" : "Guardar cambios"}</button>
      </form>}
    </div>
  </section>;
}
export function SettingsPage({ userId }: { userId: string }) {
  const { data, isPending, isError, refetch } = useQuery({ queryKey: ["workspaces", userId], queryFn: catalogClient.workspaces, staleTime: CACHE_FRESH_MS });
  const active = data?.filter(item => item.status === "active") ?? [];
  const [selected, setSelected] = useState("");
  const workspace = active.length === 1 ? active[0].id : active.find(item => item.id === selected)?.id ?? "";
  return <div className="divide-y divide-[var(--border)]">
    {isPending && <p role="status" className="pb-5 text-xs">Cargando cafetería…</p>}
    {isError && <p role="alert" className="pb-5 text-xs">No se pudieron cargar las cafeterías. <button type="button" className="underline" onClick={() => void refetch()}>Reintentar</button></p>}
    {!isPending && !isError && !active.length && <p className="pb-5 text-xs">No hay una cafetería activa vinculada a esta cuenta.</p>}
    {active.length > 1 && <label className="field pb-4">Cafetería<select value={workspace} onChange={event => setSelected(event.target.value)}><option value="">Seleccioná una cafetería</option>{active.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>}
    {workspace && <BusinessForm key={workspace} userId={userId} workspace={workspace}/>}
    <OfflineTerminalSettings userId={userId}/>
  </div>;
}
