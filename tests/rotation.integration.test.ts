import { Redis } from "ioredis";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { createApp } from "../src/app.js";
import type { TokenVerifier, VerifiedToken } from "../src/auth/token-verifier.js";
import { rotateMasterKeys } from "../src/crypto/rotation.js";
import { createDatabaseClient, type Database } from "../src/db/client.js";
import { UnauthorizedError } from "../src/errors.js";

const databaseUrl = process.env.TEST_DATABASE_URL;
const redisUrl = process.env.TEST_REDIS_URL;
const describeIntegration = databaseUrl && redisUrl ? describe : describe.skip;

class Verifier implements TokenVerifier {
  async verify(token: string): Promise<VerifiedToken> {
    if (token !== "token-a") throw new UnauthorizedError();
    return { sub: "user-a", clientId: "deepin-sync" };
  }
}

describeIntegration("master key rotation", () => {
  let database: Database;
  let redis: Redis;
  let deviceToken: string;

  beforeAll(async () => {
    database = createDatabaseClient({ datasources: { db: { url: databaseUrl } } });
    redis = new Redis(redisUrl);
    await database.$executeRawUnsafe(
      'TRUNCATE TABLE "sync_audit_logs", "sync_records", "sync_account_keys", "sync_devices", "sync_accounts" CASCADE',
    );
    const app = createApp({
      database,
      redis,
      verifier: new Verifier(),
      masterKeyHex: "a".repeat(64),
      masterKeyVersion: 1,
      deviceTokenPepper: "test-pepper-0123456789abcdef0123456789abcdef",
      environment: "test",
    });
    const registered = await request(app)
      .post("/v1/devices")
      .set("Authorization", "Bearer token-a")
      .send({ name: "Rotation", platform: "linux" });
    deviceToken = registered.body.deviceToken;

    await request(app)
      .put("/v1/sync/power")
      .set("Authorization", "Bearer token-a")
      .set("X-Device-Token", deviceToken)
      .send({ baseRevision: 0, data: { version: "1.0", sleep: true } });
  });

  beforeEach(async () => {
    await redis.flushdb();
  });

  afterAll(async () => {
    await database.$executeRawUnsafe(
      'TRUNCATE TABLE "sync_audit_logs", "sync_records", "sync_account_keys", "sync_devices", "sync_accounts" CASCADE',
    );
    await redis.quit();
    await database.$disconnect();
  });

  it("keeps payloads readable after rotating the master key", async () => {
    const count = await rotateMasterKeys({
      database,
      oldKeyHex: "a".repeat(64),
      newKeyHex: "b".repeat(64),
      newKeyVersion: 2,
    });
    expect(count).toBe(1);

    const app = createApp({
      database,
      redis,
      verifier: new Verifier(),
      masterKeyHex: "b".repeat(64),
      masterKeyVersion: 2,
      oldMasterKeyHex: "a".repeat(64),
      oldMasterKeyVersion: 1,
      deviceTokenPepper: "test-pepper-0123456789abcdef0123456789abcdef",
      environment: "test",
    });

    const response = await request(app)
      .get("/v1/sync/power")
      .set("Authorization", "Bearer token-a")
      .set("X-Device-Token", deviceToken);

    expect(response.status).toBe(200);
    expect(response.body.data).toEqual({ version: "1.0", sleep: true });
  });
});
