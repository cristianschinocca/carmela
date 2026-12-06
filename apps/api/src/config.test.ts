import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";

const load = (nodeEnv: string, authUrl: string, frontendOrigin: string, proxies = "127.0.0.1") => spawnSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", "await import('./src/config.ts')"], {
  cwd: process.cwd(), env: { ...process.env, NODE_ENV: nodeEnv, AUTH_TRUSTED_PROXY_IPS: proxies, BETTER_AUTH_SECRET: "x".repeat(40), BETTER_AUTH_URL: authUrl, FRONTEND_ORIGIN: frontendOrigin }, encoding: "utf8",
});
test("exige IPs válidas de proxies confiables en producción", () => {
  assert.notEqual(load("production", "https://api.example.com", "https://app.example.com", "").status, 0);
  assert.notEqual(load("production", "https://api.example.com", "https://app.example.com", "no-es-una-ip").status, 0);
  assert.equal(load("production", "https://api.example.com", "https://app.example.com", "127.0.0.1, ::1").status, 0);
  assert.equal(load("development", "http://localhost:3001", "http://localhost:5174", "").status, 0);
});
test("exige HTTPS en producción y permite HTTP para desarrollo local", () => {
  assert.equal(load("production", "https://api.example.com", "https://app.example.com").status, 0);
  assert.notEqual(load("production", "http://api.example.com", "https://app.example.com").status, 0);
  assert.notEqual(load("production", "https://api.example.com", "http://app.example.com").status, 0);
  assert.equal(load("development", "http://localhost:3001", "http://localhost:5174").status, 0);
});
