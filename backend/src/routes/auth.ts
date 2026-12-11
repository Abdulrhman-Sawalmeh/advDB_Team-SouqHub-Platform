import { Router } from "express";
import { z } from "zod";
import { AuthError, getSessionUser, sendAuthError } from "../auth/middleware";
import { hashPassword, verifyPassword } from "../auth/password";
import {
  createSession,
  revokeSession,
  sessionCookieMaxAge,
  sessionCookieName,
  sessionCookieOptions,
} from "../auth/session";
import { mergeBrowserCart } from "../cart/merge";
import { guestCookie } from "../cart/store";
import { prisma } from "../db/prisma";
import { Prisma } from "../generated/prisma/client";
import { logEvent } from "../observability/logger";

export const authRouter = Router();

const emailSchema = z.string().trim().toLowerCase().max(190).pipe(z.email());

const customerRegistrationSchema = z.strictObject({
  name: z.string().trim().min(1).max(120),
  email: emailSchema,
  password: z.string().min(8).max(128),
});

const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(128),
});

const publicUserFields = {
  id: true,
  name: true,
  email: true,
  role: true,
  tenant_id: true,
  status: true,
} as const;

authRouter.use((_req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

authRouter.post("/register", async (req, res) => {
  const result = customerRegistrationSchema.safeParse(req.body);

  if (!result.success) {
    res.status(400).json({
      message: "Check the registration fields.",
      fields: z.flattenError(result.error).fieldErrors,
    });
    return;
  }

  const { name, email, password } = result.data;

  try {
    const passwordHash = await hashPassword(password);
    const user = await prisma.users.create({
      data: {
        name,
        email,
        password_hash: passwordHash,
        role: "CUSTOMER",
        tenant_id: null,
      },
      select: publicUserFields,
    });

    res.status(201).json({ user });
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      res.status(409).json({ message: "Email is already in use." });
      return;
    }

    console.error("Customer registration failed.");
    res.status(500).json({ message: "Could not register the customer." });
  }
});

authRouter.post("/login", async (req, res) => {
  const result = loginSchema.safeParse(req.body);

  if (!result.success) {
    res.status(400).json({ message: "Enter a valid email and password." });
    return;
  }

  const { email, password } = result.data;

  try {
    const user = await prisma.users.findUnique({
      where: { email },
      select: { id: true, password_hash: true, role: true, status: true },
    });

    if (!user || !(await verifyPassword(password, user.password_hash))) {
      logEvent("warn", "auth.login_failed", { reason: "credentials" });
      res.status(401).json({ message: "Invalid email or password." });
      return;
    }

    // Checked after the password so account status is not revealed to guessers.
    if (user.status !== "ACTIVE") {
      logEvent("warn", "auth.login_failed", { reason: "suspended", user: { id: user.id, role: user.role } });
      res.status(403).json({ code: "ACCOUNT_SUSPENDED", message: "This account is suspended." });
      return;
    }

    await revokeSession(req.cookies?.[sessionCookieName]);
    const token = await createSession(user.id);

    res.cookie(sessionCookieName, token, {
      ...sessionCookieOptions,
      maxAge: sessionCookieMaxAge,
    });

    if (user.role === "CUSTOMER") {
      // Conflicting or unavailable guest carts remain available for review.
      await mergeBrowserCart(user.id, req.cookies?.[guestCookie]).catch(() => undefined);
    }
    logEvent("info", "auth.login_succeeded", { user: { id: user.id, role: user.role } });
    res.status(200).json({ message: "Signed in." });
  } catch {
    console.error("Could not create login session.");
    res.status(503).json({ message: "Sign-in is temporarily unavailable." });
  }
});

authRouter.get("/me", async (req, res) => {
  try {
    const sessionUser = await getSessionUser(req, res);

    if (!sessionUser) {
      res.status(401).json({ message: "Sign in first." });
      return;
    }

    const user = await prisma.users.findUnique({
      where: { id: sessionUser.id },
      select: publicUserFields,
    });

    if (!user) {
      res.status(401).json({ message: "Sign in first." });
      return;
    }

    res.json({ user });
  } catch (error) {
    if (error instanceof AuthError) {
      sendAuthError(res, error);
      return;
    }
    console.error("Could not read login session.");
    res.status(503).json({ message: "Session is temporarily unavailable." });
  }
});

authRouter.post("/logout", async (req, res) => {
  try {
    await revokeSession(req.cookies?.[sessionCookieName]);
    res.clearCookie(sessionCookieName, sessionCookieOptions);
    res.status(204).end();
  } catch {
    console.error("Could not revoke login session.");
    res.status(503).json({ message: "Could not sign out. Try again." });
  }
});