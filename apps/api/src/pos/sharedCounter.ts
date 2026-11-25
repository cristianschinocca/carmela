import { centralDb, type Prisma } from "@mistro/db/central";
import { withSharedWorkspace } from "../db/sharedWorkspace.js";
import { verifySharedEmployeeCode } from "../team/sharedVerify.js";
import { CounterError } from "./counter.js";

/** El llamador debe mantener bloqueada la revisión del plano. */
export async function createSharedCounterTable(tx: Prisma.TransactionClient, workspaceId: string, sectorId: string, id: string, operatorId: string | null, guests: number) {
  const occupied = await tx.sharedDiningTable.findMany({ where: { workspaceId, sectorId, OR: [{ guests: { gt: 0 } }, { billRequested: true }, { items: { some: {} } }] }, select: { slot: true } });
  if (occupied.length >= 50) throw new CounterError("El mostrador ya tiene 50 cuentas abiertas.");
  const used = new Set(occupied.map((table) => table.slot));
  let slot = 0; while (used.has(slot)) slot++;
  const max = await tx.sharedDiningTable.aggregate({ where: { workspaceId, sectorId }, _max: { number: true } });
  const number = (max._max.number ?? 0) + 1;
  if (number > 2147483647) throw new CounterError("No se pueden crear más cuentas de mostrador.");
  const clientKey = `counter-${id}`;
  await tx.sharedDiningTable.create({ data: { id, workspaceId, clientKey, sectorId, name: `Mesa ${number}`, number, slot, guests, operatorId } });
  return clientKey;
}

/** Crea una cuenta de mostrador con PIN e identificador de reintento. */
export async function openSharedCounter(db: typeof centralDb, userId: string, workspaceId: string, input: { id: string; operatorId: string; employeePin: string }) {
  const verification = await verifySharedEmployeeCode(db, userId, workspaceId, input.operatorId, input.employeePin);
  if (verification.status !== "valid") return { status: verification.status };
  return withSharedWorkspace(db, userId, workspaceId, ["owner"], async (tx) => {
    if (!await tx.sharedFloorImport.findUnique({ where: { workspaceId } })) throw new CounterError("El plano todavía no fue copiado.");
    await tx.$executeRaw`INSERT INTO shared_floor_revisions (workspace_id, version) VALUES (${workspaceId}, 0) ON CONFLICT (workspace_id) DO NOTHING`;
    await tx.$queryRaw`SELECT workspace_id FROM shared_floor_revisions WHERE workspace_id = ${workspaceId} FOR UPDATE`;
    const sector = await tx.sharedFloorSector.findUnique({ where: { workspaceId_clientKey: { workspaceId, clientKey: "counter" } } });
    if (!sector) throw new CounterError("El plano no tiene un mostrador configurado.");
    await tx.$queryRaw`SELECT id FROM shared_employees WHERE workspace_id = ${workspaceId} AND id = ${input.operatorId}::uuid FOR SHARE`;
    const employee = await tx.sharedEmployee.findUnique({ where: { workspaceId_id: { workspaceId, id: input.operatorId } }, select: { active: true, deletedAt: true, pinHash: true } });
    if (!employee?.active || employee.deletedAt || employee.pinHash !== verification.pinHash) throw new CounterError("El responsable o su código cambió. Volvé a verificar.");
    const previous = await tx.sharedDiningTable.findUnique({ where: { workspaceId_id: { workspaceId, id: input.id } } });
    if (previous) {
      if (previous.sectorId !== sector.id || previous.operatorId !== input.operatorId || previous.clientKey !== `counter-${input.id}`) throw new CounterError("La operación ya corresponde a otra cuenta.");
      return { status: "opened" as const, clientKey: previous.clientKey, replayed: true };
    }
    const clientKey = await createSharedCounterTable(tx, workspaceId, sector.id, input.id, input.operatorId, 1);
    return { status: "opened" as const, clientKey, replayed: false };
  }, undefined, 15000);
}
