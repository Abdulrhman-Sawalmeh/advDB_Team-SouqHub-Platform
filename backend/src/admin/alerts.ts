export type OperationsHealth = {
  database: {status:string}; redis:{status:string}; elasticsearch:{status:string};
  searchSync:{pending:number; oldestChange:Date|null};
  logShipping:{enabled:boolean; pending:number; dropped:number; rejected:number; lastError:string|null};
};
export function operationsAlerts(health: OperationsHealth, now = Date.now()) {
  const alerts: {code:string; severity:"critical"|"warning"}[] = [];
  for (const [code, probe] of [["DATABASE_DOWN",health.database],["REDIS_DOWN",health.redis],["SEARCH_DOWN",health.elasticsearch]] as const) {
    if (probe.status!=="ok") alerts.push({code,severity:"critical"});
  }
  if (health.searchSync.pending > 0 && health.searchSync.oldestChange &&
    now-health.searchSync.oldestChange.getTime()>60_000) alerts.push({code:"SEARCH_SYNC_STALE",severity:"warning"});
  if (!health.logShipping.enabled) alerts.push({code:"LOG_SHIPPING_DISABLED",severity:"warning"});
  if (health.logShipping.lastError) alerts.push({code:"LOG_SHIPPING_ERROR",severity:"warning"});
  if (health.logShipping.dropped>0 || health.logShipping.rejected>0) alerts.push({code:"LOGS_LOST",severity:"warning"});
  return alerts;
}
