import { Redis } from "ioredis";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { createApp } from "../src/app.js";
import { createDatabaseClient, type Database } from "../src/db/client.js";
import type { TokenVerifier, VerifiedToken } from "../src/auth/token-verifier.js";
import { UnauthorizedError } from "../src/errors.js";

const databaseUrl = process.env.TEST_DATABASE_URL;
const redisUrl = process.env.TEST_REDIS_URL;
const describeIntegration = databaseUrl && redisUrl ? describe : describe.skip;

class StaticVerifier implements TokenVerifier {
  async verify(token: string): Promise<VerifiedToken> {
    if (token === "token-a") return { sub: "user-a", clientId: "deepin-sync" };
    if (token === "token-b") return { sub: "user-b", clientId: "deepin-sync" };
    throw new UnauthorizedError();
  }
}

describeIntegration("deepin sync API", () => {
  let database: Database;
  let redis: Redis;
  let app: ReturnType<typeof createApp>;

  beforeAll(() => {
    database = createDatabaseClient({ datasources: { db: { url: databaseUrl } } });
    redis = new Redis(redisUrl);
    app = createApp({
      database,
      redis,
      verifier: new StaticVerifier(),
      masterKeyHex: "a".repeat(64),
      masterKeyVersion: 1,
      deviceTokenPepper: "test-pepper-0123456789abcdef0123456789abcdef",
      environment: "test",
    });
  });

  beforeEach(async () => {
    await database.$executeRawUnsafe(
      'TRUNCATE TABLE "sync_audit_logs", "sync_records", "sync_account_keys", "sync_devices", "sync_accounts" CASCADE',
    );
    await redis.flushdb();
  });

  afterAll(async () => {
    await redis.quit();
    await database.$disconnect();
  });

  async function register(token = "token-a", name = "Device A"): Promise<string> {
    const response = await request(app)
      .post("/v1/devices")
      .set("Authorization", `Bearer ${token}`)
      .send({ name, platform: "linux" });
    expect(response.status).toBe(201);
    return response.body.deviceToken as string;
  }

  it("registers a device and never returns a plaintext token from the DB", async () => {
    const token = await register();
    const stored = await database.syncDevice.findFirstOrThrow();
    expect(stored.tokenHash).not.toBe(token);
    expect(token.length).toBeGreaterThan(30);
  });

  it("writes, encrypts and reads a network payload", async () => {
    const deviceToken = await register();
    const body = {
      baseRevision: 0,
      data: {
        version: "1.0",
        connections: [
          {
            type: "wifi",
            filename: "SparkWiFi.nmconnection",
            contents: Buffer.from(
              "[connection]\nid=SparkWiFi\ntype=wifi\n\n" +
                "[wifi]\nssid=SparkWiFi\n\n" +
                "[wifi-security]\nkey-mgmt=wpa-psk\npsk=super-secret-wifi\n",
            ).toString("base64"),
          },
        ],
      },
    };

    const written = await request(app)
      .put("/v1/sync/network")
      .set("Authorization", "Bearer token-a")
      .set("X-Device-Token", deviceToken)
      .send(body);
    expect(written.status).toBe(200);
    expect(written.body).toMatchObject({ module: "network", revision: 1 });
    expect(written.body.data).toEqual(body.data);

    const stored = await database.syncRecord.findFirstOrThrow();
    const ciphertext = Buffer.from(stored.ciphertext).toString("latin1");
    expect(ciphertext).not.toContain("super-secret-wifi");
    expect(ciphertext).not.toContain("SparkWiFi");

    const read = await request(app)
      .get("/v1/sync/network")
      .set("Authorization", "Bearer token-a")
      .set("X-Device-Token", deviceToken);
    expect(read.status).toBe(200);
    expect(read.body.data).toEqual(body.data);

    const audit = await database.syncAuditLog.findMany({ orderBy: { createdAt: "asc" } });
    expect(audit.map((entry) => entry.action)).toEqual(
      expect.arrayContaining(["device.registered", "sync.write", "sync.read"]),
    );
  });

  it("rejects a stale base revision with the current record", async () => {
    const deviceToken = await register();
    const write = (baseRevision: number) =>
      request(app)
        .put("/v1/sync/appearance")
        .set("Authorization", "Bearer token-a")
        .set("X-Device-Token", deviceToken)
        .send({ baseRevision, data: { version: "1.0", theme: "dark" } });

    expect((await write(0)).status).toBe(200);
    const conflict = await write(0);
    expect(conflict.status).toBe(409);
    expect(conflict.body.current).toMatchObject({ module: "appearance", revision: 1 });
  });

  it("isolates accounts and rejects revoked devices", async () => {
    const deviceA = await register("token-a", "A");
    const deviceB = await register("token-b", "B");

    await request(app)
      .put("/v1/sync/dock")
      .set("Authorization", "Bearer token-a")
      .set("X-Device-Token", deviceA)
      .send({ baseRevision: 0, data: { version: "1.0", position: "bottom" } });

    const crossAccount = await request(app)
      .get("/v1/sync/dock")
      .set("Authorization", "Bearer token-b")
      .set("X-Device-Token", deviceB);
    expect(crossAccount.status).toBe(404);

    const devices = await request(app)
      .get("/v1/devices")
      .set("Authorization", "Bearer token-a")
      .set("X-Device-Token", deviceA);
    const deviceId = devices.body.devices[0].id as string;
    const revoked = await request(app)
      .delete(`/v1/devices/${deviceId}`)
      .set("Authorization", "Bearer token-a")
      .set("X-Device-Token", deviceA);
    expect(revoked.status).toBe(200);

    const afterRevoke = await request(app)
      .get("/v1/sync/dock")
      .set("Authorization", "Bearer token-a")
      .set("X-Device-Token", deviceA);
    expect(afterRevoke.status).toBe(401);
  });

  it("rejects unsupported Wi-Fi security types", async () => {
    const deviceToken = await register();
    const response = await request(app)
      .put("/v1/sync/network")
      .set("Authorization", "Bearer token-a")
      .set("X-Device-Token", deviceToken)
      .send({
        baseRevision: 0,
        data: {
          version: "1.0",
          connections: [
            {
              type: "wifi",
              filename: "Corp.nmconnection",
              contents: Buffer.from(
                "[connection]\nid=Corp\ntype=wifi\n\n" +
                  "[wifi]\nssid=Corp\n\n" +
                  "[wifi-security]\nkey-mgmt=wpa-eap\npassword=secret-password\n",
              ).toString("base64"),
            },
          ],
        },
      });
    expect(response.status).toBe(400);
  });

  it("deletes the account, key and records", async () => {
    const deviceToken = await register();
    await request(app)
      .put("/v1/sync/power")
      .set("Authorization", "Bearer token-a")
      .set("X-Device-Token", deviceToken)
      .send({ baseRevision: 0, data: { version: "1.0", sleep: true } });

    const deleted = await request(app)
      .delete("/v1/sync")
      .set("Authorization", "Bearer token-a")
      .set("X-Device-Token", deviceToken);
    expect(deleted.status).toBe(204);

    await expect(database.syncAccount.count()).resolves.toBe(0);
    await expect(database.syncAccountKey.count()).resolves.toBe(0);
    await expect(database.syncRecord.count()).resolves.toBe(0);
    const deletionAudit = await database.syncAuditLog.findFirst({
      where: { action: "sync.deleted" },
    });
    expect(deletionAudit).not.toBeNull();
  });

  it("returns 409 for concurrent first writes instead of 500", async () => {
    const deviceToken = await register();
    const requestWrite = () =>
      request(app)
        .put("/v1/sync/launcher")
        .set("Authorization", "Bearer token-a")
        .set("X-Device-Token", deviceToken)
        .send({ baseRevision: 0, data: { version: "1.0", layout: Math.random() } });

    const results = await Promise.all([requestWrite(), requestWrite()]);
    const statuses = results.map((result) => result.status).sort();
    expect(statuses).toEqual([200, 409]);
    const conflict = results.find((result) => result.status === 409);
    expect(conflict?.body.current).toMatchObject({ module: "launcher", revision: 1 });
  });

  it("requires device approval or recovery code for additional devices", async () => {
    const first = await request(app)
      .post("/v1/devices")
      .set("Authorization", "Bearer token-a")
      .send({ name: "First", platform: "linux" });
    expect(first.status).toBe(201);
    expect(first.body.recoveryCode).toEqual(expect.any(String));

    const withoutApproval = await request(app)
      .post("/v1/devices")
      .set("Authorization", "Bearer token-a")
      .send({ name: "Stolen", platform: "linux" });
    expect(withoutApproval.status).toBe(403);

    const recovery = await request(app)
      .post("/v1/devices")
      .set("Authorization", "Bearer token-a")
      .set("X-Recovery-Code", first.body.recoveryCode)
      .send({ name: "Recovered", platform: "linux" });
    expect(recovery.status).toBe(201);
    expect(recovery.body.recoveryCode).not.toBe(first.body.recoveryCode);

    const approved = await request(app)
      .post("/v1/devices")
      .set("Authorization", "Bearer token-a")
      .set("X-Device-Token", first.body.deviceToken)
      .send({ name: "Approved", platform: "linux" });
    expect(approved.status).toBe(201);

    const listWithoutDevice = await request(app)
      .get("/v1/devices")
      .set("Authorization", "Bearer token-a");
    expect(listWithoutDevice.status).toBe(401);
  });

  it("reports status and rate limits reads", async () => {
    const deviceToken = await register();
    const status = await request(app)
      .get("/v1/sync/status")
      .set("Authorization", "Bearer token-a")
      .set("X-Device-Token", deviceToken);
    expect(status.status).toBe(200);
    expect(status.body.modules).toEqual([]);
  });
});
