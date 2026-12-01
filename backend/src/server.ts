import cookieParser from "cookie-parser";
import express from "express";
import { redis } from "./auth/session";
import { customerOrdersRouter, merchantOrdersRouter } from "./routes/orders";
import { cartRouter } from "./routes/cart";
import { db } from "./db/pool";
import { elasticHealth } from "./search/client";
import { startSearchSync } from "./search/syncWorker";
import { publicSearchRouter } from "./routes/publicSearch";
import { adminStoresRouter } from "./routes/adminStores";
import { authRouter } from "./routes/auth";
import { customerAddressesRouter } from "./routes/customerAddresses";
import { customerProfileRouter } from "./routes/customerProfile";
import { merchantProductsRouter } from "./routes/merchantProducts";
import { merchantStoresRouter } from "./routes/merchantStores";
import { publicCatalogRouter } from "./routes/publicCatalog";
import { storeRegistrationRouter } from "./routes/storeRegistration";

const app = express();
const port = 4000;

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

app.use("/api/cart", cartRouter);
app.use("/api/orders", customerOrdersRouter);
app.use("/api/merchant/stores", merchantOrdersRouter);
app.use("/api/catalog/search", publicSearchRouter);
app.use("/api/catalog", publicCatalogRouter);
app.use("/api/auth/addresses", customerAddressesRouter);
app.use("/api/auth/profile", customerProfileRouter);
app.use("/api/auth", authRouter);
app.use("/api/stores", storeRegistrationRouter);
app.use("/api/admin/stores", adminStoresRouter);
app.use("/api/merchant/stores", merchantProductsRouter);
app.use("/api/merchant/stores", merchantStoresRouter);

async function start() {
  await redis.connect();
  startSearchSync();

  app.listen(port, () => {
    console.log(`SouqHub API running at http://localhost:${port}`);
  });
}

start().catch((error) => {
  console.error("Could not start SouqHub API:", error.message);
  process.exitCode = 1;
});