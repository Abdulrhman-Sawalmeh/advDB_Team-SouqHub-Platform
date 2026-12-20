import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { apiShardPools, eventReport, type TenantStore } from "../analytics/eventShards";
import { AuthError, requireUser, sendAuthError } from "../auth/middleware";
import { prisma } from "../db/prisma";

const dateRange = z.strictObject({ start: z.iso.date(), end: z.iso.date() }).refine(({start,end}) =>
  start >= "1000-01-01" && end <= "9999-12-30" && end >= start &&
  Date.parse(end) - Date.parse(start) <= 365 * 86400000);
const storeId = z.string().regex(/^[1-9]\d{0,9}$/).transform(Number).pipe(z.number().int().max(4294967295));

async function report(req: Request, res: Response, platform: boolean) {
  res.set("Cache-Control", "no-store");
  try {
    const user = await requireUser(req, res, [platform ? "ADMIN" : "MERCHANT"]);
    let owner: TenantStore | undefined;
    if (!platform) {
      const id = storeId.safeParse(req.params.storeId);
      if (!id.success) { res.status(400).json({ message: "Invalid store ID." }); return; }
      const store = user.tenantId === null ? null : await prisma.stores.findFirst({
        where: { id: id.data, tenant_id: user.tenantId }, select: { id: true, tenant_id: true },
      });
      if (!store) { res.status(404).json({ message: "Store not found." }); return; }
      owner = { tenantId: store.tenant_id, storeId: store.id };
    }
    const period = dateRange.safeParse(req.query);
    if (!period.success) { res.status(400).json({ message: "Invalid date range." }); return; }
    const shards = apiShardPools();
    if (!shards) { res.status(503).json({ message: "Event analytics is not configured." }); return; }
    res.json(await eventReport(shards, period.data, owner));
  } catch (error) {
    if (error instanceof AuthError) { sendAuthError(res, error); return; }
    res.status(503).json({ message: "Event analytics is unavailable." });
  }
}

export const eventAnalyticsRouter = Router();
eventAnalyticsRouter.get("/admin/event-analytics", (req, res) => report(req, res, true));
eventAnalyticsRouter.get("/merchant/stores/:storeId/event-analytics", (req, res) => report(req, res, false));
