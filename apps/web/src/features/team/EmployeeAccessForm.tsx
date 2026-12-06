import { useState, type FormEvent } from "react";
import { KeyRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type Employee = { id: string; name: string; role: string; active: boolean; username?: string | null };

export function EmployeeAccessForm({ employees, workspace, onCreated }: { employees: Employee[]; workspace: string; onCreated: () => void }) {
  const [employeeId, setEmployeeId] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const eligible = employees.filter((employee) => ["Cajero", "Encargado"].includes(employee.role) && employee.active && !employee.username);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || !employeeId) return;
    setSaving(true); setMessage("");
    try {
      const response = await fetch(`/api/workspaces/${encodeURIComponent(workspace)}/team/employees/${encodeURIComponent(employeeId)}/access`, {
        method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ username, password }),
      });
      const body = await response.json().catch(() => ({})) as { username?: string; error?: string };
      if (!response.ok) throw new Error(body.error || "No se pudo crear el acceso.");
      setMessage(`Acceso creado: ${body.username}.`); setPassword(""); setUsername(""); setEmployeeId(""); onCreated();
    } catch (error) { setMessage(error instanceof Error ? error.message : "No se pudo crear el acceso."); }
    finally { setSaving(false); }
  }

  return <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5">
    <div className="mb-4 flex items-center gap-2"><KeyRound size={17} /><h2 className="text-sm font-semibold">Acceso individual para el equipo</h2></div>
    <form onSubmit={submit} className="flex flex-wrap items-end gap-3">
      <div className="grid min-w-48 flex-1 gap-2"><Label htmlFor="access-employee">Empleado</Label><select id="access-employee" value={employeeId} onChange={(event) => setEmployeeId(event.target.value)} required className="h-10 rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 text-sm"><option value="">Seleccioná un empleado</option>{eligible.map((employee) => <option key={employee.id} value={employee.id}>{employee.name} · {employee.role}</option>)}</select></div>
      <div className="grid min-w-40 flex-1 gap-2"><Label htmlFor="access-username">Usuario</Label><Input id="access-username" autoComplete="off" value={username} onChange={(event) => setUsername(event.target.value)} pattern="[A-Za-z0-9_-]{2,30}" placeholder="Ej. laura" required /><span className="text-xs text-[var(--muted)]">Se agregará .{workspace}</span></div>
      <div className="grid min-w-40 flex-1 gap-2"><Label htmlFor="access-password">Contraseña inicial</Label><Input id="access-password" type="password" autoComplete="new-password" minLength={12} maxLength={128} value={password} onChange={(event) => setPassword(event.target.value)} required /></div>
      <Button type="submit" disabled={saving || !eligible.length}>{saving ? "Creando…" : "Crear acceso"}</Button>
    </form>
    {message && <p role="status" className="mt-3 text-xs text-[var(--muted)]">{message}</p>}
    {!eligible.length && <p className="mt-3 text-xs text-[var(--muted)]">No hay cajeros ni encargados activos sin acceso individual.</p>}
  </section>;
}
