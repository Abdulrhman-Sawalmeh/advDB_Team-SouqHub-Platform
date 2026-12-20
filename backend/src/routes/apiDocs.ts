import { Router } from "express";
import path from "node:path";

export const apiDocsRouter = Router();
const assetDir = path.dirname(require.resolve("swagger-ui-dist/package.json"));

apiDocsRouter.get("/openapi.json", (_req, res) => {
  res.sendFile(path.resolve(__dirname, "../../docs/openapi.json"));
});
apiDocsRouter.get("/docs", (_req, res) => {
  res.type("html").send(`<!doctype html><html lang="en"><head><meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1"><title>SouqHub API</title>
  <link rel="stylesheet" href="/api/docs-assets/swagger-ui.css"></head><body>
  <div id="swagger-ui"></div><script src="/api/docs-assets/swagger-ui-bundle.js"></script>
  <script>SwaggerUIBundle({url:"/api/openapi.json",dom_id:"#swagger-ui",validatorUrl:null,withCredentials:true});</script>
  </body></html>`);
});
apiDocsRouter.get("/docs-assets/:asset", (req, res) => {
  if (!["swagger-ui.css", "swagger-ui-bundle.js"].includes(req.params.asset)) {
    res.sendStatus(404);
    return;
  }
  res.sendFile(req.params.asset, { root: assetDir });
});
