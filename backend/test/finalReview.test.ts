import assert from "node:assert/strict";
import { test } from "node:test";
import { once } from "node:events";
import express from "express";
import { mediaUrl } from "../src/catalog/media";
import { apiDocsRouter } from "../src/routes/apiDocs";
import { candidateIds } from "../src/search/cache";

// Set a test-only secret before any lazy session module import in this test file.
const testSecret = process.env.JWT_SECRET ?? "a".repeat(64);
process.env.JWT_SECRET = testSecret;

test("validate optional merchant media URLs", () => {
  for (const value of [null, undefined, "https://example.test/photo.png"]) assert.ok(mediaUrl.safeParse(value).success);
  for (const value of ["http://example.test/a", "javascript:alert(1)", "data:image/png;base64,AAAA", "https://user:password@example.test/a"]) {
    assert.equal(mediaUrl.safeParse(value).success, false);
  }
});

test("search candidates fall back to Elasticsearch fetch when Redis is disconnected", async () => {
  let calls = 0;
  const ids = await candidateIds({ query: "sample" }, async () => { calls++; return ["18446744073709551615"]; });
  assert.deepEqual(ids, ["18446744073709551615"]);
  assert.equal(calls, 1);
});

test("session identity contains version and revoked or legacy tokens are rejected", async (t) => {
  const { createSession, getSessionIdentity, revokeSession, redis } = await import("../src/auth/session");
  const { SignJWT } = await import("jose");
  const cache = new Map<string, string>();
  t.mock.method(redis, "set", async (key: string, value: string) => { cache.set(key, value); return "OK"; });
  t.mock.method(redis, "get", async (key: string) => cache.get(key) ?? null);
  t.mock.method(redis, "del", async (key: string) => Number(cache.delete(key)));
  const token = await createSession(37, 4);
  assert.deepEqual(await getSessionIdentity(token), { userId: 37, sessionVersion: 4 });
  const legacy = await new SignJWT({}).setProtectedHeader({ alg: "HS256" }).setIssuer("souqhub")
    .setSubject("37").setJti("legacy").setExpirationTime("1h").sign(Buffer.from(testSecret, "hex"));
  cache.set("souqhub:session:legacy", "37");
  assert.equal(await getSessionIdentity(legacy), null);
  await revokeSession(token);
  assert.equal(await getSessionIdentity(token), null);
});

test("OpenAPI document and local Swagger assets are served", async (t) => {
  const app = express();
  app.use("/api", apiDocsRouter);
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => { server.closeAllConnections(); return new Promise<void>((resolve) => server.close(() => resolve())); });
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const base = "http://127.0.0.1:" + address.port;
  const response = await fetch(base + "/api/openapi.json");
  assert.equal(response.status, 200);
  const spec = await response.json();
  assert.equal(spec.openapi, "3.1.0");
  assert.ok(spec.paths["/api/auth/password"].patch);
  assert.ok(spec.paths["/api/merchant/stores/{storeId}/sales"].get);
  assert.match(await (await fetch(base + "/api/docs")).text(), /SwaggerUIBundle/);
  const css = await fetch(base + "/api/docs-assets/swagger-ui.css");
  assert.equal(css.status, 200);
  await css.body?.cancel();
  assert.equal((await fetch(base + "/api/docs-assets/package.json")).status, 404);
});
