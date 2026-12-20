import cookieParser from "cookie-parser";
import express, { type ErrorRequestHandler } from "express";
import { db } from "./db/pool";
import { logEvent } from "./observability/logger";
import { requestLogger } from "./observability/requestLogger";
import { apiDocsRouter } from "./routes/apiDocs";
import { adminRouter } from "./routes/admin";
import { eventAnalyticsRouter } from "./routes/eventAnalytics";
import { authRouter } from "./routes/auth";
import { cartRouter } from "./routes/cart";
import { categoriesRouter } from "./routes/categories";
import { customerAddressesRouter } from "./routes/customerAddresses";
import { customerProfileRouter } from "./routes/customerProfile";
import { merchantProductsRouter } from "./routes/merchantProducts";
import { merchantStoresRouter } from "./routes/merchantStores";
import { customerOrdersRouter, merchantOrdersRouter } from "./routes/orders";
import { publicCatalogRouter } from "./routes/publicCatalog";
import { publicSearchRouter } from "./routes/publicSearch";
import { storeRegistrationRouter } from "./routes/storeRegistration";
import { elasticHealth } from "./search/client";

// Builds the API without listening or connecting, so tests can start it in-process.
export function createApp() {
  const app = express();

  app.use(requestLogger);
  app.use(express.json());
  app.use(cookieParser());

  app.get("/health", (_req, res) => {
    res.json({ status: "ok" });
  });

  app.get("/health/db", async (_req, res) => {
    try {
      await db.query("SELECT 1");
      res.json({ status: "ok" });
    } catch {
      res.status(503).json({ status: "unavailable" });
    }
  });

  app.get("/health/search", async (_req, res) => {
    try { res.json(await elasticHealth()); }
    catch { res.status(503).json({ status: "unavailable" }); }
  });

  app.use("/api", apiDocsRouter);
  app.use("/api", eventAnalyticsRouter);
  app.use("/api/cart", cartRouter);
  app.use("/api/orders", customerOrdersRouter);
  app.use("/api/merchant/stores", merchantOrdersRouter);
  app.use("/api/catalog/search", publicSearchRouter);
  app.use("/api/catalog", publicCatalogRouter);
  app.use("/api/categories", categoriesRouter);
  app.use("/api/auth/addresses", customerAddressesRouter);
  app.use("/api/auth/profile", customerProfileRouter);
  app.use("/api/auth", authRouter);
  app.use("/api/stores", storeRegistrationRouter);
  app.use("/api/admin", adminRouter);
  app.use("/api/merchant/stores", merchantProductsRouter);
  app.use("/api/merchant/stores", merchantStoresRouter);

  const handleError: ErrorRequestHandler = (error, _req, res, next) => {
    if (res.headersSent) return next(error);
    // body-parser errors (malformed JSON, body too large) carry a 4xx status.
    const status = (error as { status?: unknown })?.status;
    if (typeof status === "number" && status >= 400 && status < 500) {
      res.status(status).json({ message: "Invalid request body." });
      return;
    }
    logEvent("error", "http.unhandled_error", { error: { name: error instanceof Error ? error.name : "Unknown" } });
    res.status(500).json({ message: "Something went wrong." });
  };
  app.use(handleError);

  return app;
}
