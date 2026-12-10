import { Suspense, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { useQueryClient } from "@tanstack/react-query";
import { Dialog } from "radix-ui";
import {
  ShoppingBag,
  Wallet,
  Plus,
  ChevronDown,
  Clock3,
  Check,
  X,
  Menu,
  ExternalLink,
  ReceiptText,
} from "lucide-react";
import {
  money,
  type Product,
} from "./data";
import { ConnectedTablePOS } from "./pos/ConnectedTablePOS";
import { PaidTablesDialog } from "./components/pos/PaidTablesDialog";
import { StockAlerts } from "./components/stock/StockAlerts";
import { loadStock, productsWithStock, type Stock } from "./stores/inventory";
import { ConnectedCashRegister } from "./features/cash/ConnectedCashRegister";
import { LoginPage } from "./components/auth/LoginPage";
import { authClient, isSuperadmin, type SessionUser } from "./features/auth/authClient";
import { clearOfflineAccess, clearPendingSignOut, hasPendingSignOut, markPendingSignOut } from "./features/auth/offlineAccess";
import { notifySessionChange, preserveSessionChanges, subscribeSessionChange } from "./features/auth/sessionTabs";
import { hasUnsavedForms, trackUnsavedForms } from "./features/auth/unsavedForms";
import { SuperadminLoginPage } from "./features/superadmin/SuperadminLoginPage";
import { useDashboardTheme } from "./hooks/useDashboardTheme";
import {
  modalVariants,
  overlayVariants,
  pageVariants,
  toastVariants,
} from "./motion";
import { OverviewPage } from "./features/dashboard/OverviewPage";
import { WorkspaceSidebar } from "./features/shell/WorkspaceSidebar";
import { PublicMenuPage } from "./features/menu/PublicMenuPage";
import { workspaceKey } from "./features/cache/workspaceCache";
import { catalogClient, type CatalogWorkspace } from "./features/catalog/catalogClient";


import { IntegrationsPage, ServerCatalog, StockWorkspace, ServerTeamManager, ServerAttendanceManager, SalesReports, SuperadminPage, MenuAdminPage, SettingsPage, preloadSection } from "./features/shell/sectionModules";

export function App() {
  const queryClient = useQueryClient();
  const [sessionMember, setSessionMember] = useState<SessionUser | null>(null);
  const [offlineMode, setOfflineMode] = useState(false);
  const [reconnecting, setReconnecting] = useState(false);
  const [sessionLoading, setSessionLoading] = useState(true);
  const [sessionBlocked, setSessionBlocked] = useState(false);
  const [sessionChangeError, setSessionChangeError] = useState("");
  const [unsavedFormsBlocked, setUnsavedFormsBlocked] = useState(false);
  const sessionGeneration = useRef(0);
  const preserving = useRef(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [products] = useState<Product[]>([]);
  const [stock, setStock] = useState<Stock>(loadStock);
  const [categoryList] = useState<string[]>([]);
  const [page, setPage] = useState("Resumen");
  const [cashOpen, setCashOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [cashMode, setCashMode] = useState<"movements" | "count">("movements");
  const [salesOpen, setSalesOpen] = useState(false);
  const [publicView, setPublicView] = useState(location.hash === "#menu" || location.hash.startsWith("#menu/"));
  const [publicWorkspace, setPublicWorkspace] = useState(location.hash.startsWith("#menu/") ? location.hash.slice(6) : "");
  useEffect(() => {
    document.title = publicView ? "Menú digital — Mistro" : "Mistro — Gestión de cafeterías";
  }, [publicView]);
  const [publicThemeActive, setPublicThemeActive] = useState(
    location.hash === "#menu" || location.hash.startsWith("#menu/"),
  );
  const { darkMode, setDarkMode } = useDashboardTheme(publicThemeActive || !sessionMember);
  const [side, setSide] = useState(false);
  const [notice, setNotice] = useState("");
  const [period, setPeriod] = useState("Hoy");
  const [selected, setSelected] = useState<Product | null>(null);
  useEffect(() => {
    let active = true;
    const generation = sessionGeneration.current;
    const finishSignOut = async () => {
      if (!hasPendingSignOut() || !navigator.onLine) return;
      try {
        const result = await authClient.signOut();
        if (!result.error) clearPendingSignOut();
      } catch { /* Se intentará de nuevo cuando vuelva la conexión. */ }
    };
    if (hasPendingSignOut()) {
      setSessionLoading(false);
      void finishSignOut();
    } else if (!navigator.onLine) {
      setSessionLoading(false);
    } else {
      let timeout: ReturnType<typeof setTimeout>;
      const sessionTimeout = new Promise<never>((_, reject) => { timeout = setTimeout(() => reject(new Error("Tiempo de conexión agotado")), 5000); });
      void Promise.race([authClient.getSession(), sessionTimeout]).then(({ data }) => {
        if (active && generation === sessionGeneration.current) {
          setSessionMember(data?.user ?? null);
          if (isSuperadmin(data?.user ?? null)) setPage("Superadmin");
          else if (data?.user?.username) setPage("Productos");
        }
      }).catch(() => {
        if (active && generation === sessionGeneration.current) setSessionMember(null);
      }).finally(() => {
        clearTimeout(timeout);
        if (active && generation === sessionGeneration.current) setSessionLoading(false);
      });
    }
    window.addEventListener("online", finishSignOut);
    return () => { active = false; window.removeEventListener("online", finishSignOut); };
  }, []);
  useEffect(() => sessionMember ? trackUnsavedForms() : undefined, [sessionMember?.id]);
  const finishExternalSessionChange = async (discardForms = false) => {
    if (preserving.current) return;
    preserving.current = true;
    setSessionChangeError("");
    try {
      await preserveSessionChanges();
      if (!discardForms && hasUnsavedForms()) {
        setUnsavedFormsBlocked(true);
        return;
      }
      await queryClient.cancelQueries();
      queryClient.clear();
      setSessionMember(null);
      setOfflineMode(false);
      setSessionLoading(false);
      setProfileOpen(false); setSide(false); setCashOpen(false); setSettingsOpen(false); setSalesOpen(false);
      setPage("Resumen");
      setUnsavedFormsBlocked(false);
      setSessionBlocked(false);
    } catch {
      setSessionChangeError("No se pudieron conservar los cambios de la mesa. Reintentá antes de cerrar esta pestaña.");
    } finally { preserving.current = false; }
  };
  const resumePreviousSession = async () => {
    if (preserving.current || !sessionMember || !navigator.onLine) {
      setSessionChangeError("Necesitás conexión para verificar la cuenta anterior.");
      return;
    }
    preserving.current = true;
    setSessionChangeError("");
    const generation = sessionGeneration.current;
    try {
      const result = await authClient.getSession();
      if (generation !== sessionGeneration.current || result.error || result.data?.user?.id !== sessionMember.id) throw new Error();
      if (result.data.user.role !== sessionMember.role || result.data.user.username !== sessionMember.username) throw new Error();
      if (!isSuperadmin(sessionMember)) {
        const previous = queryClient.getQueryData<CatalogWorkspace[]>(workspaceKey(sessionMember.id));
        if (!previous) throw new Error();
        const activeIds = (workspaces: CatalogWorkspace[]) => workspaces.filter((workspace) => workspace.status === "active").map((workspace) => workspace.id).sort().join("\u0000");
        const current = await catalogClient.workspaces();
        if (generation !== sessionGeneration.current || activeIds(previous) !== activeIds(current)) throw new Error();
      }
      setSessionMember(result.data.user);
      setOfflineMode(false);
      setSessionChangeError("");
      setUnsavedFormsBlocked(false);
      setSessionBlocked(false);
    } catch { setSessionChangeError("Iniciá sesión con la cuenta anterior en otra pestaña y volvé a intentar."); }
    finally { preserving.current = false; }
  };
  useEffect(() => subscribeSessionChange(() => {
    sessionGeneration.current += 1;
    setSessionBlocked(true);
    void queryClient.cancelQueries();
    void finishExternalSessionChange();
  }), [queryClient]);
  useEffect(() => {
    if (sessionLoading || publicView) return;
    if (sessionMember && isSuperadmin(sessionMember) && !offlineMode && location.pathname !== "/superadmin") {
      history.replaceState(history.state, "", "/superadmin" + location.search + location.hash);
    }
  }, [sessionLoading, sessionMember, offlineMode, publicView]);
  useEffect(() => {
    const syncPublicView = () => {
      const nextPublicView = location.hash === "#menu" || location.hash.startsWith("#menu/");
      setPublicWorkspace(location.hash.startsWith("#menu/") ? location.hash.slice(6) : "");
      if (nextPublicView) setPublicThemeActive(true);
      setPublicView(nextPublicView);
    };
    window.addEventListener("hashchange", syncPublicView);
    return () => window.removeEventListener("hashchange", syncPublicView);
  }, []);
  const go = (p: string) => {
    if (offlineMode && p !== "Punto de venta") return;
    if (isSuperadmin(sessionMember) && p !== "Superadmin") return;
    if (sessionMember?.username && !["Productos", "Stock", "Menú digital"].includes(p)) return;
    if (p === "Superadmin" && !isSuperadmin(sessionMember)) return;
    setPage(p);
    setSide(false);
    setProfileOpen(false);
  };
  const login = (user: SessionUser, offline = false) => {
    sessionGeneration.current += 1;
    notifySessionChange();
    if (sessionMember?.id !== user.id) { void queryClient.cancelQueries(); queryClient.clear(); }
    setSessionMember(user);
    setOfflineMode(offline);
    setPage(offline ? "Punto de venta" : isSuperadmin(user) ? "Superadmin" : user.username ? "Productos" : "Resumen");
  };
  const logout = async () => {
    try {
      if (offlineMode) markPendingSignOut();
      else {
        const result = await authClient.signOut();
        if (result.error) throw new Error(result.error.message);
        clearPendingSignOut();
      }
    } catch {
      toast("No se pudo cerrar la sesión. Intentá nuevamente.");
      return;
    }
    await queryClient.cancelQueries();
    queryClient.clear();
    clearOfflineAccess();
    sessionGeneration.current += 1;
    notifySessionChange();
    setSessionMember(null);
    setOfflineMode(false);
    setProfileOpen(false);
    setSide(false);
    setCashOpen(false);
    setSettingsOpen(false);
    setSalesOpen(false);
    setPage("Resumen");
  };
  const openMenu = () => {
    setNotice("");
    const menuUrl = new URL(window.location.href);
    const active = (sessionMember ? queryClient.getQueryData<CatalogWorkspace[]>(workspaceKey(sessionMember.id)) : [])?.filter(item => item.status === "active") ?? [];
    const workspace = active.length === 1 ? active[0] : active.find(item => item.id === localStorage.getItem(`mistro.pos.workspace.${sessionMember?.id}`));
    menuUrl.hash = workspace ? `menu/${workspace.id}` : "menu";
    window.open(menuUrl.toString(), "_blank", "noopener,noreferrer");
  };
  const toast = (s: string) => {
    setNotice(s);
    window.setTimeout(() => setNotice(""), 3500);
  };
  const reconnect = async () => {
    if (reconnecting || !sessionMember) return;
    setReconnecting(true);
    try {
      const result = await authClient.getSession();
      if (result.error || !result.data?.user || result.data.user.id !== sessionMember.id || isSuperadmin(result.data.user)) {
        toast("Iniciá sesión nuevamente para sincronizar. Los borradores permanecen en este dispositivo.");
        return;
      }
      setSessionMember(result.data.user);
      setOfflineMode(false);
      toast("Conexión restablecida. Revisá las mesas pendientes.");
    } catch { toast("No se pudo conectar. Los borradores permanecen en este dispositivo."); }
    finally { setReconnecting(false); }
  };
  const sellableProducts = productsWithStock(products, stock);
  const visiblePage = offlineMode ? "Punto de venta" : isSuperadmin(sessionMember) ? "Superadmin" : page;
  return (
    <>
      <AnimatePresence
        mode="wait"
        initial={false}
        onExitComplete={() => {
          if (!publicView) setPublicThemeActive(false);
        }}
      >
        {publicView ? (
          <PublicMenuPage workspace={publicWorkspace} onSelect={setSelected} onBack={() => { setPublicView(false); location.hash = ""; }}/>
        ) : sessionLoading ? (
          <main className="grid min-h-dvh place-items-center" role="status">Cargando sesión…</main>
        ) : location.pathname === "/superadmin" && !isSuperadmin(sessionMember) ? (
          <SuperadminLoginPage currentUser={sessionMember} onLogin={login} onSwitchAccount={() => void logout()} />
        ) : !sessionMember ? (
          <LoginPage onLogin={login} onOpenMenu={openMenu} />
        ) : (
          <motion.div
            key="dashboard"
            className={isSuperadmin(sessionMember) ? "dashboard-frame superadmin-frame" : "dashboard-frame"}
            variants={pageVariants}
            initial="initial"
            animate="animate"
            exit="exit"
          >
            <div className="app-shell">
            <WorkspaceSidebar onSectionIntent={preloadSection} side={side} profileOpen={profileOpen} setProfileOpen={setProfileOpen} sessionMember={sessionMember} offlineMode={offlineMode} page={visiblePage} go={go} openSettings={() => { setSide(false); setProfileOpen(false); setSettingsOpen(true); }} logout={logout} darkMode={darkMode} setDarkMode={setDarkMode} toast={toast} />
            <AnimatePresence>
              {side && (
                <motion.div
                  className="backdrop"
                  variants={overlayVariants}
                  initial="hidden"
                  animate="visible"
                  exit="exit"
                  onClick={() => setSide(false)}
                />
              )}
            </AnimatePresence>
            <div className="main-shell">
                <main className={visiblePage === "Punto de venta" ? "pos-page" : undefined}>
                {offlineMode && <div className="mx-4 mt-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-2 text-xs text-[var(--text)]" role="status">Sin conexión · La disponibilidad del punto de venta depende de los datos guardados en este dispositivo. <button type="button" className="ml-2 underline" disabled={reconnecting} onClick={() => void reconnect()}>{reconnecting ? "Conectando…" : "Reconectar"}</button></div>}
                <button
                  className="icon-btn mobile-toggle floating-menu"
                  aria-label="Abrir navegación"
                  onClick={() => setSide(!side)}
                >
                  <Menu size={20} />
                </button>
                <AnimatePresence mode="wait" initial={false}>
                  <motion.div
                    key={visiblePage}
                    className="page-motion"
                    variants={pageVariants}
                    initial="initial"
                    animate="animate"
                    exit="exit"
                  >
                    <Suspense fallback={<p role="status" className="px-4 py-6 text-xs text-[var(--muted)]">Cargando sección…</p>}>
                    {visiblePage !== "Punto de venta" && <div className="page-heading">
                      <div>
                        {!["Resumen", "Productos", "Stock", "Fichaje", "Menú digital", "Reportes", "Equipo", "Superadmin", "Integraciones"].includes(visiblePage) && <span className="eyebrow">CARMELA · TU OPERACIÓN</span>}
                        <h1>{visiblePage === "Superadmin" ? "Administración" : visiblePage}</h1>
                        <p>
                          {visiblePage === "Resumen"
                            ? "Ventas, mesas y caja."
                            : visiblePage === "Productos"
                              ? "Catálogo de productos y categorías."
                              : visiblePage === "Stock"
                                ? "Productos, insumos, recetas y proveedores."
                                : visiblePage === "Punto de venta"
                                  ? "Mesas, consumos, descuentos y cobros en un solo lugar."
                                  : visiblePage === "Menú digital"
                                    ? "Vista previa y contenido del menú público."
                                    : visiblePage === "Integraciones"
                                      ? "Impresoras y herramientas para tu local."
                                    : visiblePage === "Equipo"
                                      ? "Personas, roles y accesos del equipo."
                                    : visiblePage === "Superadmin"
                                      ? "Usuarios y accesos al sistema."
                                    : visiblePage === "Fichaje"
                                        ? "Entradas, salidas y personal en turno."
                                        : visiblePage === "Reportes"
                                          ? "Ventas, cubiertos y productos por período."
                                          : "Todo en su lugar, para que puedas enfocarte en tu café."}
                        </p>
                      </div>
                      <div className="heading-actions">
                        {visiblePage === "Resumen" ? (
                          <>
                            <button
                              className="button"
                              onClick={() =>
                                setPeriod(period === "Hoy" ? "Ayer" : "Hoy")
                              }
                            >
                              <Clock3 size={16} />
                              {period}
                              <ChevronDown size={14} />
                            </button>
                            <button
                              className="button primary"
                              onClick={() => go("Punto de venta")}
                            >
                              <Plus size={17} /> Nueva venta
                            </button>
                          </>
                        ) : visiblePage === "Menú digital" ? (
                          <button className="button primary" onClick={openMenu}>
                            Ver menú público <ExternalLink size={16} />
                          </button>
                        ) : null}
                      </div>
                    </div>}
                    {visiblePage === "Resumen" ? (
                      <OverviewPage userId={sessionMember.id} period={period} go={go} openCash={() => { setCashMode("movements"); setCashOpen(true); }} />
                    ) : visiblePage === "Punto de venta" ? (
                      <ConnectedTablePOS
                        userId={sessionMember!.id}
                        offline={offlineMode}
                        products={sellableProducts}
                        onStockChange={setStock}
                        categories={categoryList}
                        onToast={toast}
                      />
                    ) : visiblePage === "Productos" ? (
                      <ServerCatalog key={sessionMember.id} userId={sessionMember.id} />
                    ) : visiblePage === "Stock" ? (
                      <StockWorkspace userId={sessionMember!.id} products={products} stock={stock} onStockChange={setStock} onToast={toast} />
                    ) : visiblePage === "Menú digital" ? (
                      <MenuAdminPage userId={sessionMember.id} />
                    ) : visiblePage === "Reportes" ? (
                      <SalesReports products={products} userId={sessionMember!.id} />
                    ) : visiblePage === "Integraciones" ? (
                      <IntegrationsPage />
                    ) : visiblePage === "Equipo" ? (
                      <ServerTeamManager key={sessionMember!.id} userId={sessionMember!.id} />
                    ) : visiblePage === "Superadmin" && isSuperadmin(sessionMember) ? (
                      <SuperadminPage currentUser={sessionMember} />
                    ) : visiblePage === "Fichaje" ? (
                      <ServerAttendanceManager key={sessionMember!.id} userId={sessionMember!.id} />
                    ) : null}
                    </Suspense>
                  </motion.div>
                </AnimatePresence>
              </main>
            </div>
              </div>
            {!offlineMode && !isSuperadmin(sessionMember) && !sessionMember?.username && <aside className="workspace-utility-rail" aria-label="Panel lateral de opciones">
              <StockAlerts products={products} stock={stock} onOpenStock={() => go("Stock")} />
              <div className="utility-rail-divider" role="separator" />
              <button className="utility-rail-button" aria-label="Abrir caja" aria-pressed={cashOpen && cashMode === "movements"} title="Caja" onClick={() => { setCashMode("movements"); setCashOpen(true); }}><Wallet size={19} /></button>
              <button className="utility-rail-button" aria-label="Abrir arqueo" aria-pressed={cashOpen && cashMode === "count"} title="Arqueo" onClick={() => { setCashMode("count"); setCashOpen(true); }}><ReceiptText size={19} /></button>
              <button className="utility-rail-button" aria-label="Mesas cobradas del día" aria-pressed={salesOpen} title="Mesas cobradas del día" onClick={() => setSalesOpen(true)}><ShoppingBag size={19} /></button>
            </aside>}
          </motion.div>
        )}
      </AnimatePresence>
      <PaidTablesDialog userId={sessionMember?.id ?? ""} open={salesOpen && !publicView && Boolean(sessionMember) && !isSuperadmin(sessionMember)} onClose={() => setSalesOpen(false)} />
      <ConnectedCashRegister key={sessionMember?.id ?? ""} mode={cashMode} userId={sessionMember?.id ?? ""} open={cashOpen && !publicView && Boolean(sessionMember) && !isSuperadmin(sessionMember)} onClose={() => setCashOpen(false)} />
      <Dialog.Root open={settingsOpen && !publicView && !!sessionMember && !offlineMode && !isSuperadmin(sessionMember) && !sessionMember.username} onOpenChange={setSettingsOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-[120] bg-black/55 backdrop-blur-sm" />
          <Dialog.Content data-settings-dialog="" className="fixed left-1/2 top-1/2 z-[121] flex max-h-[calc(100dvh-24px)] w-[min(680px,calc(100vw-24px))] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] shadow-2xl outline-none">
            <div className="flex items-start justify-between gap-4 border-b border-[var(--border)] px-5 py-5 sm:px-7">
              <div><Dialog.Title className="text-lg font-semibold">Configuración</Dialog.Title><Dialog.Description className="mt-1 text-xs text-[var(--muted)]">Opciones de la cafetería y de esta terminal.</Dialog.Description></div>
              <Dialog.Close aria-label="Cerrar configuración" className="grid size-9 shrink-0 place-items-center rounded-lg text-[var(--muted)] hover:bg-[var(--bg)] focus-visible:outline-2 focus-visible:outline-[var(--brand)]"><X size={18}/></Dialog.Close>
            </div>
            <div className="min-h-0 overflow-y-auto px-5 py-5 sm:px-7"><Suspense fallback={<p role="status" className="text-xs text-[var(--muted)]">Cargando configuración…</p>}>{sessionMember && <SettingsPage userId={sessionMember.id}/>}</Suspense></div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
      <AnimatePresence>
        {notice && (
          <motion.div
            key="toast"
            className="toast"
            role="status"
            variants={toastVariants}
            initial="hidden"
            animate="visible"
            exit="exit"
          >
            <Check size={18} />
            {notice}
          </motion.div>
        )}
      </AnimatePresence>
      <AnimatePresence>
        {selected && (
          <motion.div
            className="modal-backdrop"
            variants={overlayVariants}
            initial="hidden"
            animate="visible"
            exit="exit"
            onClick={() => setSelected(null)}
          >
            <motion.section
              className="product-modal"
              variants={modalVariants}
              onClick={(e) => e.stopPropagation()}
              role="dialog"
              aria-modal="true"
              aria-label={selected.name}
            >
              <button
                className="icon-btn close-modal"
                aria-label="Cerrar detalle"
                onClick={() => setSelected(null)}
              >
                <X size={20} />
              </button>
              <img src={selected.image} alt={selected.name} />
              <div>
                <span className="eyebrow">{selected.category}</span>
                <h2>{selected.name}</h2>
                <p>{selected.description}</p>
                <strong>{money(selected.price)}</strong>
                <p className="help-copy">
                  Consultá al equipo por opciones y alérgenos.
                </p>
              </div>
            </motion.section>
          </motion.div>
        )}
      </AnimatePresence>
      <Dialog.Root open={sessionBlocked}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-[9999] bg-black" />
          <Dialog.Content className="fixed left-1/2 top-1/2 z-[10000] w-[min(90vw,28rem)] -translate-x-1/2 -translate-y-1/2 rounded-xl border border-neutral-700 bg-neutral-900 p-6 text-neutral-100 shadow-xl" onEscapeKeyDown={(event) => event.preventDefault()} onPointerDownOutside={(event) => event.preventDefault()}>
            <Dialog.Title className="text-base font-semibold">La sesión cambió en otra pestaña</Dialog.Title>
            <Dialog.Description className="mt-2 text-sm text-neutral-300">{sessionChangeError || (unsavedFormsBlocked ? "Hay un formulario sin guardar. Iniciá sesión con la cuenta anterior en otra pestaña para recuperar la edición, o descartá los cambios." : "Estamos conservando los cambios de esta pestaña.")}</Dialog.Description>
            {unsavedFormsBlocked ? <div className="mt-5 flex flex-wrap gap-2">
              <button type="button" className="button primary" onClick={() => void resumePreviousSession()}>Verificar cuenta anterior</button>
              <button type="button" className="button" onClick={() => void finishExternalSessionChange(true)}>Descartar cambios</button>
            </div> : sessionChangeError && <button type="button" className="button mt-5" onClick={() => void finishExternalSessionChange()}>Reintentar</button>}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}
