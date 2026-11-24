import { createHash } from "node:crypto";
import { centralDb } from "@mistro/db/central";
import { Prisma } from "@mistro/db/tenant";
import { withSharedWorkspace } from "../db/sharedWorkspace.js";
import { CashConflict, type Operation } from "./service.js";

export async function sharedCashOperation(db: typeof centralDb, actorId: string, workspaceId: string, input: Operation) {
  const hash = createHash('sha256').update(JSON.stringify({ actorId, input })).digest('hex');
  return withSharedWorkspace(db, actorId, workspaceId, ["owner"], async (tx) => {
    if (!await tx.sharedOperationsImport.findUnique({ where: { workspaceId } })) throw new CashConflict("La caja todavía no fue migrada.");
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`cash:${workspaceId}:${input.id}`}, 0))`;
    const previous = await tx.sharedCashOperation.findUnique({ where: { workspaceId_id: { workspaceId, id: input.id } } });
    if (previous) {
      if (previous.payloadHash !== hash || previous.actorId !== actorId) throw new CashConflict('La operación ya fue usada con otros datos.');
      return { ...(previous.result as { shiftId: string; version: number }), replayed: true };
    }
    let shiftId: string, version: number;
    if (input.action === 'open') {
      const shift = await tx.sharedCashShift.create({ data: { workspaceId, id: input.id, openingAmount: BigInt(input.openingAmount), openedBy: actorId } });
      shiftId = shift.id; version = shift.version;
    } else {
      await tx.$queryRaw`SELECT id FROM shared_cash_shifts WHERE workspace_id = ${workspaceId} AND id = ${input.shiftId}::uuid FOR UPDATE`;
      const shift = await tx.sharedCashShift.findUnique({ where: { workspaceId_id: { workspaceId, id: input.shiftId } } });
      if (!shift || shift.closedAt || shift.version !== input.expectedVersion) throw new CashConflict('La caja cambió o ya está cerrada. Actualizá los datos.');
      if (input.action === 'close') {
        const movements = await tx.sharedCashMovement.findMany({ where: { shiftId: shift.id, voidedAt: null, payment: 'Efectivo' } });
        const sales = await tx.sharedSale.aggregate({ where: { cashShiftId: shift.id, payment: 'Efectivo' }, _sum: { total: true } });
        const expected = movements.reduce((sum, item) => sum + (item.direction === 'in' ? item.amount : -item.amount), shift.openingAmount + (sales._sum.total ?? 0n));
        if (expected !== BigInt(input.countedAmount) && input.differenceReason.length < 3) throw new CashConflict('Indicá el motivo de la diferencia.');
        await tx.sharedCashShift.update({ where: { workspaceId_id: { workspaceId, id: shift.id } }, data: { closedAt: new Date(), closedBy: actorId, expectedAmount: expected, countedAmount: BigInt(input.countedAmount), differenceReason: input.differenceReason || null, version: { increment: 1 } } });
      } else {
        if (input.action !== 'void' && input.movement.employeeId) {
          await tx.$queryRaw`SELECT id FROM shared_employees WHERE workspace_id = ${workspaceId} AND id = ${input.movement.employeeId}::uuid FOR SHARE`;
          const employee = await tx.sharedEmployee.findFirst({ where: { id: input.movement.employeeId, active: true, deletedAt: null }, select: { id: true, name: true } });
          if (!employee) throw new CashConflict('El empleado no está disponible en esta cafetería.');
          if (input.movement.party !== employee.name) throw new CashConflict('El nombre del empleado cambió. Actualizá antes de guardar.');
        }
        if (input.action === 'record') {
          const m = input.movement;
          await tx.sharedCashMovement.create({ data: { ...m, amount: BigInt(m.amount), employeePayment: m.employeePayment ?? Prisma.DbNull, id: input.movementId, workspaceId, shiftId: shift.id, createdBy: actorId } });
        } else {
          const old = await tx.sharedCashMovement.findFirst({ where: { id: input.movementId, shiftId: shift.id, version: input.movementVersion, voidedAt: null } });
          if (!old) throw new CashConflict('El movimiento cambió o ya está anulado.');
          if (input.action === 'void') await tx.sharedCashMovement.update({ where: { workspaceId_id: { workspaceId, id: old.id } }, data: { voidedAt: new Date(), version: { increment: 1 } } });
          else { const m = input.movement; await tx.sharedCashMovement.update({ where: { workspaceId_id: { workspaceId, id: old.id } }, data: { ...m, amount: BigInt(m.amount), employeeId: m.employeeId ?? null, employeePayment: m.employeePayment ?? Prisma.DbNull, version: { increment: 1 } } }); }
        }
        await tx.sharedCashShift.update({ where: { workspaceId_id: { workspaceId, id: shift.id } }, data: { version: { increment: 1 } } });
      }
      shiftId = shift.id; version = shift.version + 1;
    }
    const result = { shiftId, version };
    await tx.sharedCashOperation.create({ data: { workspaceId, id: input.id, payloadHash: hash, actorId, payload: input, result } });
    return { ...result, replayed: false };
  }, undefined, 15000);
}

export async function readSharedCash(db: typeof centralDb, actorId: string, workspaceId: string) {
  return withSharedWorkspace(db, actorId, workspaceId, ["owner"], async (tx) => {
    if (!await tx.sharedOperationsImport.findUnique({ where: { workspaceId } })) throw new CashConflict("La caja todavía no fue migrada.");
    const shift = await tx.sharedCashShift.findFirst({ where: { closedAt: null }, include: { movements: { orderBy: [{ createdAt: "asc" }, { id: "asc" }] } } });
    if (!shift) return null;
    const sales = await tx.sharedSale.aggregate({ where: { cashShiftId: shift.id, payment: "Efectivo" }, _sum: { total: true } });
    const expected = shift.movements.filter((item) => !item.voidedAt && item.payment === "Efectivo").reduce((sum, item) => sum + (item.direction === "in" ? item.amount : -item.amount), shift.openingAmount + (sales._sum.total ?? 0n));
    const { workspaceId: _workspaceId, movements, ...rest } = shift;
    return { ...rest, openingAmount: shift.openingAmount.toString(), expectedAmount: expected.toString(), countedAmount: null, cashSales: (sales._sum.total ?? 0n).toString(), salesIncluded: true, movements: movements.map(({ workspaceId: _id, ...item }) => ({ ...item, amount: item.amount.toString() })) };
  }, "RepeatableRead");
}
