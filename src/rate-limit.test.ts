import { Redis } from "ioredis";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { RateLimiter } from "./rate-limit.js";

const redisUrl = process.env.TEST_REDIS_URL;
const describeIntegration = redisUrl ? describe : describe.skip;

describeIntegration("RateLimiter", () => {
  let redis: Redis;
  let limiter: RateLimiter;

  beforeAll(async () => {
    redis = new Redis(redisUrl!);
    limiter = new RateLimiter(redis);
  });

  afterAll(async () => {
    await redis.flushdb();
    await redis.quit();
  });

  it("allows within the window and rejects the next request", async () => {
    await limiter.check("test", 2, 60);
    await limiter.check("test", 2, 60);
    await expect(limiter.check("test", 2, 60)).rejects.toMatchObject({
      status: 429,
      code: "rate_limited",
    });
  });
});
