export type TerminalIdentity = { deviceId: string; token: string };

export const terminalIdentityKey = (workspace: string) => `mistro.offline-terminal.${encodeURIComponent(workspace)}`;

export function loadTerminalIdentity(workspace: string): TerminalIdentity | null {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(terminalIdentityKey(workspace)) ?? "null");
    if (!value || typeof value !== "object") return null;
    const identity = value as Partial<TerminalIdentity>;
    return typeof identity.deviceId === "string" && typeof identity.token === "string" && /^[a-f0-9]{64}$/.test(identity.token) ? { deviceId: identity.deviceId, token: identity.token } : null;
  } catch { return null; }
}
