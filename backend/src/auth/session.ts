import { randomUUID } from "node:crypto";
import type { CookieOptions } from "express";
import { jwtVerify, SignJWT } from "jose";
import { createClient } from "redis";

const issuer = "souqhub";
const sessionTtlSeconds = 8 * 60 * 60;
const secret = process.env.JWT_SECRET;

if (!secret || !/^[a-f0-9]{64}$/i.test(secret)) {
  throw new Error("JWT_SECRET must contain 64 hexadecimal characters.");
}

const signingKey = Buffer.from(secret, "hex");

export const redis = createClient({
  url: process.env.REDIS_URL ?? "redis://127.0.0.1:6379",
  socket: { reconnectStrategy: false },
  disableOfflineQueue: true,
});

redis.on("error", (error) => {
  console.error("Redis connection error:", error.message);
});

export const sessionCookieName = "souqhub_session";

export const sessionCookieOptions: CookieOptions = {
  httpOnly: true,
  sameSite: "lax",
  secure: process.env.NODE_ENV === "production",
  path: "/",
};

function sessionKey(sessionId: string): string {
  return `souqhub:session:${sessionId}`;
}

export async function createSession(userId: number, sessionVersion: number): Promise<string> {
  const sessionId = randomUUID();
  const subject = String(userId);

  const token = await new SignJWT({ sv: sessionVersion })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuer(issuer)
    .setSubject(subject)
    .setJti(sessionId)
    .setIssuedAt()
    .setExpirationTime(`${sessionTtlSeconds}s`)
    .sign(signingKey);

  await redis.set(sessionKey(sessionId), subject, { EX: sessionTtlSeconds });

  return token;
}

async function readToken(token: unknown) {
  if (typeof token !== "string") {
    return null;
  }

  try {
    const { payload } = await jwtVerify(token, signingKey, {
      algorithms: ["HS256"],
      issuer,
      requiredClaims: ["sub", "jti", "exp", "sv"],
    });

    if (!payload.sub || !payload.jti) {
      return null;
    }

    const userId = Number(payload.sub);

    if (!Number.isSafeInteger(userId) || userId < 1) {
      return null;
    }

    const sessionVersion = payload.sv;
    if (typeof sessionVersion !== "number" || !Number.isSafeInteger(sessionVersion) || sessionVersion < 0) return null;
    return { userId, sessionVersion, sessionId: payload.jti };
  } catch {
    return null;
  }
}

export async function getSessionIdentity(token: unknown) {
  const session = await readToken(token);

  if (!session) {
    return null;
  }

  const storedUserId = await redis.get(sessionKey(session.sessionId));

  return storedUserId === String(session.userId) ? { userId: session.userId, sessionVersion: session.sessionVersion } : null;
}

export async function revokeSession(token: unknown): Promise<void> {
  const session = await readToken(token);

  if (session) {
    await redis.del(sessionKey(session.sessionId));
  }
}

export const sessionCookieMaxAge = sessionTtlSeconds * 1000;