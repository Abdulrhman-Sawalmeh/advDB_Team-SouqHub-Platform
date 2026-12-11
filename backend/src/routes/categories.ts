import { Router } from "express";
import { listActiveCategories } from "../categories/repository";

// Active category names merchants may assign to products. The storefront's
// /api/catalog/categories still lists only categories with visible products.
export const categoriesRouter = Router();

categoriesRouter.get("/", async (_req, res) => {
  res.set("Cache-Control", "no-store");
  try {
    res.json({ categories: await listActiveCategories() });
  } catch {
    console.error("Could not list categories.");
    res.status(500).json({ message: "Could not load categories." });
  }
});
