import { Router } from "express";
import { z } from "zod";

export const storeRegistrationRouter = Router();

const registrationSchema = z.object({
  ownerName: z.string().trim().min(1),
  email: z.string().trim().pipe(z.email()),
  password: z.string().min(1),
  storeName: z.string().trim().min(1),
  countryCode: z.enum(["PS", "JO"]),
  storeDescription: z.string().trim().optional(),
});

storeRegistrationRouter.post("/register", (req, res) => {
  const result = registrationSchema.safeParse(req.body);

  if (!result.success) {
    res.status(400).json({
      message: "Check the registration fields.",
      fields: z.flattenError(result.error).fieldErrors,
    });
    return;
  }

  res.status(501).json({
    message: "Registration data is valid. Account and store creation are pending implementation.",
  });
});