import { randomUUID } from "node:crypto";
import { db } from "../db/pool";
import { scanPublicProducts } from "../catalog/repository";
import { elastic, ElasticError, productAlias } from "./client";
import { indexDocument, productMapping } from "./model";
import { withSearchLock } from "./lock";

async function main() {
  // Build a new generation; never destroy the live index before a successful build.
  const index = productAlias + "-" + Date.now() + "-" + randomUUID().slice(0, 8);
  await elastic("/" + index, "PUT", productMapping);
  let after = "0";
  let count = 0;
  try {
    for (;;) {
      const products = await scanPublicProducts(after, 500);
      if (!products.length) break;
      const lines = products.flatMap(product => [
        JSON.stringify({ index: { _id: product.id } }), JSON.stringify(indexDocument(product)),
      ]).join("\n") + "\n";
      const bulk = await elastic<{ errors: boolean }>("/" + index + "/_bulk", "POST", lines);
      if (bulk.errors) throw new Error("Bulk indexing contains failed operations.");
      count += products.length;
      after = products[products.length - 1].id;
    }
    await elastic("/" + index + "/_refresh", "POST");
    const result = await elastic<{ count: number }>("/" + index + "/_count");
    if (result.count !== count) throw new Error("Indexed document count mismatch.");
    let previous: string[] = [];
    try {
      const aliases = await elastic<Record<string, unknown>>("/_alias/" + productAlias);
      previous = Object.keys(aliases);
    } catch (error) {
      if (!(error instanceof ElasticError) || error.status !== 404) throw error;
    }
    await elastic("/_aliases", "POST", { actions: [
      ...previous.map(old => ({ remove: { index: old, alias: productAlias } })),
      { add: { index, alias: productAlias } },
    ] });
    console.log("Indexed " + count + " public products; alias " + productAlias + " -> " + index);
    if (previous.length) console.log("Previous index generations retained: " + previous.join(", "));
  } catch (error) {
    console.error("Index build failed. Inspect generation " + index + "; previous generations were not deleted.");
    throw error;
  }
}

withSearchLock(main).then(result => {
  if (!result.acquired) throw new Error("Search synchronization is busy; retry the rebuild.");
}).catch(error => {
  console.error(error instanceof Error ? error.message : "Indexing failed.");
  process.exitCode = 1;
}).finally(() => db.end());
