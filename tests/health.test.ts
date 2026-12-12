import { describe, expect, it } from "vitest";
import request from "supertest";

import { createApp } from "../src/app.js";
import type { Database } from "../src/db/client.js";
import type { Redis } from "ioredis";

describe("health surface", () => {
  it("returns ok without needing the database", async () => {
    const app = createApp({
      database: {} as Database,
      redis: {} as Redis,
      verifier: { verify: async () => ({ sub: "x", clientId: "y" }) },
      masterKeyHex: "a".repeat(64),
      masterKeyVersion: 1,
      deviceTokenPepper: "x".repeat(32),
      environment: "test",
    });
    const response = await request(app).get("/health");
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ status: "ok" });
  });
});
