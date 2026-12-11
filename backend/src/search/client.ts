// Native fetch keeps the existing locked dependency set unchanged.
// Configurable so integration tests never rebuild the development index.
export const productAlias = (() => {
  const name = process.env.ELASTICSEARCH_PRODUCT_ALIAS || "souqhub-products";
  if (!/^[a-z0-9][a-z0-9_-]{0,99}$/.test(name)) throw new Error("Invalid ELASTICSEARCH_PRODUCT_ALIAS.");
  return name;
})();

export class ElasticError extends Error {
  constructor(readonly status: number) { super("Elasticsearch request failed (" + status + ")."); }
}

export async function elastic<T>(path: string, method = "GET", body?: object | string): Promise<T> {
  const base = new URL(process.env.ELASTICSEARCH_URL || "http://127.0.0.1:9200");
  if (!["http:", "https:"].includes(base.protocol) || base.username || base.password || base.search || base.hash) {
    throw new Error("Invalid Elasticsearch URL.");
  }
  const headers: Record<string, string> = { Accept: "application/json" };
  if (body !== undefined) headers["Content-Type"] = typeof body === "string" ? "application/x-ndjson" : "application/json";
  if (process.env.ELASTICSEARCH_API_KEY) headers.Authorization = "ApiKey " + process.env.ELASTICSEARCH_API_KEY;
  const response = await fetch(base.toString().replace(/\/+$/, "") + path, {
    method, headers, body: typeof body === "string" ? body : body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(30_000), redirect: "error",
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new ElasticError(response.status);
  }
  return await response.json() as T;
}

export async function elasticHealth() {
  const info = await elastic<{ version: { number: string } }>("/");
  return { status: "ok", version: info.version.number };
}
