import type { PublicProduct } from "../catalog/repository";
import { indexDocument } from "./model";

export function buildSyncBulk(ids: string[], products: PublicProduct[]): string {
  const current = new Map(products.map(product => [product.id, product]));
  return ids.flatMap(id => {
    const product = current.get(id);
    return product
      ? [JSON.stringify({ index: { _id: id } }), JSON.stringify(indexDocument(product))]
      : [JSON.stringify({ delete: { _id: id } })];
  }).join("\n") + "\n";
}

export type BulkItem = { index?: { status: number; error?: unknown }; delete?: { status: number; error?: unknown } };

export function bulkSucceeded(items: BulkItem[], expected: number): boolean {
  return items.length === expected && items.every(item => {
    if (item.index) return item.index.status >= 200 && item.index.status < 300 && !item.index.error;
    if (item.delete) return !item.delete.error && (item.delete.status === 200 || item.delete.status === 404);
    return false;
  });
}

export async function processMarker(
  marker: { kind: "PRODUCT" | "STORE"; entityId: string; revision: string },
  dependencies: { syncProduct: (id: string) => Promise<void>; syncStore: (id: string) => Promise<void>; acknowledge: (marker: { kind: "PRODUCT" | "STORE"; entityId: string; revision: string }) => Promise<void> },
) {
  if (marker.kind === "PRODUCT") await dependencies.syncProduct(marker.entityId);
  else await dependencies.syncStore(marker.entityId);
  // Delete only the observed revision: a concurrent committed update stays queued.
  await dependencies.acknowledge(marker);
}
