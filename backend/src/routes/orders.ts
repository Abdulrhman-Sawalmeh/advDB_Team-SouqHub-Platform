import { Router, type ErrorRequestHandler, type Request } from "express";
import { z } from "zod";
import { getSessionUserId, sessionCookieName } from "../auth/session";
import { CartError } from "../cart/model";
import { prisma } from "../db/prisma";
import { checkout, getOrder, listOrders, salesReport, transitionOrder } from "../orders/repository";

const uint = z.number().int().min(1).max(4_294_967_295);
const orderId = z.string().regex(/^[1-9]\d{0,19}$/)
  .refine((id) => id.length < 20 || id <= "18446744073709551615").transform(BigInt);
const storeId = z.string().regex(/^[1-9]\d{0,9}$/).transform(Number).pipe(uint);
const listQuery = z.strictObject({
  page: z.string().regex(/^[1-9]\d{0,3}$/).transform(Number).default(1),
});
const checkoutInput = z.strictObject({
  addressId: uint,
  revision: z.uuid(),
  total: z.string().regex(/^(0|[1-9]\d{0,9})\.\d{2}$/),
  currency: z.string().regex(/^[A-Z]{3}$/),
});
const merchantStatus = z.strictObject({ status: z.enum(["fulfilled", "shipped", "delivered", "cancelled"]) });
const reportQuery = z.strictObject({ start: z.iso.date(), end: z.iso.date() }).refine(({ start, end }) =>
  start >= "1000-01-01" && end <= "9999-12-30" &&
  Date.parse(end) >= Date.parse(start) && Date.parse(end) - Date.parse(start) <= 365 * 86_400_000);

function read<T>(schema: z.ZodType<T>, value: unknown): T {
  const input = schema.safeParse(value);
  if (!input.success) throw new CartError(400, "INVALID_INPUT", "Check the order request fields.");
  return input.data;
}

async function account(req: Request, role: "CUSTOMER" | "MERCHANT") {
  const id = await getSessionUserId(req.cookies?.[sessionCookieName]);
  const user = id === null ? null : await prisma.users.findUnique({
    where: { id }, select: { id: true, role: true, tenant_id: true },
  });
  if (!user) throw new CartError(401, "SIGN_IN_REQUIRED", "Sign in first.");
  if (user.role !== role) throw new CartError(403, "ROLE_REQUIRED", "This account does not have order access.");
  return user;
}

async function merchant(req: Request) {
  const tenantId = (await account(req, "MERCHANT")).tenant_id;
  const id = read(storeId, req.params.storeId);
  const store = tenantId === null ? null : await prisma.stores.findFirst({
    where: { id, tenant_id: tenantId }, select: { id: true, tenant_id: true },
  });
  if (!store) throw new CartError(404, "STORE_NOT_FOUND", "Store not found.");
  return { storeId: store.id, tenantId: store.tenant_id };
}

const handleError: ErrorRequestHandler = (error, _req, res, next) => {
  if (res.headersSent) return next(error);
  if (error instanceof CartError) {
    res.status(error.status).json({ code: error.code, message: error.message });
    return;
  }
  console.error("Order request failed.", error instanceof Error ? error.name : "Unknown error");
  res.status(500).json({ code: "ORDER_UNAVAILABLE", message: "Could not complete the order request." });
};

export const customerOrdersRouter = Router();
export const merchantOrdersRouter = Router();
for (const router of [customerOrdersRouter, merchantOrdersRouter]) {
  router.use((_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });
}

customerOrdersRouter.post("/checkout", async (req, res) => {
  const user = await account(req, "CUSTOMER");
  const result = await checkout(user.id, read(checkoutInput, req.body));
  res.status(result.created ? 201 : 200).json({ orderId: result.orderId });
});
customerOrdersRouter.get("/", async (req, res) => {
  const user = await account(req, "CUSTOMER");
  res.json(await listOrders({ userId: user.id }, read(listQuery, req.query).page));
});
customerOrdersRouter.get("/:orderId", async (req, res) => {
  const user = await account(req, "CUSTOMER");
  res.json({ order: await getOrder({ userId: user.id }, read(orderId, req.params.orderId)) });
});
customerOrdersRouter.post("/:orderId/cancel", async (req, res) => {
  const user = await account(req, "CUSTOMER");
  await transitionOrder({ userId: user.id }, read(orderId, req.params.orderId), "cancelled");
  res.status(204).end();
});

merchantOrdersRouter.get("/:storeId/orders", async (req, res) => {
  res.json(await listOrders(await merchant(req), read(listQuery, req.query).page));
});
merchantOrdersRouter.get("/:storeId/orders/:orderId", async (req, res) => {
  res.json({ order: await getOrder(await merchant(req), read(orderId, req.params.orderId)) });
});
merchantOrdersRouter.patch("/:storeId/orders/:orderId", async (req, res) => {
  await transitionOrder(await merchant(req), read(orderId, req.params.orderId), read(merchantStatus, req.body).status);
  res.status(204).end();
});
merchantOrdersRouter.get("/:storeId/sales", async (req, res) => {
  const owner = await merchant(req);
  const { start, end } = read(reportQuery, req.query);
  res.json({ days: await salesReport(owner, start, end) });
});
customerOrdersRouter.use(handleError);
merchantOrdersRouter.use(handleError);
