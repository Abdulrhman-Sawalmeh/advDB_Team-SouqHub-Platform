import express from "express";

const app = express();
const port = 4000;

app.get("/health", (_req, res) => {
  res.json({ status: "ok" });
});

app.listen(port, () => {
  console.log(`SouqHub API running at http://localhost:${port}`);
});