import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test, after } from "node:test";
import express from "express";
process.env.CONTROL_DATABASE_URL ??= "postgresql://test:test@localhost:5432/test";
const { centralDb } = await import("@mistro/db/central");
const { readPublicMenu, publicMenuRoutes } = await import("./publicMenu.js");
after(() => centralDb.$disconnect());

test("el enlace público valida el identificador y no requiere sesión", async () => {
  const app = express();
  app.use("/menu", publicMenuRoutes(async id => id === "cafe-a" ? { business: { name: "A", address: "", hours: "", instagram: "" }, categories: [], products: [] } : null));
  const server = app.listen(0, "127.0.0.1"); await new Promise<void>(resolve => server.once("listening", resolve));
  const address = server.address(); if (!address || typeof address === "string") throw new Error("Sin puerto");
  try {
    const base = `http://127.0.0.1:${address.port}/menu/`;
    assert.equal((await fetch(base + "cafe-a")).status, 200);
    assert.equal((await fetch(base + "inexistente")).status, 404);
    assert.equal((await fetch(base + "INVALIDO")).status, 404);
  } finally { await new Promise<void>(resolve => server.close(() => resolve())); }
});

test("publica solo los datos visibles de cada cafetería activa", { skip: process.env.PUBLIC_MENU_TEST !== "1" }, async () => {
  const suffix = randomUUID().slice(0, 8), a = `public-a-${suffix}`, b = `public-b-${suffix}`;
  try {
    for (const [id, name] of [[a,"Café A"],[b,"Café B"]]) {
      await centralDb.workspace.create({ data: { id, name, databaseKey: id.replaceAll("-", "_"), storageMode: "shared", status: "active" } });
      await centralDb.$transaction(async tx => {
        await tx.$queryRaw`SELECT set_config('mistro.workspace_id', ${id}, true)`;
        await tx.sharedBusinessSettings.create({ data: { workspaceId: id, name, address: `${name} dirección`, hours: "Lunes 8 a 20", instagram: "cafetest" } });
        const category = await tx.sharedCatalogCategory.create({ data: { workspaceId: id, name: "Bebidas" } });
        await tx.sharedCatalogProduct.createMany({ data: [
          { workspaceId:id, categoryId:category.id, legacyId:1, name:`Visible ${name}`, price:100, onlineVisible:true },
          { workspaceId:id, categoryId:category.id, legacyId:2, name:`Oculto ${name}`, price:200, onlineVisible:false },
          { workspaceId:id, categoryId:category.id, legacyId:3, name:`Agotado ${name}`, price:300, available:false },
        ] });
      });
    }
    const menu = await readPublicMenu(a); assert.equal(menu?.business.name, "Café A");
    assert.deepEqual(menu?.products.map(p => p.name), ["Visible Café A"]);
    assert.equal((await readPublicMenu(b))?.business.name, "Café B");
    await centralDb.workspace.update({where:{id:b},data:{status:"pending"}});
    assert.equal(await readPublicMenu(b), null);
  } finally {
    for (const id of [a,b]) {
      await centralDb.$transaction(async tx => { await tx.$queryRaw`SELECT set_config('mistro.workspace_id', ${id}, true)`; await tx.sharedCatalogProduct.deleteMany({where:{workspaceId:id}}); await tx.sharedCatalogCategory.deleteMany({where:{workspaceId:id}}); await tx.sharedBusinessSettings.deleteMany({where:{workspaceId:id}}); });
      await centralDb.workspace.deleteMany({where:{id}});
    }
  }
});
