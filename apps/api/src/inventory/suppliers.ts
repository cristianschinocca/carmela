import { Router } from "express";
import { centralDb, type Prisma } from "@mistro/db/central";
import { withSharedWorkspace } from "../db/sharedWorkspace.js";
import { validId } from "../catalog/validation.js";

export class SupplierConflict extends Error {}
export function parseSupplier(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  const fields = { name: 80, contact: 80, phone: 40, email: 120, notes: 160 };
  for (const [key, max] of Object.entries(fields)) if (typeof v[key] !== "string" || v[key].length > max || /[\u0000-\u001f]/.test(v[key] as string)) return null;
  const name = (v.name as string).trim(), email = (v.email as string).trim();
  if (!name || (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) return null;
  return { name, contact: (v.contact as string).trim(), phone: (v.phone as string).trim(), email, notes: (v.notes as string).trim() };
}
export function parseSupplierIds(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length > 100 || value.some(id => !validId(id)) || new Set(value).size !== value.length) return null;
  return value;
}
export async function linkSuppliers(tx: Prisma.TransactionClient, workspaceId: string, ingredientId: string, ids: string[]) {
  const count = await tx.sharedSupplier.count({ where: { workspaceId, id: { in: ids } } });
  if (count !== ids.length) throw new SupplierConflict("Uno de los proveedores ya no está disponible en esta cafetería.");
  await tx.sharedIngredientSupplier.deleteMany({ where: { workspaceId, ingredientId } });
  if (ids.length) await tx.sharedIngredientSupplier.createMany({ data: ids.map(supplierId => ({ workspaceId, ingredientId, supplierId })) });
}
const versionValid = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) >= 0 && Number(value) < 2147483647;
export const supplierRoutes = Router();
supplierRoutes.get("/suppliers", async (_req, res, next) => {
  try {
    const rows = await withSharedWorkspace(centralDb, res.locals.actor, res.locals.workspace, ["owner", "manager", "staff"], tx => tx.sharedSupplier.findMany({ where: { workspaceId: res.locals.workspace }, orderBy: [{ name: "asc" }, { id: "asc" }], select: { id: true, name: true, contact: true, phone: true, email: true, notes: true, version: true } }));
    return res.json(rows);
  } catch (error) { return next(error); }
});
supplierRoutes.post("/suppliers", async (req, res, next) => {
  const input = parseSupplier(req.body);
  if (!input || !validId(req.body.id)) return res.status(400).json({ error: "Datos de proveedor inválidos." });
  try {
    const saved = await withSharedWorkspace(centralDb, res.locals.actor, res.locals.workspace, ["owner", "manager", "staff"], tx => tx.sharedSupplier.create({ data: { ...input, id: req.body.id, workspaceId: res.locals.workspace } }));
    const { workspaceId: _workspace, ...supplier } = saved;
    return res.status(201).json(supplier);
  } catch (error) { return next(error); }
});
supplierRoutes.put("/suppliers/:id", async (req, res, next) => {
  const input = parseSupplier(req.body);
  if (!input || !validId(req.params.id) || !versionValid(req.body.version)) return res.status(400).json({ error: "Datos de proveedor inválidos." });
  try {
    const result = await withSharedWorkspace(centralDb, res.locals.actor, res.locals.workspace, ["owner", "manager", "staff"], tx => tx.sharedSupplier.updateMany({ where: { workspaceId: res.locals.workspace, id: req.params.id as string, version: req.body.version }, data: { ...input, version: { increment: 1 } } }));
    if (!result.count) throw new SupplierConflict("El proveedor cambió o ya no está disponible. Actualizá la vista.");
    return res.sendStatus(204);
  } catch (error) { return next(error); }
});
supplierRoutes.delete("/suppliers/:id", async (req, res, next) => {
  if (!validId(req.params.id) || !versionValid(req.body?.version)) return res.status(400).json({ error: "Proveedor inválido." });
  try {
    const result = await withSharedWorkspace(centralDb, res.locals.actor, res.locals.workspace, ["owner", "manager", "staff"], tx => tx.sharedSupplier.deleteMany({ where: { workspaceId: res.locals.workspace, id: req.params.id as string, version: req.body.version } }));
    if (!result.count) throw new SupplierConflict("El proveedor cambió o ya no está disponible. Actualizá la vista.");
    return res.sendStatus(204);
  } catch (error) { return next(error); }
});
