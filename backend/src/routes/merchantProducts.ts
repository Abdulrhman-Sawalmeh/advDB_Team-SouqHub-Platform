import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { AuthError, requireUser, sendAuthError } from "../auth/middleware";
import { mediaUrl } from "../catalog/media";
import { lockActiveCategory } from "../categories/repository";
import { prisma } from "../db/prisma";
import { Prisma } from "../generated/prisma/client";

export const merchantProductsRouter = Router();

const createProductSchema = z.strictObject({
  sku: z.string().trim().min(1).max(40),
  title: z.string().trim().min(1).max(200),
  category: z.string().trim().min(1).max(60),
  description: z.string().trim().max(4000).nullable().optional(),
  imageUrl: mediaUrl,
  price: z.string().trim().regex(/^(?:0|[1-9]\d{0,7})(?:\.\d{1,2})?$/),
  stockQty: z.number().int().min(0).max(2_147_483_647),
});

const updateProductSchema = createProductSchema
  .extend({ isActive: z.boolean() })
  .partial()
  .refine((data) => Object.keys(data).length > 0, {
    message: "Provide at least one product field.",
  });

const productFields = {
  id: true,
  sku: true,
  title: true,
  description: true,
  image_url: true,
  category: true,
  price: true,
  stock_qty: true,
  is_active: true,
} as const;

type Product = Prisma.productsGetPayload<{ select: typeof productFields }>;

class ProductRequestError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

function toProductResponse(product: Product) {
  return {
    id: product.id.toString(),
    sku: product.sku,
    title: product.title,
    description: product.description,
    imageUrl: product.image_url,
    category: product.category,
    price: product.price.toFixed(2),
    stockQty: product.stock_qty,
    isActive: Boolean(product.is_active),
  };
}

async function getMerchantStore(req: Request, res: Response) {
  const user = await requireUser(req, res, ["MERCHANT"], "Merchant access required.");

  if (user.tenantId === null) {
    throw new ProductRequestError(403, "Merchant access required.");
  }

  const rawStoreId = req.params.storeId;
  const storeId = Number(rawStoreId);

  if (
    typeof rawStoreId !== "string" ||
    !/^[1-9]\d{0,9}$/.test(rawStoreId) ||
    storeId > 4_294_967_295
  ) {
    throw new ProductRequestError(400, "Invalid store ID.");
  }

  return { storeId, tenantId: user.tenantId };
}

function withApprovedStore<T>(
  storeId: number,
  tenantId: number,
  operation: (tx: Prisma.TransactionClient) => Promise<T>,
) {
  return prisma.$transaction(async (tx) => {
    const [store] = await tx.$queryRaw<{ status: string }[]>`
      SELECT status
      FROM stores
      WHERE id = ${storeId} AND tenant_id = ${tenantId}
      FOR UPDATE
    `;

    if (!store) {
      throw new ProductRequestError(404, "Store not found.");
    }

    if (store.status !== "APPROVED") {
      throw new ProductRequestError(409, "Store must be approved first.");
    }

    return operation(tx);
  });
}

// Holds a shared lock on the category row until the product write commits, so an
// admin cannot deactivate or rename it in between. Returns the canonical name.
async function activeCategory(tx: Prisma.TransactionClient, name: string) {
  const category = await lockActiveCategory(tx, name);
  if (!category) {
    throw new ProductRequestError(400, "Choose one of the active categories.");
  }
  return category;
}

function sendProductError(res: Response, error: unknown) {
  if (error instanceof AuthError) {
    sendAuthError(res, error);
    return;
  }

  if (error instanceof ProductRequestError) {
    res.status(error.status).json({ message: error.message });
    return;
  }

  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2002") {
      res.status(409).json({ message: "This SKU is already used in the store." });
      return;
    }

    if (error.code === "P2025") {
      res.status(404).json({ message: "Product not found." });
      return;
    }
  }

  console.error("Merchant product write failed.");
  res.status(500).json({ message: "Could not save the product." });
}

merchantProductsRouter.post("/:storeId/products", async (req, res) => {
  res.set("Cache-Control", "no-store");

  try {
    const { storeId, tenantId } = await getMerchantStore(req, res);
    const input = createProductSchema.safeParse(req.body);

    if (!input.success) {
      res.status(400).json({
        message: "Check the product fields.",
        fields: z.flattenError(input.error).fieldErrors,
      });
      return;
    }

    const { sku, title, category, price, stockQty, description, imageUrl } = input.data;

    const product = await withApprovedStore(storeId, tenantId, async (tx) =>
      tx.products.create({
        data: {
          tenant_id: tenantId,
          store_id: storeId,
          sku,
          title,
          description: description || null, image_url: imageUrl ?? null,
          category: await activeCategory(tx, category),
          price,
          stock_qty: stockQty,
          is_active: true,
          created_at: new Date(),
        },
        select: productFields,
      }),
    );

    res.status(201).json({ product: toProductResponse(product) });
  } catch (error) {
    sendProductError(res, error);
  }
});

merchantProductsRouter.patch("/:storeId/products/:productId", async (req, res) => {
  res.set("Cache-Control", "no-store");

  try {
    const { storeId, tenantId } = await getMerchantStore(req, res);
    const rawProductId = req.params.productId;

    if (!/^[1-9]\d{0,19}$/.test(rawProductId)) {
      throw new ProductRequestError(400, "Invalid product ID.");
    }

    const productId = BigInt(rawProductId);

    if (productId > BigInt("18446744073709551615")) {
      throw new ProductRequestError(400, "Invalid product ID.");
    }

    const input = updateProductSchema.safeParse(req.body);

    if (!input.success) {
      res.status(400).json({
        message: "Check the product fields.",
        errors: z.flattenError(input.error),
      });
      return;
    }

    const { sku, title, category, price, stockQty, isActive, description, imageUrl } = input.data;

    const product = await withApprovedStore(storeId, tenantId, async (tx) =>
      tx.products.update({
        where: { id: productId, store_id: storeId, tenant_id: tenantId },
        data: {
          ...(sku !== undefined ? { sku } : {}),
          ...(title !== undefined ? { title } : {}),
          ...(description !== undefined ? { description: description || null } : {}),
          ...(imageUrl !== undefined ? { image_url: imageUrl } : {}),
          ...(category !== undefined ? { category: await activeCategory(tx, category) } : {}),
          ...(price !== undefined ? { price } : {}),
          ...(stockQty !== undefined ? { stock_qty: stockQty } : {}),
          ...(isActive !== undefined ? { is_active: isActive } : {}),
        },
        select: productFields,
      }),
    );

    res.json({ product: toProductResponse(product) });
  } catch (error) {
    sendProductError(res, error);
  }
});