import { randomUUID } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { hashPassword } from "../auth/password";
import { prisma } from "../db/prisma";
import { Prisma } from "../generated/prisma/client";
import { logEvent } from "../observability/logger";

export const storeRegistrationRouter = Router();

const registrationSchema = z.object({
  ownerName: z.string().trim().min(1).max(120),
  email: z.string().trim().toLowerCase().max(190).pipe(z.email()),
  password: z.string().min(8).max(128),
  storeName: z.string().trim().min(1).max(120),
  countryCode: z.enum(["PS", "JO"]),
  storeDescription: z.string().trim().max(2000).optional(),
});

class DuplicateEmailError extends Error {}

storeRegistrationRouter.post("/register", async (req, res) => {
  const result = registrationSchema.safeParse(req.body);

  if (!result.success) {
    res.status(400).json({
      message: "Check the registration fields.",
      fields: z.flattenError(result.error).fieldErrors,
    });
    return;
  }

  const input = result.data;

  try {
    const passwordHash = await hashPassword(input.password);
    const createdAt = new Date();

    const store = await prisma.$transaction(async (tx) => {
      const tenant = await tx.tenants.create({
        data: {
          name: input.storeName,
          plan: "basic",
          country_code: input.countryCode,
          created_at: createdAt,
        },
        select: { id: true },
      });

      try {
        await tx.users.create({
          data: {
            name: input.ownerName,
            email: input.email,
            password_hash: passwordHash,
            role: "MERCHANT",
            tenant_id: tenant.id,
          },
          select: { id: true },
        });
      } catch (error) {
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === "P2002"
        ) {
          throw new DuplicateEmailError();
        }

        throw error;
      }

      return tx.stores.create({
        data: {
          tenant_id: tenant.id,
          name: input.storeName,
          slug: `store-${randomUUID()}`,
          description: input.storeDescription || null,
          status: "PENDING",
          created_at: createdAt,
        },
        select: { id: true, status: true },
      });
    });

    logEvent("info", "store.registered", { store: { id: store.id, status: store.status } });
    res.status(201).json({ storeId: store.id, status: store.status });
  } catch (error) {
    if (error instanceof DuplicateEmailError) {
      res.status(409).json({ message: "Email is already in use." });
      return;
    }

    console.error(
      "Merchant registration failed:",
      error instanceof Prisma.PrismaClientKnownRequestError
        ? error.code
        : "unexpected error",
    );

    res.status(500).json({ message: "Could not register the store." });
  }
});