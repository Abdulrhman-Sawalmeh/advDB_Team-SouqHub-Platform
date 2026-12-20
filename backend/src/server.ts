import { createApp } from "./app";
import { redis } from "./auth/session";
import { logEvent, logQueue } from "./observability/logger";
import { startSearchSync } from "./search/syncWorker";

const port = 4000;

async function start() {
  await redis.connect();
  startSearchSync();

  createApp().listen(port, () => {
    console.log(`SouqHub API running at http://localhost:${port}`);
    logEvent("info", "api.started", { port });
  });
}

// Ship buffered logs before exiting on Ctrl+C or a container stop.
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    void logQueue.flush().finally(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  });
}

start().catch((error) => {
  console.error("Could not start SouqHub API:", error.message);
  process.exitCode = 1;
});
