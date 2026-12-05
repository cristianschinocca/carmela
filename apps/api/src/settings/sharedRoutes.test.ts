import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import express from "express";
process.env.CONTROL_DATABASE_URL ??= "postgresql://test:test@localhost:5432/test";
const { centralDb } = await import("@mistro/db/central");
const { withSharedWorkspace } = await import("../db/sharedWorkspace.js");
const { createSharedSettingsRoutes, parseSettings } = await import("./sharedRoutes.js");
const valid = { name: "Café", address: "Calle 123", hours: "Lunes 8 a 20", instagram: "@cafe", version: 0 };
test("valida datos y normaliza Instagram", () => {
  assert.equal(parseSettings(valid)?.instagram, "cafe");
  for (const value of [{...valid, name: " "}, {...valid, instagram: "https://example.com"}, {...valid, version: -1}, {...valid, address: "a".repeat(241)}, {...valid, hours: "x\n"}]) assert.equal(parseSettings(value), null);
});
test("configuración aislada por cafetería y protegida de cambios concurrentes", { skip: process.env.SHARED_SETTINGS_TEST !== "1" }, async () => {
  const a = `settings-${randomUUID()}`, b = `settings-${randomUUID()}`, owner = randomUUID(), other = randomUUID();
  const app = express(); app.use(express.json());
  app.use("/:workspaceId/settings", createSharedSettingsRoutes({ getSession: async cookie => cookie === "a" ? {user:{id:owner}} : cookie === "b" ? {user:{id:other}} : null, allowedOrigin: origin => origin === "http://test.local" }));
  const server = app.listen(0,"127.0.0.1"); await new Promise<void>(resolve => server.once("listening",resolve));
  const address = server.address(); if (!address || typeof address === "string") throw new Error("Sin puerto");
  const send = (workspace: string, method = "GET", body?: unknown, cookie = "a", origin = "http://test.local") => fetch(`http://127.0.0.1:${address.port}/${workspace}/settings`, { method, headers:{cookie,origin,"content-type":"application/json"}, ...(body ? {body:JSON.stringify(body)} : {}) });
  try {
    await centralDb.user.createMany({data:[owner,other].map(id => ({id,name:"Test",email:`${id}@test.local`,emailVerified:false}))});
    for (const [workspace,user] of [[a,owner],[b,other]]) await centralDb.workspace.create({data:{id:workspace,name:"Original",databaseKey:workspace.replaceAll("-","_"),storageMode:"shared",memberships:{create:{userId:user,role:"owner"}}}});
    await centralDb.workspaceMembership.create({data:{workspaceId:a,userId:other,role:"staff"}});
    assert.equal((await send(a,"GET",undefined,"")).status,401);
    assert.equal((await send(a,"GET",undefined,"b")).status,404);
    assert.equal((await send(b)).status,404);
    assert.equal((await send(a,"PUT",valid,"a","http://evil.local")).status,403);
    assert.deepEqual(await (await send(a)).json(), {name:"Original",address:"",hours:"",instagram:"",version:0});
    const writes = await Promise.all([send(a,"PUT",valid),send(a,"PUT",valid)]);
    assert.deepEqual(writes.map(item => item.status).sort(),[200,409]);
    assert.equal((await send(a,"PUT",valid)).status,409);
    const saved = await (await send(a)).json() as typeof valid; assert.equal(saved.instagram,"cafe"); assert.equal(saved.version,1);
    assert.equal((await send(a,"PUT",{...saved,name:"Nuevo"})).status,200);
    assert.equal((await send(b,"GET",undefined,"b")).status,200);
    assert.equal((await (await send(b,"GET",undefined,"b")).json() as typeof valid).name,"Original");
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
    for (const workspace of [a,b]) if (await centralDb.workspace.findUnique({where:{id:workspace}})) {
      await withSharedWorkspace(centralDb, workspace === a ? owner : other, workspace, ["owner"], tx => tx.sharedBusinessSettings.deleteMany({where:{workspaceId:workspace}}));
      await centralDb.workspaceMembership.deleteMany({where:{workspaceId:workspace}}); await centralDb.workspace.delete({where:{id:workspace}});
    }
    await centralDb.user.deleteMany({where:{id:{in:[owner,other]}}}); await centralDb.$disconnect();
  }
});
