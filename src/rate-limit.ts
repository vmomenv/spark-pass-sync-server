import type { Redis } from "ioredis";

import { RateLimitError } from "./errors.js";

export class RateLimiter {
  constructor(private readonly redis: Redis) {}

  async check(key: string, limit: number, windowSeconds: number): Promise<void> {
    const redisKey = `deepin-sync:${key}`;
    const count = await this.redis.incr(redisKey);

    if (count === 1) {
      await this.redis.expire(redisKey, windowSeconds);
    }

    if (count > limit) {
      const ttl = await this.redis.ttl(redisKey);
      throw new RateLimitError(Math.max(ttl, 1));
    }
  }
}
