import { createAuthClient } from "better-auth/react";
import { adminClient, usernameClient } from "better-auth/client/plugins";

export const authClient = createAuthClient({ plugins: [adminClient(), usernameClient({ displayUsername: false })] });

export type SessionUser = { id: string; name: string; email: string; username?: string | null; role?: string | null };

export const isSuperadmin = (user: SessionUser | null) =>
  user?.role?.split(",").includes("admin") ?? false;
