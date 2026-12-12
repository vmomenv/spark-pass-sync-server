import "dotenv/config";

import { loadConfig } from "../src/config/env.js";
import { createDatabaseClient } from "../src/db/client.js";
import { createRedisClient } from "../src/redis.js";

const errors: string[] = [];
const config = loadConfig();

if (config.NODE_ENV !== "production") errors.push("NODE_ENV must be production.");
if (!config.SPARK_PASS_ISSUER.startsWith("https://")) {
  errors.push("SPARK_PASS_ISSUER must use HTTPS.");
}
if (config.SYNC_MASTER_KEY.includes("change-me")) {
  errors.push("SYNC_MASTER_KEY is a placeholder.");
}
if (config.SYNC_DEVICE_TOKEN_PEPPER.includes("change-me")) {
  errors.push("SYNC_DEVICE_TOKEN_PEPPER is a placeholder.");
}
if (config.SPARK_PASS_INTROSPECTION_CLIENT_SECRET.length < 32) {
  errors.push("Introspection client secret must be at least 32 characters.");
}

if (errors.length) {
  console.error("Preflight failed:");
  for (const error of errors) console.error(`- ${error}`);
  process.exit(1);
}

const database = createDatabaseClient();
const redis = createRedisClient(config.REDIS_URL);

try {
  await database.$queryRaw`SELECT 1`;
  await redis.connect();
  if ((await redis.ping()) !== "PONG") throw new Error("Redis ping failed.");
  console.log("Preflight passed: configuration, PostgreSQL and Redis are ready.");
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await redis.quit().catch(() => undefined);
  await database.$disconnect();
}
