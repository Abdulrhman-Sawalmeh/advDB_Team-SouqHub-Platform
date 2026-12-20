import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { AuthError, requireUser, sendAuthError } from "../auth/middleware";
import { mediaUrl } from "../catalog/media";
import { prisma } from "../db/prisma";
import { Prisma } from "../generated/prisma/client";

export const merchantStoresRouter = Router();

const storeFields = {
  id: true,
  name: true,
  description: true,
  logo_url: true, contact_email: true, contact_phone: true,
  status: true,
} as const;

const updateStoreSchema = z
  .strictObject({
    name: z.string().trim().min(1).max(120).optional(),
    description: z.string().trim().max(2000).nullable().optional(),
    logoUrl: mediaUrl,
    contactEmail: z.string().trim().max(190).pipe(z.email()).nullable().optional(),
    contactPhone: z.string().trim().min(3).max(30).regex(/^[+0-9() .-]+$/).nullable().optional(),
  })
  .refine(
    (data) => Object.keys(data).length > 0,
    { message: "Provide a name or description." },
  );

const productListSchema = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});

const productsPerPage = 50;

function parseStoreId(value: string): number | null {
  if (!/^[1-9]\d*$/.test(value)) {
    return null;
  }

  const id = Number(value);
  return id <= 4_294_967_295 ? id : null;
}

async function getMerchantTenantId(
  req: Request,
  res: Response,
): Promise<number | null> {
  try {
    const user = await requireUser(req, res, ["MERCHANT"], "Merchant access required.");

    if (user.tenantId === null) {
      res.status(403).json({ message: "Merchant access required." });
      return null;
    }

    return user.tenantId;
  } catch (error) {
    if (!(error instanceof AuthError)) throw error;
    sendAuthError(res, error);
    return null;
  }
}

merchantStoresRouter.use((_req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

merchantStoresRouter.get("/", async (req, res) => {
  try {
    const tenantId = await getMerchantTenantId(req, res);
    if (tenantId === null) return;

    const stores = await prisma.stores.findMany({
      where: { tenant_id: tenantId },
      orderBy: { id: "asc" },
      select: storeFields,
    });

    res.json({ stores });
  } catch {
    console.error("Could not list merchant stores.");
    res.status(500).json({ message: "Could not load your stores." });
  }
});

merchantStoresRouter.get("/:storeId/products", async (req, res) => {
  try {
    const tenantId = await getMerchantTenantId(req, res);
    if (tenantId === null) return;

    const storeId = parseStoreId(req.params.storeId);
    const query = productListSchema.safeParse(req.query);

    if (storeId === null || !query.success) {
      res.status(400).json({ message: "Invalid store ID or page number." });
      return;
    }

    const store = await prisma.stores.findFirst({
      where: { id: storeId, tenant_id: tenantId },
      select: { status: true },
    });

    if (!store) {
      res.status(404).json({ message: "Store not found." });
      return;
    }

    if (store.status !== "APPROVED") {
      res.status(409).json({ message: "Store must be approved first." });
      return;
    }

    const { page } = query.data;

    const rows = await prisma.products.findMany({
      where: { store_id: storeId, tenant_id: tenantId },
      orderBy: { id: "asc" },
      skip: (page - 1) * productsPerPage,
      take: productsPerPage + 1,
      select: {
        id: true,
        sku: true,
        title: true,
        description: true, image_url: true,
        category: true,
        price: true,
        stock_qty: true,
        is_active: true,
      },
    });

    const hasMore = rows.length > productsPerPage;
    const products = rows.slice(0, productsPerPage).map((product) => ({
      id: product.id.toString(),
      sku: product.sku,
      title: product.title,
      description: product.description, imageUrl: product.image_url,
      category: product.category,
      price: product.price.toFixed(2),
      stockQty: product.stock_qty,
      isActive: Boolean(product.is_active),
    }));

    res.json({ products, page, hasMore });
  } catch {
    console.error("Could not list merchant products.");
    res.status(500).json({ message: "Could not load your products." });
  }
});

merchantStoresRouter.patch("/:storeId", async (req, res) => {
  try {
    const tenantId = await getMerchantTenantId(req, res);
    if (tenantId === null) return;

    const storeId = parseStoreId(req.params.storeId);

    if (storeId === null) {
      res.status(400).json({ message: "Invalid store ID." });
      return;
    }

    const result = updateStoreSchema.safeParse(req.body);

    if (!result.success) {
      res.status(400).json({
        message: "Check the store settings.",
        errors: z.flattenError(result.error),
      });
      return;
    }

    const { name, description, logoUrl, contactEmail, contactPhone } = result.data;

    try {
      const store = await prisma.stores.update({
        where: { id: storeId, tenant_id: tenantId, status: "APPROVED" },
        data: {
          ...(name !== undefined ? { name } : {}),
          ...(description !== undefined ? { description: description || null } : {}),
          ...(logoUrl !== undefined ? { logo_url: logoUrl } : {}),
          ...(contactEmail !== undefined ? { contact_email: contactEmail } : {}),
          ...(contactPhone !== undefined ? { contact_phone: contactPhone } : {}),
        },
        select: storeFields,
      });

      res.json({ store });
    } catch (error) {
      if (
        !(error instanceof Prisma.PrismaClientKnownRequestError) ||
        error.code !== "P2025"
      ) {
        throw error;
      }

      const ownedStore = await prisma.stores.findFirst({
        where: { id: storeId, tenant_id: tenantId },
        select: { id: true },
      });

      if (!ownedStore) {
        res.status(404).json({ message: "Store not found." });
        return;
      }

      res.status(409).json({ message: "Only approved stores can be edited." });
    }
  } catch {
    console.error("Could not update merchant store.");
    res.status(500).json({ message: "Could not update your store." });
  }
});