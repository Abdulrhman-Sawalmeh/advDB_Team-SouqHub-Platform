import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import express from "express";
import { createPublicCatalogRouter } from "../src/routes/publicCatalog";
import type { CatalogRepository, ProductQuery } from "../src/catalog/repository";

test("public catalogue HTTP contract", async (t) => {
  const store = { id: 1, name: "Test store", slug: "test-store", description: null, logoUrl: null, contactEmail: null, contactPhone: null, currency: "USD" };
  const product = {
    id: "9007199254740993", title: "Test product", description: null, imageUrl: null, category: "Books", price: "12.50",
    stockQty: 2, storeId: store.id,
    store: { id: store.id, name: store.name, slug: store.slug, currency: store.currency },
  };
  let productQuery: ProductQuery | undefined;
  let requestedProductId: string | undefined;
  let fail = false;
  const repo: CatalogRepository = {
    async listStores(page) { return { items: [store], ...page, hasMore: false }; },
    async getStore(id) { return id === 1 ? store : null; },
    async listProducts(query) {
      productQuery = query;
      if (fail) throw new Error("private database detail");
      return { items: [product], page: query.page, pageSize: query.pageSize, hasMore: false };
    },
    async getProduct(id) {
      requestedProductId = id;
      return id === product.id ? product : null;
    },
    async listCategories(page) { return { items: ["Books"], ...page, hasMore: false }; },
  };
  const app = express();
  app.use("/api/catalog", createPublicCatalogRouter(repo));
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => { server.closeAllConnections(); return new Promise<void>((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  }); });
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const get = (path: string) => fetch(`http://127.0.0.1:${address.port}/api/catalog${path}`);

  await t.test("guest list, filters and pagination", async () => {
    const result = await get("/products?storeId=1&category=Books&page=2&pageSize=10");
    assert.equal(result.status, 200);
    assert.equal(result.headers.get("cache-control"), "no-store");
    assert.deepEqual(productQuery, { storeId: 1, category: "Books", page: 2, pageSize: 10 });
    assert.deepEqual(await result.json(), { items: [product], page: 2, pageSize: 10, hasMore: false });
    const stores = await get("/stores");
    assert.deepEqual(await stores.json(), { items: [store], page: 1, pageSize: 24, hasMore: false });
    assert.deepEqual(await (await get("/stores/1")).json(), { store });
    assert.deepEqual(await (await get("/categories")).json(), { items: ["Books"], page: 1, pageSize: 24, hasMore: false });
  });

  await t.test("BIGINT identifiers remain strings", async () => {
    const result = await get("/products/" + product.id);
    assert.equal(result.status, 200);
    assert.equal(requestedProductId, product.id);
    assert.deepEqual(await result.json(), { product });
  });

  await t.test("invalid inputs are rejected", async () => {
    for (const path of ["/products/18446744073709551616", "/products/abc", "/stores/4294967296",
      "/products?page=0", "/products?pageSize=101", "/products?storeId=0",
      "/products?category=", "/products?page=1&page=2", "/products?unknown=1"]) {
      assert.equal((await get(path)).status, 400, path);
    }
  });

  await t.test("missing resources and database failures", async () => {
    assert.equal((await get("/stores/2")).status, 404);
    assert.equal((await get("/products/2")).status, 404);
    fail = true;
    const result = await get("/products");
    assert.equal(result.status, 500);
    assert.deepEqual(await result.json(), { message: "Could not load the catalogue." });
  });
});
