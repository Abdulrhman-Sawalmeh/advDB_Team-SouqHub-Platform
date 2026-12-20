import type { Request, RequestHandler, Response } from "express";
import { prisma } from "../db/prisma";
import type { users_role } from "../generated/prisma/enums";
import { getSessionIdentity, revokeSession, sessionCookieName, sessionCookieOptions } from "./session";

export type SessionUser = { id: number; role: users_role; tenantId: number | null; sessionVersion: number };

export class AuthError extends Error {
  constructor(readonly status: 401 | 403, readonly code: string, message: string) {
    super(message);
  }
}

const signInRequired = () => new AuthError(401, "SIGN_IN_REQUIRED", "Sign in first.");

// Resolves the signed-in user once per request. Suspended accounts lose the
// session immediately: every authenticated route goes through this check.
export async function getSessionUser(req: Request, res: Response): Promise<SessionUser | null> {
  if (res.locals.sessionUser !== undefined) return res.locals.sessionUser;
  const token = req.cookies?.[sessionCookieName];
  const identity = await getSessionIdentity(token);
  const user = identity === null ? null : await prisma.users.findUnique({
    where: { id: identity.userId },
    select: { id: true, role: true, tenant_id: true, status: true, session_version: true },
  });
  if (user && user.status !== "ACTIVE") {
    await revokeSession(token).catch(() => undefined);
    res.clearCookie(sessionCookieName, sessionCookieOptions);
    res.locals.sessionUser = null;
    throw new AuthError(403, "ACCOUNT_SUSPENDED", "This account is suspended.");
  }
  if (identity && (!user || user.session_version !== identity.sessionVersion)) {
    await revokeSession(token).catch(() => undefined);
    res.clearCookie(sessionCookieName, sessionCookieOptions);
    res.locals.sessionUser = null;
    return null;
  }
  const sessionUser = user ? { id: user.id, role: user.role, tenantId: user.tenant_id, sessionVersion: user.session_version } : null;
  res.locals.sessionUser = sessionUser;
  return sessionUser;
}

export async function requireUser(
  req: Request,
  res: Response,
  roles: readonly users_role[],
  forbiddenMessage = "This account does not have access.",
): Promise<SessionUser> {
  const user = await getSessionUser(req, res);
  if (!user) throw signInRequired();
  if (!roles.includes(user.role)) throw new AuthError(403, "ROLE_REQUIRED", forbiddenMessage);
  return user;
}

export function sendAuthError(res: Response, error: AuthError) {
  res.status(error.status).json({ code: error.code, message: error.message });
}

// Router-level guard: stores the user in res.locals.sessionUser.
export function requireRole(roles: readonly users_role[], forbiddenMessage?: string): RequestHandler {
  return async (req, res, next) => {
    try {
      await requireUser(req, res, roles, forbiddenMessage);
      next();
    } catch (error) {
      if (error instanceof AuthError) sendAuthError(res, error);
      else next(error);
    }
  };
}

export function currentUser(res: Response): SessionUser {
  const user: SessionUser | null | undefined = res.locals.sessionUser;
  if (!user) throw signInRequired();
  return user;
}
