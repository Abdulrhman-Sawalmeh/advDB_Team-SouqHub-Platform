import assert from "node:assert/strict";
import { test } from "node:test";
import type { AddressInfo } from "node:net";
import { randomUUID } from "node:crypto";

test("physical event shards, tenant-only API, cross-shard admin report, idempotent snapshot", async () => {
  assert.equal(process.env.DB_HOST, "127.0.0.1");
  assert.equal(process.env.DB_NAME, "souqhub_advanced_test");
  assert.equal(process.env.DB_PORT, "13410");
  assert.equal(process.env.REDIS_URL, "redis://127.0.0.1:16410/15");
  process.env.ELASTICSEARCH_LOGS = "false";
  const { createApp } = await import("../src/app");
  const { hashPassword } = await import("../src/auth/password");
  const { db } = await import("../src/db/pool");
  const { prisma } = await import("../src/db/prisma");
  const { redis } = await import("../src/auth/session");
  const { apiShardPools, backfillEventShards, closeApiShardPools, verifyShardIdentities } = await import("../src/analytics/eventShards");
  const pools = apiShardPools()!;
  assert.ok(pools);
  await redis.connect();
  const server = createApp().listen(0, "127.0.0.1");
  await new Promise<void>(r => server.once("listening", r));
  const base = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
  const suffix = randomUUID();
  const password = "Test-"+suffix;
  async function actor(role: "ADMIN" | "MERCHANT", tenantId?: number) {
    const email = role.toLowerCase()+"-"+(tenantId??0)+"-"+suffix+"@example.test";
    await prisma.users.create({ data: { name: "Lab actor", email, password_hash: await hashPassword(password), role, tenant_id: tenantId } });
    const logged = await fetch(base+"/api/auth/login", {
      method: "POST", headers: {"content-type":"application/json"}, body: JSON.stringify({email,password}),
    });
    assert.equal(logged.status,200, await logged.clone().text());
    return logged.headers.getSetCookie().map(c=>c.split(";")[0]).join("; ");
  }
  async function get(path: string, cookie: string, status: number) {
    const response = await fetch(base+path, {headers: {Cookie:cookie}});
    const body = await response.json();
    assert.equal(response.status,status, JSON.stringify(body));
    return body;
  }
  try {
    const uuids = await verifyShardIdentities(pools);
    assert.notEqual(uuids[0],uuids[1]);
    const snapshot = await backfillEventShards(db,pools,2000);
    assert.equal(snapshot.processed,100000);
    assert.deepEqual(snapshot.distribution,[50000,50000]);
    const repeat = await backfillEventShards(db,pools,2000);
    assert.equal(repeat.processed,100000);
    const admin = await actor("ADMIN"), one = await actor("MERCHANT",1), two = await actor("MERCHANT",2);
    const period = "?start=2025-12-01&end=2026-02-01";
    const a = await get("/api/merchant/stores/1/event-analytics"+period,one,200);
    const b = await get("/api/merchant/stores/2/event-analytics"+period,two,200);
    assert.deepEqual(a.queriedShards,[1]);
    assert.deepEqual(b.queriedShards,[0]);
    assert.equal(a.total,"25000");
    assert.equal(b.total,"25000");
    await get("/api/merchant/stores/2/event-analytics"+period,one,404);
    await get("/api/admin/event-analytics"+period,one,403);
    await get("/api/admin/event-analytics"+period,"",401);
    const platform=await get("/api/admin/event-analytics"+period,admin,200);
    assert.deepEqual(platform.queriedShards,[0,1]);
    assert.equal(platform.total,"100000");
    const narrow=await get("/api/admin/event-analytics?start=2026-01-01&end=2026-01-31",admin,200);
    assert.ok(BigInt(narrow.total)>0n && BigInt(narrow.total)<100000n);
    console.log("PASS distinct MySQL server UUIDs", uuids.join(" "));
    console.log("PASS snapshot replay: 100,000 facts, 50,000 per shard; no duplicates");
    console.log("PASS tenant routing: merchant 1 → shard 1, merchant 2 → shard 0; cross-tenant API 404, merchant admin API 403");
    console.log("PASS cross-shard platform total",platform.total,"period January",narrow.total);
  } finally {
    await new Promise<void>((resolve,reject)=>server.close(err=>err?reject(err):resolve()));
    await closeApiShardPools();
    await redis.quit();
    await db.end();
    await prisma.$disconnect();
  }
});
