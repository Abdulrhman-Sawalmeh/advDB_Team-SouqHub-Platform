import { Router, type RequestHandler } from "express";
import { getSessionUserId, sessionCookieName } from "../auth/session";
import { prisma } from "../db/prisma";

export const adminStoresRouter = Router();

type StoreTransition =
  | { from: "PENDING"; to: "APPROVED" | "REJECTED" }
  | { from: "APPROVED"; to: "SUSPENDED" };

function changeStoreStatus({ from, to }: StoreTransition): RequestHandler {
  return async (req, res) => {
    try {
      const userId = await getSessionUserId(req.cookies?.[sessionCookieName]);

      if (userId === null) {
        res.status(401).json({ message: "Sign in first." });
        return;
      }

      const user = await prisma.users.findUnique({
        where: { id: userId },
        select: { role: true },
      });

      if (!user) {
        res.status(401).json({ message: "Sign in first." });
        return;
      }

      if (user.role !== "ADMIN") {
        res.status(403).json({
          message: "Only an admin can change store status.",
        });
        return;
      }

      const rawStoreId = req.params.storeId;

      if (
        typeof rawStoreId !== "string" ||
        !/^[1-9]\d{0,9}$/.test(rawStoreId) ||
        Number(rawStoreId) > 4_294_967_295
      ) {
        res.status(400).json({ message: "Invalid store ID." });
        return;
      }

      const storeId = Number(rawStoreId);
      const result = await prisma.stores.updateMany({
        where: { id: storeId, status: from },
        data: { status: to },
      });

      if (result.count === 1) {
        res.json({ storeId, status: to });
        return;
      }

      const store = await prisma.stores.findUnique({
        where: { id: storeId },
        select: { id: true },
      });

      if (!store) {
        res.status(404).json({ message: "Store not found." });
        return;
      }

      res.status(409).json({
        message: `The store must be ${from} before changing to ${to}.`,
      });
    } catch {
      console.error("Could not change store status.");
      res.status(500).json({ message: "Could not change store status." });
    }
  };
}

adminStoresRouter.patch(
  "/:storeId/approve",
  changeStoreStatus({ from: "PENDING", to: "APPROVED" }),
);

adminStoresRouter.patch(
  "/:storeId/reject",
  changeStoreStatus({ from: "PENDING", to: "REJECTED" }),
);

adminStoresRouter.patch(
  "/:storeId/suspend",
  changeStoreStatus({ from: "APPROVED", to: "SUSPENDED" }),
);