import assert from "node:assert/strict";
import { test } from "node:test";
import { operationsAlerts, type OperationsHealth } from "../src/admin/alerts";
test("operations alerts detect unavailable services, stale sync, and log loss", () => {
  const healthy: OperationsHealth={database:{status:"ok"},redis:{status:"ok"},elasticsearch:{status:"ok"},searchSync:{pending:0,oldestChange:null},logShipping:{enabled:true,pending:0,dropped:0,rejected:0,lastError:null}};
  assert.deepEqual(operationsAlerts(healthy),[]);
  const changed={...healthy,redis:{status:"unavailable"},searchSync:{pending:1,oldestChange:new Date(1000)},logShipping:{...healthy.logShipping,dropped:1,lastError:"failure"}};
  assert.deepEqual(operationsAlerts(changed,62000).map(a=>a.code),["REDIS_DOWN","SEARCH_SYNC_STALE","LOG_SHIPPING_ERROR","LOGS_LOST"]);
});
