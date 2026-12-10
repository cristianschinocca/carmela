import express from "express";
import { createPrintAgentRoutes } from "./printing/routes.js";
import { toNodeHandler } from "better-auth/node";
import { auth } from "./auth.js";
import { centralDb } from "@mistro/db/central";
import { closeDatabases } from "@mistro/db/tenant";
import { config } from "./config.js";
import { authorizedWorkspace, checkWorkspaceDatabase, listWorkspaces } from "./db/workspaces.js";
import { adminAccounts } from "./admin/accounts.js";
import { catalogRoutes } from "./catalog/routes.js";
import { teamRoutes } from "./team/routes.js";
import { cashRoutes } from "./cash/routes.js";
import { terminalRoutes } from "./offline/routes.js";
import { posRoutes } from "./pos/routes.js";
import { inventoryRoutes } from "./inventory/routes.js";
import { workspaceStorageSelector } from "./db/workspaceStorage.js";
import { createSharedWorkspaceRoutes } from "./db/sharedWorkspaceRoutes.js";
import { isTrustedAdminOrigin } from "./admin/origin.js";
import { publicMenuRoutes } from "./settings/publicMenu.js";
import { requireAuthClientIp } from "./auth/ingress.js";

const app = express();
app.disable("x-powered-by");
app.get("/api/health", (_request, response) => response.json({ ok: true }));
app.all("/api/auth/*splat", requireAuthClientIp(process.env.NODE_ENV === "production", config.authTrustedProxyIps), toNodeHandler(auth));
app.use(express.json({ limit: "100kb" }));
app.use("/api/admin", adminAccounts);
app.use("/api/public/menu", publicMenuRoutes());
app.use("/api/print-agent", requireAuthClientIp(process.env.NODE_ENV === "production", config.authTrustedProxyIps), createPrintAgentRoutes());
const sharedDeps = { getSession: (cookie: string | undefined) => auth.api.getSession({ headers: new Headers({ cookie: cookie ?? "" }) }), allowedOrigin: (origin: string | undefined) => isTrustedAdminOrigin(origin, config.frontendOrigin, process.env.NODE_ENV === "development") };
const sharedRoutes = createSharedWorkspaceRoutes(sharedDeps);
app.use("/api/workspaces/:workspaceId", workspaceStorageSelector(sharedDeps));
app.use("/api/workspaces", (req, res, next) => res.locals.workspaceStorage === "shared" ? sharedRoutes(req, res, (error?: unknown) => error ? next(error) : res.sendStatus(404)) : next());
app.use("/api/workspaces/:workspaceId/catalog", catalogRoutes);
app.use("/api/workspaces/:workspaceId/inventory", inventoryRoutes);
app.use("/api/workspaces/:workspaceId/offline-terminal", terminalRoutes);
app.use("/api/workspaces/:workspaceId/pos", posRoutes);
app.use("/api/workspaces/:workspaceId/team", teamRoutes);
app.use("/api/workspaces/:workspaceId/cash", cashRoutes);

async function sessionFor(cookie: string | undefined) {
  return auth.api.getSession({ headers: new Headers({ cookie: cookie ?? "" }) });
}

app.get("/api/workspaces", async (request, response, next) => {
  try {
    const session = await sessionFor(request.headers.cookie);
    if (!session) return response.sendStatus(401);
    const isAdmin = session.user.role?.split(",").includes("admin") ?? false;
    return response.json(await listWorkspaces(session.user.id, isAdmin));
  } catch (error) { return next(error); }
});

app.get("/api/workspaces/:id/check", async (request, response, next) => {
  try {
    const session = await sessionFor(request.headers.cookie);
    if (!session) return response.sendStatus(401);
    const workspace = await authorizedWorkspace(session.user.id, request.params.id);
    if (!workspace) return response.sendStatus(404);
    await checkWorkspaceDatabase(workspace);
    return response.json({ id: workspace.id, available: true });
  } catch (error) { return next(error); }
});

app.use((error: unknown, request: express.Request, response: express.Response, _next: express.NextFunction) => {
  // Los errores del equipo y POS pueden contener argumentos con códigos de empleados.
  if (/^\/api\/print-agent(?:\/|\?|$)/.test(request.originalUrl) || /^\/api\/workspaces\/[^/]+\/(team|pos|printing)(?:\/|\?|$)/.test(request.originalUrl)) console.error("Error en la API de equipo o POS");
  else console.error("Error en la API", error);
  response.status(500).json({ error: "Error interno" });
});

const server = app.listen(config.port, "0.0.0.0", () => console.log(`API en puerto ${config.port}`));
function shutdown() {
  server.close(() => { void Promise.all([centralDb.$disconnect(), closeDatabases()]).finally(() => process.exit(0)); });
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
