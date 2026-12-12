import "dotenv/config";
import { createServer } from "node:http";

import { createApp } from "./app.js";
import { SparkPassTokenVerifier } from "./auth/token-verifier.js";
import { loadConfig } from "./config/env.js";
import { createDatabaseClient } from "./db/client.js";
import { createRedisClient } from "./redis.js";

const config = loadConfig();
const database = createDatabaseClient();
const redis = createRedisClient(config.REDIS_URL);
await redis.connect();

const verifier = new SparkPassTokenVerifier(
  config.SPARK_PASS_ISSUER,
  config.SPARK_PASS_INTROSPECTION_CLIENT_ID,
  config.SPARK_PASS_INTROSPECTION_CLIENT_SECRET,
  config.SPARK_PASS_TOKEN_CLIENT_ID,
);

const app = createApp({
  database,
  redis,
  verifier,
  masterKeyHex: config.SYNC_MASTER_KEY,
  masterKeyVersion: config.SYNC_MASTER_KEY_VERSION,
  oldMasterKeyHex: config.SYNC_OLD_MASTER_KEY,
  oldMasterKeyVersion: config.SYNC_OLD_MASTER_KEY_VERSION,
  deviceTokenPepper: config.SYNC_DEVICE_TOKEN_PEPPER,
  environment: config.NODE_ENV,
});

const server = createServer(app);
server.listen(config.SYNC_PORT, () => {
  console.log(JSON.stringify({
    level: "info",
    message: "deepin sync server listening",
    port: config.SYNC_PORT,
  }));
});

async function shutdown(signal: NodeJS.Signals): Promise<void> {
  console.log(JSON.stringify({ level: "info", message: "shutting down", signal }));
  server.close(async (error) => {
    await redis.quit();
    await database.$disconnect();
    process.exit(error ? 1 : 0);
  });
}

process.on("SIGTERM", (signal) => void shutdown(signal));
process.on("SIGINT", (signal) => void shutdown(signal));
