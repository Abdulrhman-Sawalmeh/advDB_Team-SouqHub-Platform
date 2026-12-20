import { Router } from "express";
import { z } from "zod";
import { getPublicProductsByIds } from "../catalog/repository";
import { candidateIds } from "../search/cache";
import { elastic, productAlias } from "../search/client";
import { matchesCurrentFilters, priceCents, searchBody, type SearchQuery } from "../search/model";

const integer = (max: number) => z.string().regex(/^[1-9]\d{0,9}$/).transform(Number).pipe(z.number().int().min(1).max(max));
const price = z.string().regex(/^(?:0|[1-9]\d{0,7})(?:\.\d{1,2})?$/);
export const searchSchema = z.strictObject({
  q: z.string().trim().min(1).max(200).optional(),
  category: z.string().trim().min(1).max(60).optional(),
  storeId: integer(4_294_967_295).optional(),
  currency: z.string().regex(/^[A-Z]{3}$/).optional(),
  minPrice: price.optional(), maxPrice: price.optional(),
  sort: z.enum(["relevance", "price_asc", "price_desc", "title_asc"]).default("relevance"),
  page: integer(10_000).default(1), pageSize: integer(100).default(24),
}).refine(q => (q.page - 1) * q.pageSize + q.pageSize + 1 <= 10_000, { message: "Search window is limited to 10000 documents." })
  .refine(q => q.minPrice === undefined || q.maxPrice === undefined || priceCents(q.minPrice) <= priceCents(q.maxPrice), { message: "Invalid price range." });

export async function searchProducts(query: SearchQuery) {
  const body = searchBody(query);
  const fetchIds = async () => {
    const result = await elastic<{ hits: { hits: { _id: string }[] } }>("/" + productAlias + "/_search", "POST", body);
    return result.hits.hits.map(hit => hit._id);
  };
  const hits = query.page <= 3 ? await candidateIds(body, fetchIds) : await fetchIds();
  const ids = hits.slice(0, query.pageSize);
  // Never trust Elasticsearch for visibility, price or stock. Re-read MySQL.
  const current = await getPublicProductsByIds(ids);
  const byId = new Map(current.map(product => [product.id, product]));
  const items = ids.flatMap(id => {
    const product = byId.get(id);
    return product && matchesCurrentFilters(product, query) ? [product] : [];
  });
  return { items, page: query.page, pageSize: query.pageSize, hasMore: hits.length > query.pageSize };
}

export const publicSearchRouter = Router();
publicSearchRouter.get("/", async (req, res) => {
  res.set("Cache-Control", "no-store");
  const query = searchSchema.safeParse(req.query);
  if (!query.success) {
    res.status(400).json({ message: "Invalid search filters or pagination." });
    return;
  }
  try {
    res.json(await searchProducts(query.data));
  } catch {
    console.error("Public search unavailable.");
    res.status(503).json({ message: "Search is temporarily unavailable." });
  }
});
