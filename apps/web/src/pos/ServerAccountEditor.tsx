import { useQueryClient } from "@tanstack/react-query";
import { invalidateWorkspaceViews } from "../features/cache/workspaceCache";
import { protectSessionChange } from "../features/auth/sessionTabs";
import { useEffect, useRef, useState } from "react";
import { X, KeyRound, Check, Minus, Plus, UsersRound, ChevronDown, UserRound } from "lucide-react";
import { PendingAccountReview } from "./PendingAccountReview";
import { accountDraft } from "./offline/accountDraft";
import { accountJournal } from "./offline/accountJournal";
import { saleJournal } from "./offline/saleJournal";
import { posSnapshot } from "./offline/snapshot";
import { money } from "../data";
import { printTestTicket } from "./printTestTicket";
import type { CatalogProduct } from "../features/catalog/catalogClient";
import { catalogClient, type CatalogCategory } from "../features/catalog/catalogClient";
import PosCatalog from "../components/pos/PosCatalog";
import PosAccountTicket from "../components/pos/PosAccountTicket";
import PosPaymentDialog from "../components/pos/PosPaymentDialog";
import { ServerLineDialog } from "./ServerLineDialog";
import { ServerTransferDialog } from "./ServerTransferDialog";
import EmployeePickerDialog from "../components/pos/dialogs/EmployeePickerDialog";
import CoversDialog from "../components/pos/dialogs/CoversDialog";
import EmployeePinDialog from "../components/pos/dialogs/EmployeePinDialog";
import { TEAM_ROLES, type TeamMember, type TeamRole } from "../stores/team";
import { AccountRequestError, accountClient, formatSettlementAmount, pendingSettlements, settlementKey, submitSettlement, transferKey, withSettlementLock, type AccountOperation, type SettlementOperation, type ServerAccount, type ServerEmployee, type ServerLine } from "./serverAccountClient";

type Props = { account: ServerAccount; workspace: string; userId: string; name: string; employees: ServerEmployee[]; products: CatalogProduct[]; targets?: Array<{ account: ServerAccount; name: string }>; canOpenCounter?: boolean; offline?: boolean; onClose: () => void; onSaved: () => void; onAccountSaved: () => void };
export function ServerAccountEditor(props: Props) {
  return <div className="pos-account-backdrop"><ServerAccountEditorContent {...props} /></div>;
}

