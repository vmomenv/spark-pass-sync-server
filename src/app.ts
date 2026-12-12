import express, { type ErrorRequestHandler, type Express, type RequestHandler } from "express";
import helmet from "helmet";

import type { TokenVerifier } from "./auth/token-verifier.js";
import type { Database } from "./db/client.js";
import { ApiError, ConflictError } from "./errors.js";
import { RateLimiter } from "./rate-limit.js";
import { createDeviceRouter } from "./routes/devices.js";
import { createSyncRouter } from "./routes/sync.js";
import { SyncService } from "./sync/service.js";

export interface AppDependencies {
  database: Database;
  redis: import("ioredis").Redis;
  verifier: TokenVerifier;
  masterKeyHex: string;
  masterKeyVersion: number;
  oldMasterKeyHex?: string | undefined;
  oldMasterKeyVersion?: number | undefined;
  deviceTokenPepper: string;
  environment?: string;
}

const notFound: RequestHandler = (_request, response) => {
  response.status(404).json({ error: "not_found" });
};

const errorHandler: ErrorRequestHandler = (error, _request, response, _next) => {
  if (error instanceof ConflictError) {
    response.status(409).json({ error: error.code, current: error.current });
    return;
  }
  if (error instanceof ApiError) {
    if (error.status === 429) {
      response.setHeader("Retry-After", String((error as { retryAfterSeconds?: number }).retryAfterSeconds ?? 60));
    }
    response.status(error.status).json({ error: error.code });
    return;
  }

  console.error(JSON.stringify({ level: "error", message: "unhandled_error" }));
  response.status(500).json({ error: "internal_error" });
};

export function createApp(dependencies: AppDependencies): Express {
  const app = express();
  app.disable("x-powered-by");
  app.use(helmet());
  app.use(express.json({ limit: "1mb" }));

  if (dependencies.environment !== "test") {
    app.use((request, response, next) => {
      const started = Date.now();
      response.on("finish", () => {
        console.log(JSON.stringify({
          level: "info",
          message: "http_request",
          method: request.method,
          path: request.path,
          status: response.statusCode,
          durationMs: Date.now() - started,
        }));
      });
      next();
    });
  }

  app.get("/health", (_request, response) => {
    response.json({ status: "ok", service: "spark-pass-deepin-sync" });
  });

  app.get("/health/ready", async (_request, response) => {
    try {
      await dependencies.database.$queryRaw`SELECT 1`;
      const redisOk = (await dependencies.redis.ping()) === "PONG";
      if (!redisOk) {
        response.status(503).json({ status: "not_ready", redis: false });
        return;
      }
      response.json({ status: "ready", database: true, redis: true });
    } catch {
      response.status(503).json({ status: "not_ready" });
    }
  });

  const service = new SyncService(
    dependencies.database,
    dependencies.masterKeyHex,
    dependencies.masterKeyVersion,
    dependencies.oldMasterKeyHex,
    dependencies.oldMasterKeyVersion,
  );
  const limiter = new RateLimiter(dependencies.redis);

  app.use("/v1/devices", createDeviceRouter({
    database: dependencies.database,
    verifier: dependencies.verifier,
    pepper: dependencies.deviceTokenPepper,
    limiter,
  }));

  app.use("/v1/sync", createSyncRouter({
    database: dependencies.database,
    verifier: dependencies.verifier,
    pepper: dependencies.deviceTokenPepper,
    service,
    limiter,
  }));

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
