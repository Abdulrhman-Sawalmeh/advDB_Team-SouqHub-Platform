import type { RowDataPacket } from "mysql2";
import { db } from "../db/pool";
import { getPublicProductsByIds } from "../catalog/repository";
import { invalidateCandidateCache } from "./cache";
import { elastic, productAlias } from "./client";
import { buildSyncBulk, bulkSucceeded, processMarker, type BulkItem } from "./syncModel";
import { withSearchLock } from "./lock";

interface Marker extends RowDataPacket {
  kind: "PRODUCT" | "STORE";
  entityId: string;
  revision: string;
}
interface ProductIdRow extends RowDataPacket { id: string }

async function syncIds(ids: string[]) {
  if (!ids.length) return;
  const products = await getPublicProductsByIds(ids);
  const body = buildSyncBulk(ids, products);
  const response = await elastic<{ items: BulkItem[] }>("/" + productAlias + "/_bulk?require_alias=true&refresh=wait_for", "POST", body);
  if (!bulkSucceeded(response.items, ids.length)) throw new Error("Search sync bulk operation failed.");
  await invalidateCandidateCache();
}

// Store status/name/currency changes can affect every product in that store.
// Scan all product IDs, not only visible ones, so suspended/hidden documents are deleted.
async function syncStore(storeId: string) {
  let after = "0";
  for (;;) {
    const [rows] = await db.execute<ProductIdRow[]>(
      "SELECT CAST(id AS CHAR) AS id FROM products WHERE store_id = CAST(? AS UNSIGNED) AND id > CAST(? AS UNSIGNED) ORDER BY id LIMIT 500",
      [storeId, after],
    );
    if (!rows.length) return;
    await syncIds(rows.map(row => row.id));
    after = rows[rows.length - 1].id;
  }
}

async function acknowledge(marker: { kind: "PRODUCT" | "STORE"; entityId: string; revision: string }) {
  await db.execute(
    "DELETE FROM search_sync_queue WHERE kind = ? AND entity_id = CAST(? AS UNSIGNED) AND revision = CAST(? AS UNSIGNED)",
    [marker.kind, marker.entityId, marker.revision],
  );
}

async function drain() {
  return withSearchLock(async () => {
    const [markers] = await db.execute<Marker[]>(
      "SELECT kind, CAST(entity_id AS CHAR) AS entityId, CAST(revision AS CHAR) AS revision FROM search_sync_queue ORDER BY changed_at, kind, entity_id LIMIT 20",
    );
    if (!markers.length) return;
    // Fail closed: never let an absent alias accidentally create a concrete index.
    const aliases = await elastic<Record<string, unknown>>("/_alias/" + productAlias);
    if (Object.keys(aliases).length !== 1) throw new Error("Search alias must point to one index.");
    let failed = false;
    for (const marker of markers) {
      try {
        await processMarker(marker, { syncProduct: id => syncIds([id]), syncStore, acknowledge });
      } catch {
        // Keep failed markers for retry; let unrelated markers in this batch proceed.
        failed = true;
      }
    }
    if (failed) throw new Error("Some search sync markers remain pending.");
  });
}

let started = false;
export function startSearchSync() {
  if (started) return;
  started = true;
  let delay = 1000;
  let reportedFailure = false;
  async function tick() {
    try {
      await drain();
      if (reportedFailure) console.info("Search synchronization recovered.");
      reportedFailure = false;
      delay = 1000;
    } catch {
      if (!reportedFailure) console.warn("Search synchronization pending; check migration, MySQL and Elasticsearch. Retrying.");
      reportedFailure = true;
      delay = Math.min(delay * 2, 30_000);
    } finally {
      setTimeout(() => void tick(), delay).unref();
    }
  }
  setTimeout(() => void tick(), delay).unref();
}
