import { createHash, randomUUID } from "node:crypto";
import { productAlias } from "./client";

// Cache ES candidate IDs only; authoritative prices, stock and visibility are always read from MySQL.
const namespace = "souqhub:search:" + createHash("sha256")
  .update(JSON.stringify([process.env.DB_NAME, productAlias])).digest("hex");
const revisionKey = namespace + ":revision";
const ttl = 15;

export async function invalidateCandidateCache() {
  try {
    const { redis } = await import("../auth/session");
    if (redis.isReady) await redis.set(revisionKey, randomUUID());
  } catch { /* Short TTL bounds staleness when Redis is down. */ }
}

export async function candidateIds(query: object, fetchIds: () => Promise<string[]>) {
  let key: string | undefined;
  try {
    const { redis } = await import("../auth/session");
    if (redis.isReady) {
      const revision = await redis.get(revisionKey);
      key = namespace + ":" + createHash("sha256").update(JSON.stringify([revision, query])).digest("hex");
      const cached = await redis.get(key);
      if (cached) {
        const ids: unknown = JSON.parse(cached);
        if (Array.isArray(ids) && ids.length <= 101 && ids.every(id => typeof id === "string" && /^[1-9]\d{0,19}$/.test(id))) return ids as string[];
      }
    }
  } catch { /* Redis is optional for search; fall back to Elasticsearch. */ }
  const ids = await fetchIds();
  if (key) {
    try {
      const { redis } = await import("../auth/session");
      await redis.set(key, JSON.stringify(ids), { EX: ttl });
    } catch { /* Search remains available. */ }
  }
  return ids;
}
