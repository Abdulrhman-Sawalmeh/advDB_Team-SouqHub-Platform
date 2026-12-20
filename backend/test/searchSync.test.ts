import assert from "node:assert/strict";
import { test } from "node:test";
import { buildSyncBulk, bulkSucceeded, processMarker } from "../src/search/syncModel";

test("sync upserts public products and deletes hidden/missing products without losing BIGINT precision", () => {
  const id = "18446744073709551615";
  const product = { id, title: "Charger", description: null, imageUrl: null, category: "Electronics", price: "35.10", stockQty: 4, storeId: 201, store: { id: 201, name: "Store", slug: "test", currency: "USD" } };
  const lines = buildSyncBulk([id, "12021"], [product]).trimEnd().split("\n").map(line => JSON.parse(line));
  assert.deepEqual(lines[0], { index: { _id: id } });
  assert.equal(lines[1].priceCents, 3510);
  assert.equal(lines[1].stockQty, 4);
  assert.deepEqual(lines[2], { delete: { _id: "12021" } });
});

test("bulk rejects partial or failed responses and permits an already absent document", () => {
  assert.equal(bulkSucceeded([{ index: { status: 201 } }, { delete: { status: 404 } }], 2), true);
  assert.equal(bulkSucceeded([{ delete: { status: 404, error: {} } }], 1), false);
  assert.equal(bulkSucceeded([{ index: { status: 429 } }], 1), false);
  assert.equal(bulkSucceeded([], 1), false);
});

test("a marker is acknowledged only after sync succeeds, preserving its revision", async () => {
  const marker = { kind: "PRODUCT" as const, entityId: "12020", revision: "7" };
  const calls: string[] = [];
  const deps = {
    syncProduct: async (id: string) => { calls.push("product:" + id); },
    syncStore: async (id: string) => { calls.push("store:" + id); },
    acknowledge: async (m: typeof marker | { kind: "STORE"; entityId: string; revision: string }) => { calls.push("ack:" + m.revision); },
  };
  await processMarker(marker, deps);
  assert.deepEqual(calls, ["product:12020", "ack:7"]);
  calls.length = 0;
  await assert.rejects(processMarker(marker, { ...deps, syncProduct: async () => { throw new Error("offline"); } }));
  assert.deepEqual(calls, []);
  await processMarker({ kind: "STORE", entityId: "201", revision: "8" }, deps);
  assert.deepEqual(calls, ["store:201", "ack:8"]);
});
