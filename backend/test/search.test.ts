import assert from "node:assert/strict";
import { test } from "node:test";
import { indexDocument, priceCents, searchBody, matchesCurrentFilters } from "../src/search/model";
import { searchSchema } from "../src/routes/publicSearch";

test("index preserves BIGINT strings and precise decimal cents", () => {
  const product = { id: "18446744073709551615", title: "Charger", description: null, imageUrl: null, category: "Electronics", price: "30.01", stockQty: 25, storeId: 201, store: { id: 201, name: "Test", slug: "test", currency: "USD" } };
  assert.equal(indexDocument(product).productId, product.id);
  assert.equal(indexDocument(product).priceCents, 3001);
  assert.equal(priceCents("99999999.99"), 9999999999);
  assert.throws(() => priceCents("1.001"));
  assert.equal(matchesCurrentFilters(product, { minPrice: "30.02", sort: "relevance", page: 1, pageSize: 24 }), false);
});

test("search defaults, filters, sorting and window validation", () => {
  assert.deepEqual(searchSchema.parse({}), { sort: "relevance", page: 1, pageSize: 24 });
  const q = searchSchema.parse({ q: "Charger", category: "Electronics", storeId: "201", minPrice: "20", maxPrice: "40", currency: "USD", sort: "price_asc", page: "2", pageSize: "10" });
  const body = searchBody(q);
  assert.equal(body.from, 10);
  assert.equal(body.size, 11);
  assert.deepEqual(body.sort, [{ priceCents: "asc" }, { productId: "asc" }]);
  assert.deepEqual(body.query.bool.filter, [{ term: { category: "Electronics" } }, { term: { storeId: 201 } }, { term: { currency: "USD" } }, { range: { priceCents: { gte: 2000, lte: 4000 } } }]);
  for (const input of [{ minPrice: "40", maxPrice: "20" }, { page: "10000" }, { pageSize: "101" }, { q: ["a", "b"] }, { sort: "invalid" }, { unknown: "1" }]) assert.equal(searchSchema.safeParse(input).success, false);
});
