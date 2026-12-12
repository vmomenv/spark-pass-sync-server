import { createHash } from "node:crypto";
import { z } from "zod";

import { UnauthorizedError } from "../errors.js";

export interface VerifiedToken {
  sub: string;
  clientId: string;
}

export interface TokenVerifier {
  verify(token: string): Promise<VerifiedToken>;
}

const introspectionSchema = z.object({
  active: z.boolean(),
  sub: z.string().optional(),
  client_id: z.string().optional(),
  exp: z.number().optional(),
});

interface CacheEntry {
  value: VerifiedToken;
  expiresAt: number;
}

/**
 * Verifies opaque Spark Pass access tokens through the introspection endpoint.
 * Only a SHA-256 hash of the token is cached, never the token itself.
 */
export class SparkPassTokenVerifier implements TokenVerifier {
  private readonly cache = new Map<string, CacheEntry>();

  constructor(
    private readonly issuer: string,
    private readonly clientId: string,
    private readonly clientSecret: string,
    private readonly expectedTokenClientId: string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async verify(token: string): Promise<VerifiedToken> {
    if (!token) throw new UnauthorizedError();

    const key = createHash("sha256").update(token).digest("hex");
    const cached = this.cache.get(key);

    if (cached && cached.expiresAt > Date.now()) {
      return cached.value;
    }

    const basic = Buffer.from(`${this.clientId}:${this.clientSecret}`).toString("base64");
    const response = await this.fetchImpl(`${this.issuer.replace(/\/$/, "")}/introspect`, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Authorization: `Basic ${basic}`,
      },
      body: new URLSearchParams({ token }),
      signal: AbortSignal.timeout(10_000),
    });

    if (!response.ok) throw new UnauthorizedError();

    const parsed = introspectionSchema.safeParse(await response.json());

    if (
      !parsed.success ||
      !parsed.data.active ||
      !parsed.data.sub ||
      parsed.data.client_id !== this.expectedTokenClientId
    ) {
      throw new UnauthorizedError();
    }

    const value: VerifiedToken = {
      sub: parsed.data.sub,
      clientId: parsed.data.client_id,
    };
    const expiresAt = Math.min(Date.now() + 60_000, (parsed.data.exp ?? Number.MAX_SAFE_INTEGER) * 1000);
    this.cache.set(key, { value, expiresAt });

    return value;
  }
}