function ServerAccountEditorContent({ account, workspace, userId, name, employees, products, targets = [], canOpenCounter = false, offline: disconnected = false, onClose, onSaved, onAccountSaved }: Props) {
  const queryClient = useQueryClient();
  const [fallbackOffline, setFallbackOffline] = useState(false);
  const offline = disconnected || fallbackOffline;
  const pendingKey = `mistro.pos.account.pending.${userId}.${workspace}.${account.id}`;
  const [operatorId, setOperatorId] = useState(account.operator?.id ?? "");
  const [pin, setPin] = useState("");
  const [verified, setVerified] = useState(false);
  const [entryStep, setEntryStep] = useState<"employee" | "covers" | "pin">(account.operator ? "pin" : "employee");
  const [busy, setBusy] = useState(false);
  const [savingOperation, setSavingOperation] = useState(false);
  const lock = useRef(false);
  const [error, setError] = useState("");
  const [payment, setPayment] = useState<SettlementOperation["payment"]>("Efectivo");
  const [confirmingPayment, setConfirmingPayment] = useState(false);
  const [settledTotal, setSettledTotal] = useState<string | null>(null);
  const [guests, setGuests] = useState(account.guests || (account.items.length ? 0 : 2));
  const [discount, setDiscount] = useState(account.discount);
  const [billRequested, setBillRequested] = useState(account.billRequested);
  const [items, setItems] = useState<ServerLine[]>(account.items);
  const [editingLine, setEditingLine] = useState<string | null>(null);
  const [transferLine, setTransferLine] = useState<string | null | undefined>(undefined);
  const [operatorMenuOpen, setOperatorMenuOpen] = useState(false);
  const [nextOperatorId, setNextOperatorId] = useState<string | null>(null);
  const [nextPin, setNextPin] = useState("");
  const [selectedLine, setSelectedLine] = useState<string | null>(null);
  const [discountOpen, setDiscountOpen] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [confirmExit, setConfirmExit] = useState(false);
  const [commandPinOpen, setCommandPinOpen] = useState(false);
  const [guestsOpen, setGuestsOpen] = useState(false);
  const paymentRef = useRef<HTMLElement>(null);
  const [categories, setCategories] = useState<CatalogCategory[]>([]);
  const [categoryContainer, setCategoryContainer] = useState<HTMLDivElement | null>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const [editingDraft, setEditingDraft] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [currentAccount, setCurrentAccount] = useState<ServerAccount | null | undefined>(undefined);
  const [journalReady, setJournalReady] = useState(false);
  const scope = { userId, workspace, tableId: account.id };
  useEffect(() => {
    if (offline) return;
    let active = true;
    void catalogClient.categories(workspace).then((result) => { if (active) setCategories(result); }).catch(() => {});
    return () => { active = false; };
  }, [workspace, offline]);
  useEffect(() => {
    let active = true;
    const currentScope = { userId, workspace, tableId: account.id };
    void accountJournal.migrateLegacy(currentScope, pendingKey).then(async (value) => {
      const savedDraft = await accountDraft.read(currentScope);
      if (value && savedDraft) throw new Error("Hay dos operaciones locales para esta mesa.");
      if (active) { setPending(value); setDraft(savedDraft); setJournalReady(true); }
    })
      .catch(() => { if (active) setError("No se pudo acceder al almacenamiento local. No se enviarán cambios para evitar pérdidas."); });
    return () => { active = false; };
  }, [userId, workspace, account.id, pendingKey]);
  const saved = pending ?? draft;
  const pendingOperation = (() => { try { return saved ? JSON.parse(saved) as AccountOperation : null; } catch { return null; } })();
  const modal = useRef<HTMLElement>(null);
  const employee = employees.find((person) => person.id === operatorId);
  const changed = guests !== account.guests || discount !== account.discount || billRequested !== account.billRequested || JSON.stringify(items) !== JSON.stringify(account.items);
  const subtotal = items.reduce((sum, item) => sum + item.quantity * (item.unitPrice - item.unitDiscount), 0);
  useEffect(() => protectSessionChange(async () => {
    if (lock.current) throw new Error("Esperá a que termine la operación de la mesa y volvé a intentar.");
    if (!verified || !changed || (saved && !editingDraft) || (!items.length && !account.items.length && !discount && !billRequested)) return;
    if (!journalReady || !employee) throw new Error("No se pudo preparar el borrador de la mesa.");
    const operation: AccountOperation = {
      id: pendingOperation?.id ?? crypto.randomUUID(), tableId: account.id,
      expectedVersion: pendingOperation?.expectedVersion ?? account.version,
      guests, discount, billRequested, operatorId: employee.id,
      items: items.map(({ id, productId, quantity, unitPrice, unitDiscount, note }) => ({ id, productId, quantity, unitPrice, unitDiscount, note })),
    };
    const stored = await accountDraft.save({ userId, workspace, tableId: account.id }, operation, draft);
    setDraft(stored);
  }));
  useEffect(() => { const previous = document.activeElement as HTMLElement | null; modal.current?.focus(); return () => previous?.focus({ preventScroll: true }); }, []);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape" && !event.repeat && !lock.current) { event.preventDefault(); if (commandPinOpen) { setCommandPinOpen(false); setPin(""); setError(""); } else if (nextOperatorId) { setNextOperatorId(null); setNextPin(""); setError(""); } else if (operatorMenuOpen) setOperatorMenuOpen(false); else if (transferLine !== undefined) setTransferLine(undefined); else if (editingLine) setEditingLine(null); else if (confirmingPayment) setConfirmingPayment(false); else if (guestsOpen) setGuestsOpen(false); else if (confirmExit) save(); else if (settledTotal !== null) onSaved(); else if (!verified && entryStep === "covers") setEntryStep("employee"); else if (!verified && entryStep === "pin" && !account.operator) setEntryStep("covers"); else close(true); } };
    document.addEventListener("keydown", onKey); return () => document.removeEventListener("keydown", onKey);
  });
  const verify = async () => {
    if (!employee || !journalReady || lock.current || !/^\d{4}$/.test(pin)) return;
    if (offline) { setVerified(true); return; }
    lock.current = true; setBusy(true); setError("");
    try { await accountClient.verify(workspace, employee.legacyId, pin); setVerified(true); }
    catch (reason) { if (reason instanceof TypeError) { setFallbackOffline(true); setError("No se pudo contactar al servidor. Podés continuar sin conexión; el código se verificará al sincronizar."); } else { setError(reason instanceof Error ? reason.message : "No se pudo verificar el código."); setPin(""); } }
    finally { lock.current = false; setBusy(false); }
  };
  const submitOperation = async (operation: AccountOperation) => {
    if (lock.current) return;
    lock.current = true; setBusy(true); setSavingOperation(!saved || editingDraft); setConfirmExit(false); setError("");
    try {
      const serialized = JSON.stringify(operation);
      if (offline) { if (!await posSnapshot.load(userId, workspace)) throw new Error("No hay una copia local del POS. Conectate para preparar este dispositivo."); await accountDraft.save(scope, operation, draft); onAccountSaved(); return; }
      await withSettlementLock(workspace, async () => {
        if ((await saleJournal.list(userId, workspace)).length || await saleJournal.hasOtherUser(userId, workspace)) throw new Error("Hay cobros sin conexión pendientes de sincronizar. Volvé al plano para revisarlos.");
        await accountJournal.queue(scope, operation);
        setPending(serialized);
        await accountClient.save(workspace, operation, pin);
        await accountJournal.remove(scope, serialized); setPending(null); onAccountSaved();
      });
    } catch (reason) {
      if (reason instanceof AccountRequestError && (reason.status === 409 || reason.status === 404)) {
        setConflict(true);
        try { setCurrentAccount((await accountClient.list(workspace)).find((item) => item.id === account.id) ?? null); }
        catch { setCurrentAccount(undefined); }
      }
      setError(reason instanceof TypeError ? "El guardado quedó pendiente en este dispositivo. Conectate y reintentá antes de cobrar." : reason instanceof Error ? reason.message : "No se pudo confirmar el guardado. Reintentá la misma operación.");
    } finally { lock.current = false; setBusy(false); setSavingOperation(false); }
  };
  const save = (pinConfirmed = false) => {
    if (!employee || !Number.isSafeInteger(subtotal) || !Number.isSafeInteger(guests) || guests < 0 || guests > 1000 || !Number.isSafeInteger(discount) || discount < 0 || discount > subtotal || items.some((item) => !Number.isSafeInteger(item.quantity) || item.quantity < 1 || item.quantity > 10000 || !Number.isSafeInteger(item.unitPrice) || item.unitPrice < 0 || item.unitPrice > 2147483647 || !Number.isSafeInteger(item.unitDiscount) || item.unitDiscount < 0 || item.unitDiscount > item.unitPrice)) { setError("Revisá las cantidades, los precios y el descuento."); return; }
    if (!account.operator && !pinConfirmed) { setConfirmExit(false); setError(""); setCommandPinOpen(true); return; }
    void submitOperation({ id: pendingOperation?.id ?? crypto.randomUUID(), tableId: account.id, expectedVersion: pendingOperation?.expectedVersion ?? account.version, guests, discount, billRequested, operatorId: employee.id, items: items.map(({ id, productId: product, quantity, unitPrice, unitDiscount, note }) => ({ id, productId: product, quantity, unitPrice, unitDiscount, note })) });
  };
  const confirmCommand = async () => {
    if (!employee || !/^\d{4}$/.test(pin) || lock.current) return;
    if (!offline) {
      lock.current = true; setBusy(true); setError("");
      try { await accountClient.verify(workspace, employee.legacyId, pin); }
      catch (reason) { setError(reason instanceof Error ? reason.message : "No se pudo verificar el código."); setPin(""); return; }
      finally { lock.current = false; setBusy(false); }
    }
    setCommandPinOpen(false);
    save(true);
  };
  const changeOperator = async () => {
    if (!account.operator || !nextOperatorId || !/^\d{4}$/.test(nextPin) || offline || changed || lock.current) return;
    lock.current = true; setBusy(true); setError("");
    try {
      await withSettlementLock(workspace, async () => {
        if (localStorage.getItem(transferKey(workspace))) throw new Error("Hay una operación pendiente de revisar.");
        if ((await accountJournal.list(userId, workspace)).includes(account.id) || (await saleJournal.list(userId, workspace)).length || await saleJournal.hasOtherUser(userId, workspace)) throw new Error("Resolvé los cambios o cobros pendientes antes de continuar.");
        const operation = { id: crypto.randomUUID(), tableId: account.id, expectedVersion: account.version, currentOperatorId: account.operator!.id, newOperatorId: nextOperatorId };
        localStorage.setItem(transferKey(workspace), JSON.stringify({ id: operation.id, userId }));
        try {
          await accountClient.changeOperator(workspace, operation, pin, nextPin);
          localStorage.removeItem(transferKey(workspace));
          onSaved();
        } catch (reason) {
          try {
            const result = await accountClient.reconcileTransfer(workspace, operation.id);
            localStorage.removeItem(transferKey(workspace));
            if (result === "completed") { onSaved(); return; }
          } catch { onSaved(); return; }
          throw reason;
        }
      });
    } catch (reason) { setError(reason instanceof Error ? reason.message : "No se pudo cambiar el responsable."); setNextPin(""); }
    finally { lock.current = false; setBusy(false); }
  };
  function close(fromKeyboard = false) {
    if (lock.current) return;
    if (settledTotal !== null) onSaved();
    else if (verified && (!saved || editingDraft) && changed && (items.length > 0 || account.items.length > 0 || discount > 0 || billRequested)) {
      if (fromKeyboard) setConfirmExit(true); else save();
    } else onClose();
  }
  const checkout = async () => {
    if (lock.current || !employee || (!offline && (!account.operator || changed)) || !items.length || pending || !Number.isSafeInteger(subtotal)) return;
    lock.current = true; setBusy(true); setError("");
    let key = "";
    let persisted = false;
    try {
      await withSettlementLock(workspace, async () => {
        if (offline) {
          if (!Number.isSafeInteger(guests) || guests < 0 || guests > 1000 || !Number.isSafeInteger(discount) || discount < 0 || discount > subtotal || items.some((item) => !Number.isSafeInteger(item.quantity) || item.quantity < 1 || item.quantity > 10000 || !Number.isSafeInteger(item.unitPrice) || item.unitPrice < 0 || item.unitPrice > 2147483647 || !Number.isSafeInteger(item.unitDiscount) || item.unitDiscount < 0 || item.unitDiscount > item.unitPrice)) throw new Error("Revisá las cantidades, los precios y el descuento.");
          const operation: AccountOperation = { id: pendingOperation?.id ?? crypto.randomUUID(), tableId: account.id, expectedVersion: account.version, guests, discount, billRequested: false, operatorId: employee.id, items: items.map(({ id, productId, quantity, unitPrice, unitDiscount, note }) => ({ id, productId, quantity, unitPrice, unitDiscount, note })) };
          await saleJournal.queue(scope, name, operation, payment, draft);
          setDraft(null); onSaved(); return;
        }
        if ((await saleJournal.list(userId, workspace)).length || await saleJournal.hasOtherUser(userId, workspace)) throw new Error("Hay cobros sin conexión pendientes de sincronizar. Volvé al plano para revisarlos.");
        if (await accountDraft.read(scope)) throw new Error("Hay un borrador pendiente en esta mesa. Sincronizalo antes de cobrar.");
        if (await accountJournal.read(scope)) throw new Error("Hay un guardado pendiente en esta mesa. Reabrí la cuenta para revisarlo antes de cobrar.");
        if (pendingSettlements(userId, workspace).length) throw new Error("Hay un cobro pendiente de verificar antes de continuar.");
        const expectedShiftId = await accountClient.currentShiftId(workspace);
        const operation: SettlementOperation = { id: crypto.randomUUID(), tableId: account.id, expectedVersion: account.version, payment, operatorId: employee.id, tableName: name, expectedShiftId };
        key = settlementKey(userId, workspace, operation.id);
        localStorage.setItem(key, JSON.stringify(operation));
        persisted = true;
        try {
          invalidateWorkspaceViews(queryClient, userId, workspace);
          const result = await submitSettlement(workspace, operation, pin);
          localStorage.removeItem(key);
          setSettledTotal(result.total);
        } catch (reason) {
          if (reason instanceof AccountRequestError && reason.status >= 400 && reason.status < 500) { localStorage.removeItem(key); key = ""; persisted = false; }
          throw reason;
        }
      });
    } catch (reason) {
      if (reason instanceof AccountRequestError && reason.status >= 400 && reason.status < 500) { if (key) localStorage.removeItem(key); setError(reason.message); }
      else if (persisted) { onSaved(); }
      else setError(reason instanceof Error ? reason.message : "No se pudo iniciar el cobro.");
    } finally { lock.current = false; setBusy(false); }
  };
  const retry = async () => {
    if (!saved || !pendingOperation || lock.current) return;
    if (pendingOperation.tableId !== account.id || pendingOperation.operatorId !== operatorId) {
      setConflict(true); setCurrentAccount(account);
      setError("El responsable de la cuenta cambió. Revisá el borrador y la cuenta actual."); return;
    }
    if (draft) {
      lock.current = true; setBusy(true);
      try { await accountDraft.stage(scope, draft); setDraft(null); setPending(draft); }
      catch (reason) { setError(reason instanceof Error ? reason.message : "No se pudo preparar la sincronización."); return; }
      finally { lock.current = false; setBusy(false); }
    }
    await submitOperation(pendingOperation);
  };
  const editDraft = () => {
    if (!draft || !pendingOperation || pendingOperation.tableId !== account.id) return;
    setOperatorId(pendingOperation.operatorId);
    setGuests(pendingOperation.guests); setDiscount(pendingOperation.discount); setBillRequested(pendingOperation.billRequested);
    setItems(pendingOperation.items.map((item) => ({ ...item, productLegacyId: products.find((product) => product.id === item.productId)?.legacyId ?? account.items.find((line) => line.productId === item.productId)?.productLegacyId ?? 0 })));
    setEditingDraft(true);
  };
  const discardPending = async () => {
    if (!saved || lock.current) return;
    lock.current = true; setBusy(true); setError("");
    try {
      const remaining = draft ? await accountDraft.remove(scope, draft) : await accountJournal.remove(scope, saved);
      if (remaining !== null) throw new Error("El borrador cambió en otra pestaña. Reabrí la cuenta antes de descartarlo.");
      setPending(null); setDraft(null); onSaved();
    } catch (reason) { setError(reason instanceof Error ? reason.message : "No se pudo descartar el borrador."); }
    finally { lock.current = false; setBusy(false); }
  };
  const update = (id: string, change: Partial<ServerLine>) => { setBillRequested(false); setItems((current) => current.map((item) => item.id === id ? { ...item, ...change } : item)); };
  const add = (legacyId: number) => {
    const product = products.find((item) => item.legacyId === legacyId && item.available);
    if (!product || items.length >= 500) return;
    setBillRequested(false);
    setItems((current) => [...current, { id: crypto.randomUUID(), productId: product.id, productLegacyId: product.legacyId, quantity: 1, unitPrice: product.price, unitDiscount: 0, note: "" }]);
  };
  const catalogProducts = products.map((product) => ({ ...product, id: product.legacyId, category: categories.find((category) => category.id === product.categoryId)?.name ?? "Productos" }));
  const catalogCategories = [...new Set(catalogProducts.map((product) => product.category))];
  const ticketLines = items.map((item) => { const product = catalogProducts.find((entry) => entry.id === item.productLegacyId) ?? { id: item.productLegacyId, name: "Producto no disponible", category: "", description: "", image: "", price: item.unitPrice, available: false }; return { line: { ...item, productId: item.productLegacyId, unitPrice: item.unitPrice === product.price ? undefined : item.unitPrice }, product }; });
  const ticketTable = { id: account.clientKey, name, guests, discount, billRequested, items: ticketLines.map(({ line }) => line), x: 0, y: 0, area: "" };
  const lineBeingEdited = items.find((item) => item.id === editingLine);
  const asTeamMember = (person: ServerEmployee): TeamMember => ({ id: person.legacyId, name: person.name, role: TEAM_ROLES.includes(person.role as TeamRole) ? person.role as TeamRole : "Mozo", pin: "", active: true, clockedIn: person.clockedIn ?? false });
  if (!journalReady) return error ? <div className="modal-scrim account-scrim"><section role="dialog" aria-modal="true" aria-labelledby="account-load-error" className="acrylic-modal operator-modal"><h2 id="account-load-error">No se pudo abrir la mesa</h2><p role="alert" className="mt-2 text-sm text-[var(--muted)]">{error}</p><button type="button" className="button mt-4" onClick={onClose}>Volver al plano</button></section></div> : <span className="sr-only" role="status">Preparando mesa…</span>;
  if (!verified && journalReady && entryStep === "employee") return <EmployeePickerDialog tableName={name} members={employees.map(asTeamMember)} onChoose={(member) => { const chosen = employees.find((person) => person.legacyId === member.id); if (chosen) { setOperatorId(chosen.id); setError(""); setEntryStep("covers"); } }} onClose={onClose} />;
  if (!verified && journalReady && entryStep === "covers" && employee) return <CoversDialog tableName={name} operator={asTeamMember(employee)} covers={guests} onCoversChange={setGuests} onBack={() => setEntryStep("employee")} onConfirm={() => setVerified(true)} />;
  if (!verified && journalReady && entryStep === "pin" && employee) return <EmployeePinDialog operator={asTeamMember(employee)} tableName={name} purpose="enter" pin={pin} error={error} busy={busy} offline={offline} onPinChange={setPin} onClose={() => { if (account.operator) onClose(); else setEntryStep("covers"); }} onConfirm={() => void verify()} />;
  const editingAccount = verified && (!saved || editingDraft || savingOperation) && settledTotal === null;
  return <div className={`modal-scrim account-scrim ${editingAccount ? "account-dialog-scrim" : "operator-pin-scrim"}`} onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) close(); }}>
    <section ref={modal} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="server-account-title" inert={savingOperation || undefined} className={editingAccount ? "table-account-drawer" : "acrylic-modal operator-pin-modal"}>
      <button type="button" className="modal-close" aria-label="Cerrar cuenta" disabled={busy} onClick={() => close()}><X size={19} /></button>
      <header className={editingAccount ? "account-heading" : "text-center"}><div className="account-heading-content">{!verified && <div className="operator-pin-icon"><KeyRound size={21} /></div>}<h2 id="server-account-title" className="text-xl font-semibold">{name}</h2>{editingAccount ? <div className="account-heading-meta"><div className="account-guests"><button type="button" className="account-guests-trigger" aria-label={`Editar cantidad de personas: ${guests}`} aria-expanded={guestsOpen} onClick={() => setGuestsOpen(!guestsOpen)}><UsersRound size={15} /> {guests} {guests === 1 ? "persona" : "personas"} <ChevronDown size={13} /></button>{guestsOpen && <div className="account-guests-popover" role="group" aria-label="Modificar cantidad de personas"><span>Cubiertos</span><div><button type="button" aria-label="Restar una persona" disabled={guests <= 1} onClick={() => setGuests(Math.max(1, guests - 1))}><Minus size={14} /></button><strong aria-live="polite">{guests}</strong><button type="button" aria-label="Sumar una persona" disabled={guests >= 1000} onClick={() => setGuests(Math.min(1000, guests + 1))}><Plus size={14} /></button></div></div>}</div><div className="account-operator"><button type="button" className="account-operator-trigger" aria-label="Cambiar responsable" aria-expanded={operatorMenuOpen} disabled={offline || changed || !account.operator || busy} title={changed ? "Guardá la cuenta antes de cambiar el responsable" : offline ? "Conectate para cambiar el responsable" : "Cambiar responsable"} onClick={() => setOperatorMenuOpen(!operatorMenuOpen)}><UserRound size={15} /> <span>{employee?.name} <small>· {employee?.role}</small></span><ChevronDown size={13} /></button>{operatorMenuOpen && <div className="account-operator-menu" role="group" aria-label="Elegir responsable">{employees.filter((person) => person.id !== account.operator?.id).map((person) => <button type="button" key={person.id} onClick={() => { setNextOperatorId(person.id); setNextPin(""); setError(""); setOperatorMenuOpen(false); }}><span className="account-operator-info"><strong>{person.name}</strong><small>{person.role}</small></span></button>)}</div>}</div></div> : <p className="mt-1 text-xs text-[var(--muted)]">{offline ? "Borrador local · pendiente de verificación" : "Verificar empleado"}</p>}</div>{editingAccount && <div className="account-heading-categories" ref={setCategoryContainer} />}</header>
      {error && !nextOperatorId && <p role="alert" className="mt-3 text-sm text-red-500">{error}</p>}
      {confirmExit && !savingOperation && <div role="status" className="ticket-clear-confirm"><span>Presioná Escape otra vez para guardar y salir{offline ? " en este dispositivo" : ""}.</span><button type="button" onClick={() => setConfirmExit(false)}>Seguir en la mesa</button><button type="button" disabled={busy} onClick={() => save()}>Guardar y salir</button></div>}
      {settledTotal !== null ? <div className="mt-5 grid gap-4"><p role="status" className="text-sm">Cobro registrado por {formatSettlementAmount(settledTotal)}. La mesa quedó cerrada.</p><button type="button" className="button primary w-fit" onClick={onSaved}>Volver al plano</button></div> : !verified ? <form onSubmit={(event) => { event.preventDefault(); void verify(); }} className="mt-5 grid gap-3">
        <p className="text-sm">{offline ? "Seleccioná el responsable. El código se verificará al sincronizar; este borrador no es una comanda confirmada." : "Ingresá el código del responsable para gestionar la cuenta."}</p>
        <label className="field">Responsable<select required disabled={!!account.operator || busy} value={operatorId} onChange={(event) => setOperatorId(event.target.value)}><option value="">Seleccioná un empleado</option>{employees.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}</select></label>
        {account.operator && !employee && <p role="alert" className="text-sm">El responsable está inactivo o no está disponible. No se modificó la cuenta.</p>}
        {!offline && <label className="field operator-pin-field !text-center">Código de cuatro números<span className="relative mx-auto block w-full max-w-[240px] rounded-xl focus-within:outline-2 focus-within:outline-offset-4 focus-within:outline-[var(--brand)]"><input className="!absolute !inset-0 !z-10 !h-full !w-full cursor-text !opacity-0" autoFocus type="password" inputMode="numeric" autoComplete="off" value={pin} maxLength={4} onChange={(event) => setPin(event.target.value.replace(/\D/g, "").slice(0, 4))} /><span className="grid grid-cols-4 gap-2" aria-hidden="true">{Array.from({ length: 4 }, (_, index) => <span key={index} className="grid h-13 place-items-center rounded-xl border border-[var(--border)] bg-[var(--surface)] text-xl">{index < pin.length ? "●" : <span className="text-[var(--muted)] opacity-40">·</span>}</span>)}</span></span></label>}
        <button className="button primary w-full" disabled={busy || !journalReady || !employee || (!offline && pin.length !== 4)}><Check size={16} /> Continuar</button>
      </form> : <>
        {saved && !editingDraft && !savingOperation ? pendingOperation ? <PendingAccountReview operation={pendingOperation} current={currentAccount} conflict={conflict} offline={offline} busy={busy} products={products} onRetry={() => void retry()} onDiscard={() => void discardPending()} editable={!!draft} onEdit={editDraft} /> : <p role="alert" className="mt-5 text-sm">No se puede leer el borrador. Sus datos se conservaron en este dispositivo.</p> : <div className="account-body">
          <PosCatalog products={catalogProducts} categories={catalogCategories} onAddProduct={add} categoryContainer={categoryContainer} />
          <PosAccountTicket table={ticketTable} lines={ticketLines} selectedLineId={selectedLine} onSelectLine={setSelectedLine}
            onEditLine={(line, mode) => mode === "move" ? setTransferLine(line.id) : setEditingLine(line.id)} onChangeQuantity={(id, amount) => { const item = items.find((line) => line.id === id); if (!item) return; const quantity = item.quantity + amount; setBillRequested(false); if (quantity <= 0) { setItems((current) => current.filter((line) => line.id !== id)); setSelectedLine(null); const nextSubtotal = subtotal - item.quantity * (item.unitPrice - item.unitDiscount); setDiscount(Math.min(discount, Math.max(0, nextSubtotal))); } else if (quantity <= 10000) { update(id, { quantity }); const nextSubtotal = subtotal + amount * (item.unitPrice - item.unitDiscount); setDiscount(Math.min(discount, Math.max(0, nextSubtotal))); } }}
            allowMove={!offline && !changed && !!account.operator && (targets.length > 0 || canOpenCounter)} onMoveTable={() => setTransferLine(null)} onToggleBill={() => setBillRequested(!billRequested)} onClearTable={() => { setItems([]); setDiscount(0); setBillRequested(false); setSelectedLine(null); setConfirmClear(false); }}
            discountOpen={discountOpen} onDiscountOpenChange={setDiscountOpen} confirmClear={confirmClear} onConfirmClearChange={setConfirmClear} onDiscountChange={(value) => setDiscount(Math.max(0, Math.min(subtotal, value)))} subtotal={subtotal} discount={discount} total={Math.max(0, subtotal - discount)}
            onPrintTest={() => { try { printTestTicket({ table: name, operator: employee?.name ?? "Sin asignar", items: ticketLines.map(({ line, product }) => ({ name: product.name, quantity: line.quantity, note: line.note })) }); } catch (reason) { setError(reason instanceof Error ? reason.message : "No se pudo abrir la impresión."); } }}
            checkoutDisabled={busy || !account.operator || (!offline && changed) || !Number.isSafeInteger(subtotal)} onOpenPayment={() => { setError(""); setConfirmingPayment(true); }}
            saveAction={changed && (!offline || !account.operator) ? <p className="text-xs text-[var(--muted)]">Cerrá la cuenta para guardar los cambios antes de cobrar.</p> : undefined} />
          {lineBeingEdited && <ServerLineDialog line={lineBeingEdited} name={products.find((product) => product.id === lineBeingEdited.productId)?.name ?? "Producto no disponible"} canSplit={items.length < 500} onClose={() => setEditingLine(null)} onSave={(change, quantity) => {
            const nextSubtotal = subtotal - quantity * (lineBeingEdited.unitPrice - lineBeingEdited.unitDiscount) + quantity * (change.unitPrice - change.unitDiscount);
            setDiscount(Math.min(discount, Math.max(0, nextSubtotal)));
            if (quantity < lineBeingEdited.quantity && (change.unitPrice !== lineBeingEdited.unitPrice || change.unitDiscount !== lineBeingEdited.unitDiscount || change.note !== lineBeingEdited.note)) {
              setBillRequested(false);
              setItems((current) => [...current.map((item) => item.id === lineBeingEdited.id ? { ...item, quantity: item.quantity - quantity } : item), { ...lineBeingEdited, ...change, id: crypto.randomUUID(), quantity }]);
            } else update(lineBeingEdited.id, change);
            setEditingLine(null);
          }} />}
          {nextOperatorId && employees.find((person) => person.id === nextOperatorId) && <EmployeePinDialog operator={asTeamMember(employees.find((person) => person.id === nextOperatorId)!)} tableName={name} purpose="transfer" pin={nextPin} error={error} busy={busy} onPinChange={setNextPin} onClose={() => { if (!busy) { setNextOperatorId(null); setNextPin(""); setError(""); } }} onConfirm={() => void changeOperator()} />}
          {commandPinOpen && employee && <EmployeePinDialog operator={asTeamMember(employee)} tableName={name} purpose="confirm-command" pin={pin} error={error} busy={busy} offline={offline} onPinChange={setPin} onClose={() => { if (!busy) { setCommandPinOpen(false); setPin(""); setError(""); } }} onConfirm={() => void confirmCommand()} />}
          {transferLine !== undefined && <ServerTransferDialog source={account} targets={targets} canOpenCounter={canOpenCounter} line={transferLine ? items.find((item) => item.id === transferLine) : undefined} pin={pin} workspace={workspace} userId={userId} onClose={() => setTransferLine(undefined)} onSaved={onSaved} />}
          {confirmingPayment && <PosPaymentDialog dialogRef={paymentRef} tableName={name} total={Math.max(0, subtotal - discount)} payment={payment} onPaymentChange={(method) => { if (method) setPayment(method); }} busy={busy} error={error} notice={offline ? "El cobro quedará pendiente de sincronización. El responsable deberá ingresar su código cuando vuelva la conexión." : undefined} onClose={() => { if (!busy) { setError(""); setConfirmingPayment(false); } }} onConfirm={() => void checkout()} />}
        </div>}
      </>}
    </section>
  </div>;
}
