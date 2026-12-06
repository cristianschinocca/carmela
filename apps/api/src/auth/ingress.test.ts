import assert from "node:assert/strict";
import { test } from "node:test";
import express from "express";
import { requireAuthClientIp } from "./ingress.js";

test("en producción rechaza la autenticación sin una IP válida del proxy", async () => {
  const app = express(); app.use(requireAuthClientIp(true, ["127.0.0.1"])); app.get("/", (_req, res) => res.sendStatus(204));
  const server = app.listen(0, "127.0.0.1"); await new Promise<void>(resolve => server.once("listening", resolve));
  const address = server.address(); if (!address || typeof address === "string") throw new Error("Sin puerto");
  const url = `http://127.0.0.1:${address.port}/`;
  try {
    assert.equal((await fetch(url)).status, 503);
    assert.equal((await fetch(url, { headers: { "x-real-ip": "198.51.100.1, 127.0.0.1" } })).status, 503);
    assert.equal((await fetch(url, { headers: { "x-real-ip": "198.51.100.1" } })).status, 204);
    assert.equal((await fetch(url, { headers: { "x-real-ip": "2001:db8::1" } })).status, 204);
  } finally { await new Promise<void>(resolve => server.close(() => resolve())); }
});

test("rechaza cabeceras de conexiones que no provienen de un proxy confiable", async () => {
  const app = express(); app.use(requireAuthClientIp(true, ["192.0.2.1"])); app.get("/", (_req, res) => res.sendStatus(204));
  const server = app.listen(0, "127.0.0.1"); await new Promise<void>(resolve => server.once("listening", resolve));
  const address = server.address(); if (!address || typeof address === "string") throw new Error("Sin puerto");
  try {
    assert.equal((await fetch(`http://127.0.0.1:${address.port}/`, { headers: { "x-real-ip": "198.51.100.1" } })).status, 503);
  } finally { await new Promise<void>(resolve => server.close(() => resolve())); }
});
