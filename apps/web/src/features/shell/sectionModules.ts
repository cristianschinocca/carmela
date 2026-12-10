import { lazy } from "react";

const loadIntegrationsPage = () => import("../integrations/IntegrationsPage");
export const IntegrationsPage = lazy(() => loadIntegrationsPage().then(module => ({ default: module.IntegrationsPage })));

const loadServerCatalog = () => import("../catalog/ServerCatalog");
export const ServerCatalog = lazy(() => loadServerCatalog().then(module => ({ default: module.ServerCatalog })));

const loadStockWorkspace = () => import("../../stock/StockWorkspace");
export const StockWorkspace = lazy(() => loadStockWorkspace().then(module => ({ default: module.StockWorkspace })));

const loadServerTeamManager = () => import("../team/ServerTeamManager");
export const ServerTeamManager = lazy(() => loadServerTeamManager().then(module => ({ default: module.ServerTeamManager })));

const loadServerAttendanceManager = () => import("../team/ServerAttendanceManager");
export const ServerAttendanceManager = lazy(() => loadServerAttendanceManager().then(module => ({ default: module.ServerAttendanceManager })));

const loadSalesReports = () => import("../../components/reports/SalesReports");
export const SalesReports = lazy(() => loadSalesReports().then(module => ({ default: module.SalesReports })));

const loadSuperadminPage = () => import("../superadmin/SuperadminPage");
export const SuperadminPage = lazy(() => loadSuperadminPage().then(module => ({ default: module.SuperadminPage })));

const loadMenuAdminPage = () => import("../menu/MenuAdminPage");
export const MenuAdminPage = lazy(() => loadMenuAdminPage().then(module => ({ default: module.MenuAdminPage })));

const loadSettingsPage = () => import("../settings/SettingsPage");
export const SettingsPage = lazy(() => loadSettingsPage().then(module => ({ default: module.SettingsPage })));

const sections: Record<string, () => Promise<unknown>> = {
  "Integraciones": loadIntegrationsPage,
  "Productos": loadServerCatalog,
  "Stock": loadStockWorkspace,
  "Equipo": loadServerTeamManager,
  "Fichaje": loadServerAttendanceManager,
  "Reportes": loadSalesReports,
  "Superadmin": loadSuperadminPage,
  "Menú digital": loadMenuAdminPage,
  "Configuración": loadSettingsPage,
};

// Solo anticipa código; las consultas conservan la sesión y el aislamiento por cafetería.
export function preloadSection(page: string) {
  void sections[page]?.().catch(() => { /* El acceso a la sección permitirá reintentar. */ });
}
