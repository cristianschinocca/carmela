import { betterAuth } from "better-auth";
import { prismaAdapter } from "@better-auth/prisma-adapter";
import { admin, username } from "better-auth/plugins";
import { centralDb } from "@mistro/db/central";
import { config } from "./config.js";
import { APIError } from "better-auth/api";
import { SharedWorkspaceAccessError, withSharedWorkspace } from "./db/sharedWorkspace.js";

const trustedOrigins = [config.frontendOrigin];
if (process.env.NODE_ENV === "development") {
  const localOrigin = new URL(config.frontendOrigin);
  if (localOrigin.hostname === "localhost" || localOrigin.hostname === "127.0.0.1") {
    localOrigin.hostname = localOrigin.hostname === "localhost" ? "127.0.0.1" : "localhost";
    trustedOrigins.push(localOrigin.origin);
  }
}

export const auth = betterAuth({
  database: prismaAdapter(centralDb, { provider: "postgresql" }),
  baseURL: config.authUrl,
  secret: config.authSecret,
  trustedOrigins,
  emailAndPassword: { enabled: true, disableSignUp: true, minPasswordLength: 12 },
  session: { expiresIn: 60 * 60 * 24 * 7, updateAge: 60 * 60 * 24, cookieCache: { enabled: false } },
  plugins: [admin(), username({ displayUsername: false, immutableUsername: true, maxUsernameLength: 80, usernameValidator: (value) => /^[a-z0-9_-]+\.[a-z0-9_-]+$/i.test(value) })],
  databaseHooks: { session: { create: { before: async (session) => {
    const user = await centralDb.user.findUnique({ where: { id: session.userId }, select: { username: true } });
    if (!user?.username) return;
    const memberships = await centralDb.workspaceMembership.findMany({ where: { userId: session.userId, employeeId: { not: null } }, select: { workspaceId: true } });
    for (const membership of memberships) {
      try {
        await withSharedWorkspace(centralDb, session.userId, membership.workspaceId, ["staff", "manager"], async () => undefined);
        return;
      } catch (error) { if (!(error instanceof SharedWorkspaceAccessError)) throw error; }
    }
    throw new APIError("FORBIDDEN", { message: "No se pudo iniciar sesión." });
  } } } },
  // Las altas y bajas pasan por nuestras rutas, que también protegen la cafetería.
  // Better Auth mantiene sus métodos internos; estas rutas HTTP no se exponen.
  disabledPaths: ["/update-user", "/admin/set-role", "/admin/update-user", "/admin/create-user", "/admin/remove-user", "/admin/ban-user", "/admin/unban-user", "/admin/set-user-password", "/admin/impersonate-user", "/admin/stop-impersonating", "/is-username-available"],
  ...(process.env.NODE_ENV === "production" ? { advanced: { ipAddress: { ipAddressHeaders: ["x-real-ip"] } } } : {}),
  rateLimit: { enabled: true, storage: "database", window: 60, max: 60, customRules: { "/sign-in/email": { window: 60, max: 10 }, "/sign-in/username": { window: 60, max: 10 } } },
});
