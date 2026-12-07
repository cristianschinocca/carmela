import { createHash } from "node:crypto";
import type { Prisma } from "@mistro/db/central";

type Guard = { id: string; attempts: number; window_start: Date; blocked_until: Date | null };

export async function lockAttendanceGuard(tx: Prisma.TransactionClient, workspaceId: string, actorId: string, now: Date): Promise<Guard> {
  const id = createHash("sha256").update(actorId).digest("hex");
  await tx.$executeRaw`INSERT INTO shared_attendance_guards (workspace_id, id, attempts, window_start) VALUES (${workspaceId}, ${id}, 0, ${now}) ON CONFLICT (workspace_id, id) DO NOTHING`;
  const [guard] = await tx.$queryRaw<Array<Omit<Guard, "id">>>`SELECT attempts, window_start, blocked_until FROM shared_attendance_guards WHERE workspace_id = ${workspaceId} AND id = ${id} FOR UPDATE`;
  return { id, ...guard };
}

export async function failAttendanceGuard(tx: Prisma.TransactionClient, workspaceId: string, guard: Guard, now: Date, failures = 1): Promise<boolean> {
  const expired = now.getTime() - guard.window_start.getTime() >= 300_000;
  const attempts = (expired ? 0 : guard.attempts) + failures;
  const blockedUntil = attempts >= 5 ? new Date(now.getTime() + 60_000) : null;
  await tx.sharedAttendanceGuard.update({ where: { workspaceId_id: { workspaceId, id: guard.id } }, data: { attempts: blockedUntil ? 0 : attempts, windowStart: expired || blockedUntil ? now : guard.window_start, blockedUntil } });
  return blockedUntil !== null;
}

export async function resetAttendanceGuard(tx: Prisma.TransactionClient, workspaceId: string, guard: Guard, now: Date) {
  await tx.sharedAttendanceGuard.update({ where: { workspaceId_id: { workspaceId, id: guard.id } }, data: { attempts: 0, windowStart: now, blockedUntil: null } });
}
