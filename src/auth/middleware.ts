import type { RequestHandler } from "express";

import type { Database } from "../db/client.js";
import { UnauthorizedError } from "../errors.js";
import { authenticateDevice, ensureAccount } from "./device.js";
import type { TokenVerifier } from "./token-verifier.js";

function bearer(request: Parameters<RequestHandler>[0]): string {
  const header = request.get("authorization") ?? "";
  if (!header.toLowerCase().startsWith("bearer ")) throw new UnauthorizedError();
  return header.slice(7).trim();
}

export function createRequireUser(input: {
  database: Database;
  verifier: TokenVerifier;
}): RequestHandler {
  return async (request, _response, next) => {
    try {
      const token = bearer(request);
      const verified = await input.verifier.verify(token);
      const account = await ensureAccount(input.database, verified.sub);
      request.syncAuth = { account };
      next();
    } catch (error) {
      next(error);
    }
  };
}

export function createRequireDevice(input: {
  database: Database;
  pepper: string;
}): RequestHandler {
  return async (request, _response, next) => {
    try {
      const account = request.syncAuth?.account;
      if (!account) throw new UnauthorizedError();

      const deviceToken = request.get("x-device-token") ?? "";
      const device = await authenticateDevice({
        database: input.database,
        accountId: account.id,
        token: deviceToken,
        pepper: input.pepper,
      });

      request.syncAuth = { account, device };
      next();
    } catch (error) {
      next(error);
    }
  };
}
