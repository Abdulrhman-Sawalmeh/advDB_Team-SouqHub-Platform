import { Router, type ErrorRequestHandler } from "express";
import { z } from "zod";
import { logAdminAction, recordAudit, type AuditEntry } from "../admin/audit";
import { AdminError, changeStoreStatus, changeUserStatus, listStores, listUsers, overview } from "../admin/repository";
import { isStoreAction } from "../admin/rules";
import { currentUser, requireRole } from "../auth/middleware";
import {
  categoryName, CategoryError, createCategory, deleteCategory, listCategories, updateCategory,
} from "../categories/repository";

class InputError extends Error {}

const uint = (max: number) => z.string().regex(/^[1-9]\d{0,9}$/).transform(Number).pipe(z.number().int().max(max));
const id = uint(4_294_967_295);
const pageNumber = uint(10_000).default(1);
const search = z.string().trim().min(1).max(120).optional();

const storeQuery = z.strictObject({
  status: z.enum(["PENDING", "APPROVED", "REJECTED", "SUSPENDED"]).optional(),
  q: search,
  page: pageNumber,
});
const userQuery = z.strictObject({
  role: z.enum(["CUSTOMER", "MERCHANT", "ADMIN"]).optional(),
  status: z.enum(["ACTIVE", "SUSPENDED"]).optional(),
  q: search,
  page: pageNumber,
});
const userStatusInput = z.strictObject({ status: z.enum(["ACTIVE", "SUSPENDED"]) });
const createCategoryInput = z.strictObject({ name: categoryName });
const updateCategoryInput = z.strictObject({ name: categoryName.optional(), isActive: z.boolean().optional() })
  .refine((change) => change.name !== undefined || change.isActive !== undefined);

function read<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new InputError();
  return result.data;
}

export const adminRouter = Router();

adminRouter.use((_req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});
// Every admin route requires an active ADMIN session.
adminRouter.use(requireRole(["ADMIN"], "Admin access required."));

// UC-19
adminRouter.get("/overview", async (_req, res) => {
  res.json(await overview());
});

// UC-16
adminRouter.get("/stores", async (req, res) => {
  res.json(await listStores(read(storeQuery, req.query)));
});

adminRouter.patch("/stores/:storeId/:action", async (req, res) => {
  const action = req.params.action;
  if (!isStoreAction(action)) {
    res.status(404).json({ code: "NOT_FOUND", message: "Unknown store action." });
    return;
  }
  res.json(await changeStoreStatus(currentUser(res).id, read(id, req.params.storeId), action));
});

// UC-18
adminRouter.get("/users", async (req, res) => {
  res.json(await listUsers(read(userQuery, req.query)));
});

adminRouter.patch("/users/:userId/status", async (req, res) => {
  const { status } = read(userStatusInput, req.body);
  res.json(await changeUserStatus(currentUser(res).id, read(id, req.params.userId), status));
});

// UC-17
adminRouter.get("/categories", async (_req, res) => {
  res.json({ categories: await listCategories() });
});

adminRouter.post("/categories", async (req, res) => {
  const adminId = currentUser(res).id;
  const { name } = read(createCategoryInput, req.body);
  let entry: AuditEntry | undefined;
  const category = await createCategory(name, async (tx, categoryId) => {
    entry = { adminId, action: "category.create", targetType: "CATEGORY", targetId: categoryId, details: { name } };
    await recordAudit(tx, entry);
  });
  if (entry) logAdminAction(entry);
  res.status(201).json({ category });
});

adminRouter.patch("/categories/:categoryId", async (req, res) => {
  const adminId = currentUser(res).id;
  const categoryId = read(id, req.params.categoryId);
  const change = read(updateCategoryInput, req.body);
  let entry: AuditEntry | undefined;
  const category = await updateCategory(categoryId, change, async (tx, before, renamedProducts) => {
    entry = {
      adminId, action: "category.update", targetType: "CATEGORY", targetId: categoryId,
      details: { before, after: change, renamedProducts },
    };
    await recordAudit(tx, entry);
  });
  if (entry) logAdminAction(entry);
  res.json({ category });
});

adminRouter.delete("/categories/:categoryId", async (req, res) => {
  const adminId = currentUser(res).id;
  const categoryId = read(id, req.params.categoryId);
  let entry: AuditEntry | undefined;
  await deleteCategory(categoryId, async (tx, name) => {
    entry = { adminId, action: "category.delete", targetType: "CATEGORY", targetId: categoryId, details: { name } };
    await recordAudit(tx, entry);
  });
  if (entry) logAdminAction(entry);
  res.status(204).end();
});

const handleError: ErrorRequestHandler = (error, _req, res, next) => {
  if (res.headersSent) return next(error);
  if (error instanceof InputError) {
    res.status(400).json({ code: "INVALID_INPUT", message: "Check the request fields." });
    return;
  }
  if (error instanceof AdminError || error instanceof CategoryError) {
    res.status(error.status).json({ code: error.code, message: error.message });
    return;
  }
  console.error("Admin request failed.", error instanceof Error ? error.name : "Unknown error");
  res.status(500).json({ code: "ADMIN_UNAVAILABLE", message: "Could not complete the admin request." });
};
adminRouter.use(handleError);
