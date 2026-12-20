import { createPool } from "mysql2/promise";
import { backfillEventShards, configuredShardPools } from "./eventShards";

async function main() {
  const shards = configuredShardPools();
  if (!shards) throw new Error("Both EVENT_SHARD URLs are required");
  const source = createPool({
    host: process.env.DB_HOST, port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER, password: process.env.DB_PASSWORD, database: process.env.DB_NAME,
    connectionLimit: 1, connectTimeout: 3000, supportBigNumbers: true, bigNumberStrings: true,
  });
  try {
    // Use a SELECT-only source account, and an INSERT-only/UPDATE source_id target account.
    console.log(JSON.stringify(await backfillEventShards(source, shards, Number(process.env.EVENT_SHARD_BATCH_SIZE || 1000)), null, 2));
  } finally {
    await Promise.all([source.end(), ...shards.map(p => p.end())]);
  }
}
main().catch((error) => {
  // Avoid leaking connection configuration or credentials.
  console.error("Analytics snapshot failed:", error instanceof Error ? error.name : "Unknown");
  process.exitCode = 1;
});
