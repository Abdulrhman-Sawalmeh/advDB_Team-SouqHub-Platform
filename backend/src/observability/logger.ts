import { elastic } from "../search/client";
import { LogQueue, type LogDocument } from "./logQueue";

export type LogLevel = "debug" | "info" | "warn" | "error";

// One data stream per environment; tests use their own name. Kibana reads it.
export const logStream = (() => {
  const name = process.env.ELASTICSEARCH_LOG_STREAM || "souqhub-logs";
  if (!/^[a-z0-9][a-z0-9_-]{0,99}$/.test(name)) throw new Error("Invalid ELASTICSEARCH_LOG_STREAM.");
  return name;
})();

const enabled = process.env.ELASTICSEARCH_LOGS !== "false";

// dynamic: false keeps unknown fields in _source without adding mappings, so a
// new log field can never make Elasticsearch reject a document.
export const logTemplate = {
  index_patterns: [logStream],
  data_stream: {},
  priority: 500,
  template: {
    settings: { number_of_shards: 1, number_of_replicas: 0 },
    mappings: {
      dynamic: false,
      properties: {
        "@timestamp": { type: "date" },
        level: { type: "keyword" },
        event: { type: "keyword" },
        message: { type: "text" },
        service: { type: "keyword" },
        requestId: { type: "keyword" },
        reason: { type: "keyword" },
        http: { properties: {
          method: { type: "keyword" },
          route: { type: "keyword" },
          status: { type: "short" },
          statusClass: { type: "keyword" },
          durationMs: { type: "float" },
        } },
        user: { properties: { id: { type: "long" }, role: { type: "keyword" } } },
        admin: { properties: {
          id: { type: "long" },
          action: { type: "keyword" },
          targetType: { type: "keyword" },
          targetId: { type: "keyword" },
        } },
        order: { properties: {
          id: { type: "keyword" }, storeId: { type: "long" }, status: { type: "keyword" },
        } },
        store: { properties: { id: { type: "long" }, status: { type: "keyword" } } },
        error: { properties: { name: { type: "keyword" } } },
      },
    },
  },
};

let templateReady = false;

type BulkResponse = { errors: boolean; items: { create?: { status: number } }[] };

async function sendToElasticsearch(documents: LogDocument[]) {
  if (!templateReady) {
    await elastic("/_index_template/" + logStream, "PUT", logTemplate);
    templateReady = true;
  }
  const body = documents.map((document) =>
    JSON.stringify({ create: {} }) + "\n" + JSON.stringify(document)).join("\n") + "\n";
  const response = await elastic<BulkResponse>("/" + logStream + "/_bulk", "POST", body);
  // Rejected documents (e.g. a malformed field) are counted, not retried.
  const rejected = response.errors
    ? response.items.filter((item) => !item.create || item.create.status >= 300).length
    : 0;
  return { rejected };
}

export const logQueue = new LogQueue({
  send: sendToElasticsearch,
  onFailure: () => console.warn("Log shipping to Elasticsearch is pending; retrying in the background."),
});

let contextFields: () => Record<string, unknown> = () => ({});

// Set by the request logger so events carry the current request ID and user.
export function setLogContext(provider: () => Record<string, unknown>) {
  contextFields = provider;
}

export function logEvent(level: LogLevel, event: string, fields: Record<string, unknown> = {}) {
  const document: LogDocument = {
    "@timestamp": new Date().toISOString(), service: "souqhub-api", level, event,
    ...contextFields(), ...fields,
  };
  if (level === "error") console.error(JSON.stringify(document));
  if (enabled) logQueue.push(document);
}

export function logShippingStatus() {
  return { enabled, stream: logStream, pending: logQueue.pending, ...logQueue.stats };
}
