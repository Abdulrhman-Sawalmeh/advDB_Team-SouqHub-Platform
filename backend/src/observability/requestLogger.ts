import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import type { Request, RequestHandler, Response } from "express";
import type { SessionUser } from "../auth/middleware";
import { logEvent, setLogContext, type LogLevel } from "./logger";

type RequestContext = { requestId: string; res: Response };

const context = new AsyncLocalStorage<RequestContext>();

// Fields every log line written during a request carries. The user is read
// lazily because authentication runs after this middleware.
export function requestFields(): Record<string, unknown> {
  const store = context.getStore();
  if (!store) return {};
  const user: SessionUser | null | undefined = store.res.locals.sessionUser;
  return {
    requestId: store.requestId,
    ...(user ? { user: { id: user.id, role: user.role } } : {}),
  };
}

setLogContext(requestFields);

// Route templates (e.g. /api/admin/stores/:storeId/approve) instead of raw
// paths keep IDs out of the aggregation keys. Query strings are never logged.
function routeOf(req: Request) {
  if (req.route?.path) return req.baseUrl + req.route.path;
  return req.baseUrl ? req.baseUrl + "/*" : "unmatched";
}

export const requestLogger: RequestHandler = (req, res, next) => {
  const requestId = randomUUID();
  const started = process.hrtime.bigint();
  res.set("X-Request-Id", requestId);
  res.on("finish", () => {
    const status = res.statusCode;
    const level: LogLevel = status >= 500 ? "error" : status >= 400 ? "warn" : "info";
    const user: SessionUser | null | undefined = res.locals.sessionUser;
    logEvent(level, "http.request", {
      requestId,
      ...(user ? { user: { id: user.id, role: user.role } } : {}),
      http: {
        method: req.method,
        route: routeOf(req),
        status,
        statusClass: `${Math.floor(status / 100)}xx`,
        durationMs: Number(process.hrtime.bigint() - started) / 1e6,
      },
    });
  });
  context.run({ requestId, res }, next);
};
