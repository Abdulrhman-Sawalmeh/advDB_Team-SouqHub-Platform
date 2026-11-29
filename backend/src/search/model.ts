import type { PublicProduct } from "../catalog/repository";

export const productMapping = {
  settings: { number_of_shards: 1, number_of_replicas: 0 },
  mappings: { dynamic: "strict", properties: {
    productId: { type: "keyword" },
    title: { type: "text", fields: { keyword: { type: "keyword" } } },
    category: { type: "keyword", fields: { text: { type: "text" } } },
    storeId: { type: "long" },
    storeName: { type: "text" },
    currency: { type: "keyword" },
    priceCents: { type: "long" },
    stockQty: { type: "integer" },
  } },
};

export function priceCents(price: string): number {
  if (!/^(?:0|[1-9]\d{0,7})(?:\.\d{1,2})?$/.test(price)) throw new Error("Invalid product price.");
  const [whole, fraction = ""] = price.split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
}

export function indexDocument(product: PublicProduct) {
  return { productId: product.id, title: product.title, category: product.category,
    storeId: product.storeId, storeName: product.store.name, currency: product.store.currency,
    priceCents: priceCents(product.price), stockQty: product.stockQty };
}

export type SearchQuery = {
  q?: string; category?: string; storeId?: number; currency?: string;
  minPrice?: string; maxPrice?: string;
  sort: "relevance" | "price_asc" | "price_desc" | "title_asc";
  page: number; pageSize: number;
};

export function searchBody(query: SearchQuery) {
  const filter: object[] = [];
  if (query.category) filter.push({ term: { category: query.category } });
  if (query.storeId !== undefined) filter.push({ term: { storeId: query.storeId } });
  if (query.currency) filter.push({ term: { currency: query.currency } });
  if (query.minPrice !== undefined || query.maxPrice !== undefined) {
    filter.push({ range: { priceCents: {
      ...(query.minPrice !== undefined ? { gte: priceCents(query.minPrice) } : {}),
      ...(query.maxPrice !== undefined ? { lte: priceCents(query.maxPrice) } : {}),
    } } });
  }
  const sort: object[] = query.sort === "price_asc" ? [{ priceCents: "asc" }] :
    query.sort === "price_desc" ? [{ priceCents: "desc" }] :
    query.sort === "title_asc" ? [{ "title.keyword": "asc" }] : [{ _score: "desc" }];
  sort.push({ productId: "asc" });
  return { from: (query.page - 1) * query.pageSize, size: query.pageSize + 1,
    _source: false, track_total_hits: false, sort,
    query: { bool: { filter, must: query.q ? [{ multi_match: {
      query: query.q, fields: ["title^3", "category.text", "storeName"], fuzziness: "AUTO", operator: "and",
    } }] : [{ match_all: {} }] } } };
}

export function matchesCurrentFilters(product: PublicProduct, query: SearchQuery) {
  return (!query.category || product.category === query.category) &&
    (query.storeId === undefined || product.storeId === query.storeId) &&
    (!query.currency || product.store.currency === query.currency) &&
    (query.minPrice === undefined || priceCents(product.price) >= priceCents(query.minPrice)) &&
    (query.maxPrice === undefined || priceCents(product.price) <= priceCents(query.maxPrice));
}
