import assert from "node:assert/strict";
import { test } from "node:test";
import { LogQueue, type LogDocument } from "../src/observability/logQueue";

const doc = (n: number): LogDocument => ({ "@timestamp": new Date(0).toISOString(), n });

test("batches documents in order and counts shipped and rejected entries", async () => {
  const batches: number[][] = [];
  const queue = new LogQueue({
    batchSize: 2, flushIntervalMs: 60_000,
    send: async (documents) => {
      batches.push(documents.map((d) => d.n as number));
      return { rejected: documents.length === 1 ? 1 : 0 };
    },
  });
  for (const n of [1, 2, 3]) queue.push(doc(n));
  await queue.flush();
  queue.stop();
  assert.deepEqual(batches, [[1, 2], [3]]);
  assert.equal(queue.pending, 0);
  assert.equal(queue.stats.shipped, 2);
  assert.equal(queue.stats.rejected, 1);
});

test("keeps a failed batch for retry and drops the oldest entries when full", async () => {
  let available = false;
  const sent: number[] = [];
  let failures = 0;
  const queue = new LogQueue({
    maxBuffered: 3, batchSize: 10, flushIntervalMs: 60_000,
    onFailure: () => failures++,
    send: async (documents) => {
      if (!available) throw new Error("Elasticsearch down");
      sent.push(...documents.map((d) => d.n as number));
      return { rejected: 0 };
    },
  });
  queue.push(doc(1));
  queue.push(doc(2));
  await queue.flush();
  assert.equal(queue.pending, 2, "failed batch is put back");
  assert.equal(queue.stats.lastError, "Elasticsearch down");
  for (const n of [3, 4]) queue.push(doc(n));
  assert.equal(queue.pending, 3);
  assert.equal(queue.stats.dropped, 1);
  await queue.flush();
  assert.equal(failures, 1, "an outage is reported once, not per retry");
  available = true;
  await queue.flush();
  queue.stop();
  assert.deepEqual(sent, [2, 3, 4]);
  assert.equal(queue.stats.lastError, null, "recovery clears stale failure");
  assert.equal(queue.pending, 0);
});

test("push never throws and documents pushed during a send are kept", async () => {
  let release!: () => void;
  const sent: number[] = [];
  const queue = new LogQueue({
    batchSize: 1, flushIntervalMs: 60_000,
    send: async (documents) => {
      if (sent.length === 0) await new Promise<void>((resolve) => { release = resolve; });
      sent.push(...documents.map((d) => d.n as number));
      return { rejected: 0 };
    },
  });
  queue.push(doc(1));
  queue.push(doc(2));
  queue.push(doc(3));
  release();
  await queue.flush();
  queue.stop();
  assert.deepEqual(sent, [1, 2, 3]);
});
