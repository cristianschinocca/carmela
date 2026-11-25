import { createHash } from 'node:crypto';
import { centralDb } from '@mistro/db/central';
import { withSharedWorkspace } from '../db/sharedWorkspace.js';
import { AccountError } from './account.js';

export type OperatorChange = { id: string; tableId: string; expectedVersion: number; currentOperatorId: string; newOperatorId: string };

export async function changeSharedOperator(db: typeof centralDb, userId: string, workspaceId: string, input: OperatorChange, verified: ReadonlyMap<string, string>) {
  const hash = createHash('sha256').update(JSON.stringify(input)).digest('hex');
  return withSharedWorkspace(db, userId, workspaceId, ['owner'], async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`account-batch:${workspaceId}:${input.id}`}, 0))`;
    const prior = await tx.sharedAccountBatchOperation.findUnique({ where: { workspaceId_id: { workspaceId, id: input.id } } });
    if (prior && prior.payloadHash !== hash) throw new AccountError('idempotency', 'La operación ya corresponde a otros datos.');
    const rows = await tx.$queryRaw<Array<{ version: number; operator_id: string | null }>>`SELECT version, operator_id FROM shared_dining_tables WHERE workspace_id = ${workspaceId} AND id = ${input.tableId}::uuid FOR UPDATE`;
    if (!rows.length) throw new AccountError('missing', 'La mesa no existe.');
    const ids = [input.currentOperatorId, input.newOperatorId].sort();
    await tx.$queryRaw`SELECT id FROM shared_employees WHERE workspace_id = ${workspaceId} AND id IN (${input.currentOperatorId}::uuid, ${input.newOperatorId}::uuid) ORDER BY id FOR SHARE`;
    const employees = await tx.sharedEmployee.findMany({ where: { workspaceId, id: { in: ids }, active: true, deletedAt: null }, select: { id: true, pinHash: true } });
    if (employees.length !== 2 || employees.some((employee) => verified.get(employee.id) !== employee.pinHash)) throw new AccountError('operator', 'Verificá los códigos de ambos responsables.');
    if (prior) return { replayed: true };
    if (rows[0].version !== input.expectedVersion || rows[0].operator_id !== input.currentOperatorId) throw new AccountError('version', 'La cuenta cambió. Actualizá antes de continuar.');
    const table = await tx.sharedDiningTable.update({ where: { workspaceId_id: { workspaceId, id: input.tableId } }, data: { operatorId: input.newOperatorId, version: { increment: 1 } } });
    await tx.sharedAccountBatchOperation.create({ data: { workspaceId, id: input.id, payloadHash: hash, versions: { [table.id]: table.version } } });
    return { replayed: false };
  });
}
