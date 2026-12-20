import { createPool, type Pool, type RowDataPacket } from "mysql2/promise";

export type TenantStore = { tenantId: number; storeId: number };
export type Period = { start: string; end: string }; // inclusive ISO dates
interface Fact extends RowDataPacket {
  source_id: string; tenant_id: number; store_id: number; event_type: string; occurred_at: string;
}
interface CountRow extends RowDataPacket { event_type: string; count: string }
interface Identity extends RowDataPacket { uuid: string }
export type ShardPools = readonly [Pool, Pool];

export function shardForTenant(tenantId: number): 0 | 1 {
  if (!Number.isSafeInteger(tenantId) || tenantId < 1 || tenantId > 4_294_967_295) {
    throw new RangeError("Invalid tenant ID");
  }
  return (tenantId % 2) as 0 | 1;
}

function poolForUrl(raw: string): Pool {
  const url = new URL(raw);
  if (url.protocol !== "mysql:" || !url.hostname || !url.username || !url.pathname.slice(1)) {
    throw new Error("Invalid analytics MySQL URL");
  }
  return createPool({
    host: url.hostname, port: Number(url.port || 3306), user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password), database: decodeURIComponent(url.pathname.slice(1)),
    connectionLimit: 3, connectTimeout: 2500, supportBigNumbers: true, bigNumberStrings: true,
    dateStrings: true,
  });
}

export function configuredShardPools(env = process.env): ShardPools | null {
  const a = env.EVENT_SHARD_0_URL, b = env.EVENT_SHARD_1_URL;
  if (!a && !b) return null;
  if (!a || !b) throw new Error("Configure both analytics shards");
  const x = new URL(a), y = new URL(b);
  if (x.hostname === y.hostname && (x.port || "3306") === (y.port || "3306")) {
    throw new Error("Analytics shards must use independent MySQL servers");
  }
  return [poolForUrl(a), poolForUrl(b)];
}

let pools: ShardPools | null | undefined;
export function apiShardPools() {
  if (pools === undefined) pools = configuredShardPools();
  return pools;
}
export async function closeApiShardPools() {
  if (pools) await Promise.all(pools.map(p => p.end()));
  pools = undefined;
}

export async function verifyShardIdentities(shards: ShardPools) {
  const uuids = await Promise.all(shards.map(async pool => {
    const [rows] = await pool.query<Identity[]>("SELECT @@server_uuid AS uuid");
    return rows[0].uuid;
  }));
  if (uuids[0] === uuids[1]) throw new Error("Both shard connections reach the same MySQL server");
  return uuids;
}

async function counts(pool: Pool, period: Period, owner?: TenantStore) {
  const scope = owner ? " AND tenant_id = ? AND store_id = ?" : "";
  const parameters = [period.start, period.end, ...(owner ? [owner.tenantId, owner.storeId] : [])];
  const [rows] = await pool.query<CountRow[]>({
    sql: "SELECT event_type, CAST(COUNT(*) AS CHAR) AS count FROM event_facts " +
      "WHERE occurred_at >= ? AND occurred_at < DATE_ADD(?, INTERVAL 1 DAY)" + scope +
      " GROUP BY event_type ORDER BY event_type",
    timeout: 10_000,
  }, parameters);
  return rows;
}

export async function eventReport(shards: ShardPools, period: Period, owner?: TenantStore) {
  const indexes = owner ? [shardForTenant(owner.tenantId)] : [0, 1] as const;
  // Fail closed if any required shard fails. Never report a partial total as complete.
  const results = await Promise.all(indexes.map(async shard => ({
    shard, rows: await counts(shards[shard], period, owner),
  })));
  const sum = new Map<string, bigint>();
  for (const { rows } of results) for (const row of rows) {
    sum.set(row.event_type, (sum.get(row.event_type) ?? 0n) + BigInt(row.count));
  }
  return {
    period, queriedShards: indexes, source: "snapshot" as const,
    events: [...sum].sort(([a], [b]) => a.localeCompare(b)).map(([type, count]) => ({ type, count: count.toString() })),
    total: [...sum.values()].reduce((a, b) => a + b, 0n).toString(),
  };
}

// A bounded, consistent snapshot of the append-only source. Repeat from the beginning
// to pick up newly committed rows, including a late commit with a lower auto-increment ID.
// Only minimal, non-PII attributes move to shards; the source is never modified.
// Run one importer at a time and keep the source event IDs/timestamps immutable.
export async function backfillEventShards(source: Pool, shards: ShardPools, batchSize = 1000) {
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 5000) throw new RangeError("Invalid batch size");
  const ids = await verifyShardIdentities(shards);
  const connection = await source.getConnection();
  try {
    const [identity] = await connection.query<Identity[]>("SELECT @@server_uuid AS uuid");
    if (ids.includes(identity[0].uuid)) throw new Error("Analytics must not write to the OLTP server");
    await connection.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ");
    await connection.query("START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY");
    let cursor = "0", processed = 0;
    const distribution = [0, 0];
    for (;;) {
      const [rows] = await connection.execute<Fact[]>(
        "SELECT CAST(id AS CHAR) AS source_id, tenant_id, store_id, event_type, " +
        "DATE_FORMAT(occurred_at, '%Y-%m-%d %H:%i:%s.%f') AS occurred_at FROM events " +
        "WHERE id > CAST(? AS UNSIGNED) ORDER BY id LIMIT ?", [cursor, batchSize],
      );
      if (!rows.length) break;
      const buckets: [Fact[], Fact[]] = [[], []];
      for (const row of rows) buckets[shardForTenant(row.tenant_id)].push(row);
      await Promise.all(buckets.map(async (bucket, shard) => {
        if (!bucket.length) return;
        const values = bucket.map(row => [row.source_id, row.tenant_id, row.store_id, row.event_type, row.occurred_at]);
        // Immutable projection: rerunning a snapshot safely ignores a previously copied key.
        await shards[shard as 0 | 1].query(
          "INSERT INTO event_facts (source_id, tenant_id, store_id, event_type, occurred_at) VALUES ? " +
          "ON DUPLICATE KEY UPDATE source_id = event_facts.source_id", [values],
        );
        distribution[shard] += values.length;
      }));
      processed += rows.length;
      cursor = rows[rows.length - 1].source_id;
    }
    await connection.commit();
    return { processed, distribution, lastSourceId: cursor, serverUUIDs: ids };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}
