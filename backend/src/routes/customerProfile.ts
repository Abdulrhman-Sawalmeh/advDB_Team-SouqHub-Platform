import { Router } from "express";
import { z } from "zod";
import { AuthError, getSessionUser, sendAuthError } from "../auth/middleware";
import { prisma } from "../db/prisma";
import { Prisma } from "../generated/prisma/client";

export const customerProfileRouter = Router();

const updateProfileSchema = z.strictObject({
  name: z.string().trim().min(1).max(120),
});

customerProfileRouter.patch("/", async (req, res) => {
  res.set("Cache-Control", "no-store");

  try {
    const userId = (await getSessionUser(req, res))?.id ?? null;

    if (userId === null) {
      res.status(401).json({ message: "Sign in first." });
      return;
    }

    const input = updateProfileSchema.safeParse(req.body);

    if (!input.success) {
      res.status(400).json({
        message: "Enter a name between 1 and 120 characters.",
      });
      return;
    }

    const user = await prisma.users.update({
      where: { id: userId, role: "CUSTOMER" },
      data: { name: input.data.name },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        tenant_id: true,
      },
    });

    res.json({ user });
  } catch (error) {
    if (error instanceof AuthError) {
      sendAuthError(res, error);
      return;
    }

    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2025"
    ) {
      res.status(403).json({ message: "Customer access required." });
      return;
    }

    console.error("Could not update the customer profile.");
    res.status(500).json({ message: "Could not update your profile." });
  }
});