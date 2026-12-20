import assert from "node:assert/strict";
import { test } from "node:test";
import { configuredShardPools, shardForTenant } from "../src/analytics/eventShards";
test("stable tenant routing, with invalid and aliased endpoints rejected", () => {
  assert.equal(shardForTenant(1), 1);
  assert.equal(shardForTenant(2), 0);
  assert.equal(shardForTenant(4294967295), 1);
  for (const id of [0, -1, 1.5, 4294967296, NaN]) assert.throws(() => shardForTenant(id), RangeError);
  assert.equal(configuredShardPools({}), null);
  assert.throws(() => configuredShardPools({EVENT_SHARD_0_URL: "mysql://u:p@localhost:3306/db"}));
  assert.throws(() => configuredShardPools({EVENT_SHARD_0_URL: "mysql://u:p@localhost:3306/db", EVENT_SHARD_1_URL: "mysql://u:p@localhost:3306/other"}));
});
