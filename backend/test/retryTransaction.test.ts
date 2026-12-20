import assert from "node:assert/strict";
import { test } from "node:test";
import { retryTransaction } from "../src/db/retryTransaction";
test("transaction retry retries explicit deadlocks, not ambiguous errors", async () => {
  let attempts = 0;
  assert.equal(await retryTransaction(async () => {
    if (++attempts === 1) throw Object.assign(new Error("deadlock"), {code:"P2034"});
    return "done";
  }),"done");
  assert.equal(attempts,2);
  attempts=0;
  await assert.rejects(retryTransaction(async () => {
    attempts++;
    throw Object.assign(new Error("connection lost"),{code:"ECONNRESET"});
  }), /connection lost/);
  assert.equal(attempts,1);
});
