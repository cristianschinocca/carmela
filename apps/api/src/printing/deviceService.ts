import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { centralDb, type Prisma } from "@mistro/db/central";
import { withSharedWorkspace } from "../db/sharedWorkspace.js";

export class PrintDeviceError extends Error {}
type Device = { workspaceId: string; actorId: string; token: string };
const hash = (token: string) => createHash("sha256").update(token).digest("hex");

/** Exclusivo del propietario autenticado. La credencial solo se devuelve una vez. */
export async function pairPrintDevice(db: typeof centralDb, actorId: string, workspaceId: string) {
  const token = randomBytes(32).toString("hex");
  await withSharedWorkspace(db, actorId, workspaceId, ["owner"], async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`print-device:${workspaceId}`}, 0))`;
    await tx.sharedPrintSettings.upsert({ where: { workspaceId }, create: { workspaceId, enabled: true, deviceActorId: actorId, deviceTokenHash: hash(token) }, update: { enabled: true, deviceActorId: actorId, deviceTokenHash: hash(token) } });
    await tx.sharedPrintJob.updateMany({ where: { workspaceId, state: "claimed" }, data: { state: "uncertain" } });
  });
  return { workspaceId, actorId, token };
}

export async function revokePrintDevice(db: typeof centralDb, actorId: string, workspaceId: string) {
  await withSharedWorkspace(db, actorId, workspaceId, ["owner"], async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`print-device:${workspaceId}`}, 0))`;
    await tx.sharedPrintSettings.updateMany({ where: { workspaceId }, data: { enabled: false, deviceActorId: null, deviceTokenHash: null } });
    await tx.sharedPrintJob.updateMany({ where: { workspaceId, state: "claimed" }, data: { state: "uncertain" } });
  });
}

async function authenticate<T>(db: typeof centralDb, device: Device, work: (tx: Prisma.TransactionClient) => Promise<T>) {
  if (!device.workspaceId || device.workspaceId.length > 200 || !device.actorId || device.actorId.length > 200 || !/^[0-9a-f]{64}$/.test(device.token)) throw new PrintDeviceError("Credencial inválida.");
  return withSharedWorkspace(db, device.actorId, device.workspaceId, ["owner"], async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`print-device:${device.workspaceId}`}, 0))`;
    const settings = await tx.sharedPrintSettings.findUnique({ where: { workspaceId: device.workspaceId } });
    const expected = settings?.deviceTokenHash ? Buffer.from(settings.deviceTokenHash, "hex") : Buffer.alloc(32);
    const valid = timingSafeEqual(expected, Buffer.from(hash(device.token), "hex"));
    if (!valid || !settings?.enabled || settings.deviceActorId !== device.actorId) throw new PrintDeviceError("Credencial inválida.");
    return work(tx);
  });
}

/** Un trabajo reclamado no se entrega otra vez automáticamente, aunque falle la conexión. */
export async function claimPrintJob(db: typeof centralDb, device: Device) {
  return authenticate(db, device, async (tx) => {
    const rows = await tx.$queryRaw<Array<{ id: string; payload: Prisma.JsonValue }>>`
      UPDATE shared_print_jobs SET state = 'claimed' WHERE workspace_id = ${device.workspaceId} AND id = (
        SELECT id FROM shared_print_jobs WHERE workspace_id = ${device.workspaceId} AND state = 'pending'
        ORDER BY created_at, id FOR UPDATE SKIP LOCKED LIMIT 1
      ) RETURNING id, payload`;
    return rows[0] ?? null;
  });
}

export async function finishPrintJob(db: typeof centralDb, device: Device, jobId: string, state: "sent" | "uncertain") {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(jobId) || !["sent", "uncertain"].includes(state)) throw new PrintDeviceError("Trabajo inválido.");
  return authenticate(db, device, async (tx) => {
    const job = await tx.sharedPrintJob.findUnique({ where: { workspaceId_id: { workspaceId: device.workspaceId, id: jobId } }, select: { state: true } });
    if (!job || (job.state !== "claimed" && job.state !== state)) throw new PrintDeviceError("Trabajo no disponible.");
    if (job.state === "claimed") await tx.sharedPrintJob.update({ where: { workspaceId_id: { workspaceId: device.workspaceId, id: jobId } }, data: { state } });
  });
}
