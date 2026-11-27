import express from "express";
import { db } from "./db/pool";
import { storeRegistrationRouter } from "./routes/storeRegistration";

const app = express();
const port = 4000;

app.use(express.json());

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

app.use("/api/stores", storeRegistrationRouter);

const server = app.listen(port);

server.once("listening", () => {
  console.log(`SouqHub API running at http://localhost:${port}`);
});