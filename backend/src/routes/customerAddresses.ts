import { Router, type ErrorRequestHandler } from "express";
import { z } from "zod";
import { getSessionUserId, sessionCookieName } from "../auth/session";
import { prisma } from "../db/prisma";
import { Prisma } from "../generated/prisma/client";

export const customerAddressesRouter = Router();

const addressSchema = z.strictObject({
  recipientName: z.string().trim().min(1).max(120),
  phone: z.string().trim().min(3).max(30),
  countryCode: z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/),
  city: z.string().trim().min(1).max(80),
  addressLine: z.string().trim().min(1).max(255),
});

const addressFields = {
  id: true,
  recipient_name: true,
  phone: true,
  country_code: true,
  city: true,
  address_line: true,
} as const;

type Address = Prisma.customer_addressesGetPayload<{
  select: typeof addressFields;
}>;

function toAddressResponse(address: Address) {
  return {
    id: address.id,
    recipientName: address.recipient_name,
    phone: address.phone,
    countryCode: address.country_code,
    city: address.city,
    addressLine: address.address_line,
  };
}

function toAddressData(input: z.infer<typeof addressSchema>) {
  return {
    recipient_name: input.recipientName,
    phone: input.phone,
    country_code: input.countryCode,
    city: input.city,
    address_line: input.addressLine,
  };
}

function parseAddressId(value: string): number | null {
  if (!/^[1-9]\d{0,9}$/.test(value)) return null;

  const id = Number(value);
  return id <= 4_294_967_295 ? id : null;
}

customerAddressesRouter.use(async (req, res, next) => {
  res.set("Cache-Control", "no-store");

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

  if (user.role !== "CUSTOMER") {
    res.status(403).json({ message: "Customer access required." });
    return;
  }

  res.locals.customerId = userId;
  next();
});

customerAddressesRouter.get("/", async (_req, res) => {
  const userId: number = res.locals.customerId;

  const addresses = await prisma.customer_addresses.findMany({
    where: { user_id: userId },
    orderBy: { id: "desc" },
    select: addressFields,
  });

  res.json({ addresses: addresses.map(toAddressResponse) });
});

customerAddressesRouter.post("/", async (req, res) => {
  const input = addressSchema.safeParse(req.body);

  if (!input.success) {
    res.status(400).json({
      message: "Check the address fields.",
      fields: z.flattenError(input.error).fieldErrors,
    });
    return;
  }

  const userId: number = res.locals.customerId;
  const address = await prisma.customer_addresses.create({
    data: { user_id: userId, ...toAddressData(input.data) },
    select: addressFields,
  });

  res.status(201).json({ address: toAddressResponse(address) });
});

customerAddressesRouter.put("/:addressId", async (req, res) => {
  const addressId = parseAddressId(req.params.addressId);

  if (addressId === null) {
    res.status(400).json({ message: "Invalid address ID." });
    return;
  }

  const input = addressSchema.safeParse(req.body);

  if (!input.success) {
    res.status(400).json({
      message: "Check the address fields.",
      fields: z.flattenError(input.error).fieldErrors,
    });
    return;
  }

  const userId: number = res.locals.customerId;
  const address = await prisma.customer_addresses.update({
    where: { id: addressId, user_id: userId },
    data: toAddressData(input.data),
    select: addressFields,
  });

  res.json({ address: toAddressResponse(address) });
});

customerAddressesRouter.delete("/:addressId", async (req, res) => {
  const addressId = parseAddressId(req.params.addressId);

  if (addressId === null) {
    res.status(400).json({ message: "Invalid address ID." });
    return;
  }

  const userId: number = res.locals.customerId;
  const result = await prisma.customer_addresses.deleteMany({
    where: { id: addressId, user_id: userId },
  });

  if (result.count === 0) {
    res.status(404).json({ message: "Address not found." });
    return;
  }

  res.status(204).end();
});

const handleAddressError: ErrorRequestHandler = (error, _req, res, _next) => {
  if (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2025"
  ) {
    res.status(404).json({ message: "Address not found." });
    return;
  }

  console.error("Customer address request failed.");
  res.status(500).json({ message: "Could not complete the address request." });
};

customerAddressesRouter.use(handleAddressError);