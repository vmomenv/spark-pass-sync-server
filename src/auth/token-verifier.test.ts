import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { SparkPassTokenVerifier } from "./token-verifier.js";

let server: ReturnType<typeof createServer>;
let issuer = "";
let verifier: SparkPassTokenVerifier;

beforeAll(async () => {
  server = createServer((request, response) => {
    let body = "";
    request.on("data", (chunk) => (body += chunk));
    request.on("end", () => {
      const token = new URLSearchParams(body).get("token");
      const active = token === "valid-token";
      response.writeHead(200, { "content-type": "application/json" });
      response.end(
        JSON.stringify({
          active,
          sub: active ? "user-1" : undefined,
          client_id: "deepin-sync",
          exp: Math.floor(Date.now() / 1000) + 300,
        }),
      );
    });
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  issuer = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  verifier = new SparkPassTokenVerifier(
    issuer,
    "deepin-sync-server",
    "secret",
    "deepin-sync",
  );
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

describe("SparkPassTokenVerifier", () => {
  it("accepts a valid active token", async () => {
    await expect(verifier.verify("valid-token")).resolves.toEqual({
      sub: "user-1",
      clientId: "deepin-sync",
    });
  });

  it("rejects an inactive token", async () => {
    await expect(verifier.verify("bad-token")).rejects.toMatchObject({ status: 401 });
  });
});
