import { randomUUID } from "node:crypto";
import { Router, type ErrorRequestHandler, type Request, type Response } from "express";
import { z } from "zod";
import { AuthError, getSessionUser, sendAuthError } from "../auth/middleware";
import { redis, sessionCookieOptions } from "../auth/session";
import { CartError, cents, changeCart, decimal, maxQuantity, type Cart, type CartChange } from "../cart/model";
import { catalogRepository, getPublicProductsByIds } from "../catalog/repository";
import { mergeBrowserCart, mergeInput } from "../cart/merge";
import { cartTtlSeconds as ttl, customerCartKey, deserializeCart, guestCartKey, guestCookie, withCustomerCart } from "../cart/store";

const uuid = z.uuid();
const productId = z.string().regex(/^[1-9]\d{0,19}$/)
  .refine((value) => value.length < 20 || value <= "18446744073709551615");
const quantity = z.number().int().min(1).max(maxQuantity);
const addRequest = z.strictObject({
  storeId: z.number().int().min(1).max(4_294_967_295),
  productId,
  quantity,
  replaceRevision: uuid.optional(),
});
const setRequest = z.strictObject({ quantity });

const compareAndSwap = [
  "local old = redis.call('GET', KEYS[1])",
  "if (old or '') ~= ARGV[1] then return 0 end",
  "if ARGV[2] == '' then",
  "  redis.call('DEL', KEYS[1])",
  "else",
  "  redis.call('SET', KEYS[1], ARGV[2], 'EX', ARGV[3])",
  "end",
  "return 1",
].join("\n");

async function cartKey(req: Request, res: Response, allowCreate = false) {
  const user = await getSessionUser(req, res);
  if (user) {
    if (user.role !== "CUSTOMER") {
      throw new CartError(403, "CUSTOMER_REQUIRED", "Sign in with a customer account to use the cart.");
    }
    return customerCartKey(user.id);
  }

  const guestId = uuid.safeParse(req.cookies?.[guestCookie]);
  if (guestId.success) return guestCartKey(guestId.data);
  if (!allowCreate) return null;

  const newId = randomUUID();
  res.cookie(guestCookie, newId, { ...sessionCookieOptions, maxAge: ttl * 1000 });
  return guestCartKey(newId);
}

async function forCart<T>(key: string, operation: () => Promise<T>) {
  const prefix = "souqhub:cart:user:";
  return key.startsWith(prefix) ? withCustomerCart(Number(key.slice(prefix.length)), operation) : operation();
}

async function mutate(key: string, change: CartChange) {
  return forCart(key, async () => {
    for (let attempt = 0; attempt < 8; attempt++) {
      const raw = await redis.get(key);
      const next = changeCart(deserializeCart(raw), change);
      const applied = await redis.eval(compareAndSwap, {
        keys: [key],
        arguments: [raw ?? "", next ? JSON.stringify(next) : "", String(ttl)],
      });
      if (applied === 1) return next;
    }
    throw new CartError(409, "CART_CHANGED", "The cart changed. Please retry.");
  });
}

async function readCart(cart: Cart | null) {
  if (!cart) return { cart: null };

  const products = await getPublicProductsByIds(cart.items.map((item) => item.productId));
  const visible = new Map(products.filter((product) => product.storeId === cart.storeId)
    .map((product) => [product.id, product]));
  let subtotal = 0n;
  const items = cart.items.map((item) => {
    const product = visible.get(item.productId);
    if (!product) return { ...item, product: null, available: false };

    const available = product.stockQty >= item.quantity;
    if (available) subtotal += cents(product.price) * BigInt(item.quantity);
    return { ...item, product, available };
  });
  return {
    cart: {
      revision: cart.revision,
      storeId: cart.storeId,
      store: visible.values().next().value?.store ?? null,
      items,
      subtotal: items.every((item) => item.available) ? decimal(subtotal) : null,
    },
  };
}

export const cartRouter = Router();
cartRouter.use((_req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

cartRouter.get("/", async (req, res) => {
  const key = await cartKey(req, res);
  const cart = key ? await forCart(key, async () => deserializeCart(await redis.get(key))) : null;
  const guestId = uuid.safeParse(req.cookies?.[guestCookie]);
  const signedIn = key?.startsWith("souqhub:cart:user:") ?? false;
  const guest = signedIn && guestId.success ? deserializeCart(await redis.get(guestCartKey(guestId.data))) : null;
  res.json({
    ...await readCart(cart),
    signedIn,
    guest: guest ? {
      differentStore: Boolean(cart && cart.storeId !== guest.storeId),
      accountRevision: cart?.revision,
      guestRevision: guest.revision,
    } : null,
  });
});

cartRouter.post("/merge", async (req, res) => {
  const user = await getSessionUser(req, res);
  if (!user) throw new CartError(401, "SIGN_IN_REQUIRED", "Sign in first.");
  const userId = user.id;
  await cartKey(req, res);
  const input = mergeInput.optional().safeParse(req.body);
  if (!input.success) throw new CartError(400, "INVALID_ITEM", "Invalid cart confirmation.");
  await mergeBrowserCart(userId, req.cookies?.[guestCookie], input.data);
  res.status(204).end();
});

cartRouter.post("/items", async (req, res) => {
  const input = addRequest.safeParse(req.body);
  if (!input.success) throw new CartError(400, "INVALID_ITEM", "Invalid cart item.");
  const key = await cartKey(req, res, true);
  const product = await catalogRepository.getProduct(input.data.productId);
  if (!product || product.storeId !== input.data.storeId) {
    throw new CartError(404, "PRODUCT_NOT_FOUND", "Product not found.");
  }
  await mutate(key!, { kind: "add", ...input.data, stock: product.stockQty });
  res.status(204).end();
});

cartRouter.patch("/items/:productId", async (req, res) => {
  const id = productId.safeParse(req.params.productId);
  const input = setRequest.safeParse(req.body);
  if (!id.success || !input.success) throw new CartError(400, "INVALID_ITEM", "Invalid cart item.");
  const key = await cartKey(req, res);
  if (!key) throw new CartError(404, "ITEM_NOT_FOUND", "Cart item not found.");
  const product = await catalogRepository.getProduct(id.data);
  await mutate(key, {
    kind: "set",
    productId: id.data,
    quantity: input.data.quantity,
    stock: product?.stockQty ?? 0,
    storeId: product?.storeId,
  });
  res.status(204).end();
});

cartRouter.delete("/items/:productId", async (req, res) => {
  const id = productId.safeParse(req.params.productId);
  if (!id.success) throw new CartError(400, "INVALID_ITEM", "Invalid cart item.");
  const key = await cartKey(req, res);
  if (!key) throw new CartError(404, "ITEM_NOT_FOUND", "Cart item not found.");
  await mutate(key, { kind: "remove", productId: id.data });
  res.status(204).end();
});

const handleError: ErrorRequestHandler = (error, _req, res, next) => {
  if (res.headersSent) return next(error);
  if (error instanceof AuthError) return sendAuthError(res, error);
  if (error instanceof CartError) {
    res.status(error.status).json({ code: error.code, message: error.message, revision: error.revision });
    return;
  }
  console.error("Cart operation failed.", error);
  res.status(500).json({ code: "CART_UNAVAILABLE", message: "Could not access the cart." });
};
cartRouter.use(handleError);
