import { Router, type ErrorRequestHandler, type Request, type Response } from "express";
import { z } from "zod";
import { AuthError, requireUser, sendAuthError } from "../auth/middleware";
import { CartError } from "../cart/model";
import { prisma } from "../db/prisma";
import { logEvent } from "../observability/logger";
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

function account(req: Request, res: Response, role: "CUSTOMER" | "MERCHANT") {
  return requireUser(req, res, [role], "This account does not have order access.");
}

async function merchant(req: Request, res: Response) {
  const tenantId = (await account(req, res, "MERCHANT")).tenantId;
  const id = read(storeId, req.params.storeId);
  const store = tenantId === null ? null : await prisma.stores.findFirst({
    where: { id, tenant_id: tenantId }, select: { id: true, tenant_id: true },
  });
  if (!store) throw new CartError(404, "STORE_NOT_FOUND", "Store not found.");
  return { storeId: store.id, tenantId: store.tenant_id };
}

const handleError: ErrorRequestHandler = (error, _req, res, next) => {
  if (res.headersSent) return next(error);
  if (error instanceof AuthError) return sendAuthError(res, error);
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
  const user = await account(req, res, "CUSTOMER");
  const result = await checkout(user.id, read(checkoutInput, req.body));
  if (result.created) logEvent("info", "order.placed", { order: { id: result.orderId } });
  res.status(result.created ? 201 : 200).json({ orderId: result.orderId });
});
customerOrdersRouter.get("/", async (req, res) => {
  const user = await account(req, res, "CUSTOMER");
  res.json(await listOrders({ userId: user.id }, read(listQuery, req.query).page));
});
customerOrdersRouter.get("/:orderId", async (req, res) => {
  const user = await account(req, res, "CUSTOMER");
  res.json({ order: await getOrder({ userId: user.id }, read(orderId, req.params.orderId)) });
});
customerOrdersRouter.post("/:orderId/cancel", async (req, res) => {
  const user = await account(req, res, "CUSTOMER");
  const id = read(orderId, req.params.orderId);
  await transitionOrder({ userId: user.id }, id, "cancelled");
  logEvent("info", "order.status_changed", { order: { id: id.toString(), status: "cancelled" } });
  res.status(204).end();
});

merchantOrdersRouter.get("/:storeId/orders", async (req, res) => {
  res.json(await listOrders(await merchant(req, res), read(listQuery, req.query).page));
});
merchantOrdersRouter.get("/:storeId/orders/:orderId", async (req, res) => {
  res.json({ order: await getOrder(await merchant(req, res), read(orderId, req.params.orderId)) });
});
merchantOrdersRouter.patch("/:storeId/orders/:orderId", async (req, res) => {
  const owner = await merchant(req, res);
  const id = read(orderId, req.params.orderId);
  const { status } = read(merchantStatus, req.body);
  await transitionOrder(owner, id, status);
  logEvent("info", "order.status_changed", { order: { id: id.toString(), storeId: owner.storeId, status } });
  res.status(204).end();
});
merchantOrdersRouter.get("/:storeId/sales", async (req, res) => {
  const owner = await merchant(req, res);
  const { start, end } = read(reportQuery, req.query);
  res.json({ days: await salesReport(owner, start, end) });
});
customerOrdersRouter.use(handleError);
merchantOrdersRouter.use(handleError);
