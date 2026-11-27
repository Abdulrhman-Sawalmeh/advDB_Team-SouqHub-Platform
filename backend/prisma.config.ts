import "dotenv/config";
import { defineConfig, env } from "prisma/config";

const host = env("DB_HOST");
const port = env("DB_PORT");
const database = encodeURIComponent(env("DB_NAME"));
const user = encodeURIComponent(env("DB_USER"));
const password = encodeURIComponent(env("DB_PASSWORD"));

export default defineConfig({
  schema: "prisma/schema.prisma",
  datasource: {
    url: `mysql://${user}:${password}@${host}:${port}/${database}`,
  },
});