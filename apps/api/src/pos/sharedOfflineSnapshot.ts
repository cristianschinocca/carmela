import { centralDb } from "@mistro/db/central";
import { withSharedWorkspace } from "../db/sharedWorkspace.js";

/** Caja y existencias deben corresponder a una misma lectura para operar offline. */
export async function readSharedOfflineInventory(db: typeof centralDb, userId: string, workspaceId: string) {
  return withSharedWorkspace(db, userId, workspaceId, ["owner"], async (tx) => {
    if (!await tx.sharedOperationsImport.findUnique({ where: { workspaceId } }) || !await tx.sharedInventoryImport.findUnique({ where: { workspaceId } })) throw new Error("La migración de caja y stock todavía no está completa.");
    const shift = await tx.sharedCashShift.findFirst({ where: { workspaceId, closedAt: null }, select: { id: true, version: true, openingAmount: true } });
    const movements = shift ? await tx.sharedCashMovement.findMany({ where: { workspaceId, shiftId: shift.id, payment: "Efectivo", voidedAt: null }, select: { amount: true, direction: true } }) : [];
    const sales = shift ? await tx.sharedSale.aggregate({ where: { workspaceId, cashShiftId: shift.id, payment: "Efectivo" }, _sum: { total: true } }) : null;
    const productStock = await tx.sharedProductStock.findMany({ where: { workspaceId }, select: { productId: true, quantity: true, enabled: true, version: true } });
    const ingredients = await tx.sharedInventoryIngredient.findMany({ where: { workspaceId }, select: { id: true, name: true, quantity: true, unit: true, version: true } });
    const recipes = await tx.sharedInventoryRecipe.findMany({ where: { workspaceId }, select: { id: true, productId: true, version: true, ingredients: { select: { ingredientId: true, quantity: true, unit: true } } } });
    const cash = shift ? { id: shift.id, version: shift.version, expectedAmount: movements.reduce((sum, item) => sum + (item.direction === "in" ? item.amount : -item.amount), shift.openingAmount + (sales?._sum.total ?? 0n)).toString() } : null;
    return { cash, productStock, ingredients: ingredients.map((item) => ({ ...item, quantity: item.quantity.toString() })), recipes: recipes.map((recipe) => ({ ...recipe, ingredients: recipe.ingredients.map((line) => ({ ...line, quantity: line.quantity.toString() })) })) };
  }, "RepeatableRead");
}
