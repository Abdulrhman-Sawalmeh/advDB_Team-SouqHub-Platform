import { Router, type ErrorRequestHandler } from "express";
import { z } from "zod";
import { catalogRepository, type CatalogRepository } from "../catalog/repository";

const positiveInteger = (max: number) =>
  z.string().regex(/^[1-9]\d{0,9}$/).transform(Number).pipe(z.number().int().min(1).max(max));

const storeIdSchema = positiveInteger(4_294_967_295);
const productIdSchema = z.string().regex(/^[1-9]\d{0,19}$/)
  .refine((id) => id.length < 20 || id <= "18446744073709551615");

const pageSchema = z.strictObject({
  page: positiveInteger(10_000).default(1),
  pageSize: positiveInteger(100).default(24),
});
const productQuerySchema = pageSchema.extend({
  storeId: storeIdSchema.optional(),
  category: z.string().trim().min(1).max(60).optional(),
});

export function createPublicCatalogRouter(repository: CatalogRepository = catalogRepository) {
  const router = Router();
  router.use((_req, res, next) => {
    // Visibility and stock changes must not be served from a stale HTTP cache.
    res.set("Cache-Control", "no-store");
    next();
  });

  router.get("/stores", async (req, res) => {
    const query = pageSchema.safeParse(req.query);
    if (!query.success) {
      res.status(400).json({ message: "Invalid catalogue pagination." });
      return;
    }
    res.json(await repository.listStores(query.data));
  });

  router.get("/stores/:storeId", async (req, res) => {
    const id = storeIdSchema.safeParse(req.params.storeId);
    if (!id.success) {
      res.status(400).json({ message: "Invalid store ID." });
      return;
    }
    const store = await repository.getStore(id.data);
    if (!store) {
      res.status(404).json({ message: "Store not found." });
      return;
    }
    res.json({ store });
  });

  router.get("/products", async (req, res) => {
    const query = productQuerySchema.safeParse(req.query);
    if (!query.success) {
      res.status(400).json({ message: "Invalid catalogue filters or pagination." });
      return;
    }
    res.json(await repository.listProducts(query.data));
  });

  router.get("/products/:productId", async (req, res) => {
    const id = productIdSchema.safeParse(req.params.productId);
    if (!id.success) {
      res.status(400).json({ message: "Invalid product ID." });
      return;
    }
    const product = await repository.getProduct(id.data);
    if (!product) {
      res.status(404).json({ message: "Product not found." });
      return;
    }
    res.json({ product });
  });

  router.get("/categories", async (req, res) => {
    const query = pageSchema.safeParse(req.query);
    if (!query.success) {
      res.status(400).json({ message: "Invalid catalogue pagination." });
      return;
    }
    res.json(await repository.listCategories(query.data));
  });

  const handleError: ErrorRequestHandler = (_error, _req, res, next) => {
    if (res.headersSent) {
      next(_error);
      return;
    }
    console.error("Could not load public catalogue.");
    res.status(500).json({ message: "Could not load the catalogue." });
  };
  router.use(handleError);
  return router;
}

export const publicCatalogRouter = createPublicCatalogRouter();
