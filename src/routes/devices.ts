import { Router } from "express";
import { z } from "zod";

import { createRequireDevice, createRequireUser } from "../auth/middleware.js";
import type { Database } from "../db/client.js";
import { recordAudit } from "../audit.js";
import { authorizeDeviceRegistration, registerDevice } from "../auth/device.js";
import type { RateLimiter } from "../rate-limit.js";
import type { TokenVerifier } from "../auth/token-verifier.js";
import { NotFoundError } from "../errors.js";

const deviceSchema = z.object({
  name: z.string().trim().min(1).max(100),
  platform: z.string().trim().min(1).max(100).default("linux"),
});

export function createDeviceRouter(input: {
  database: Database;
  verifier: TokenVerifier;
  pepper: string;
  limiter: RateLimiter;
}): Router {
  const router: Router = Router();
  const requireDevice = createRequireDevice({ database: input.database, pepper: input.pepper });
  router.use(createRequireUser({ database: input.database, verifier: input.verifier }));

  router.post("/", async (request, response) => {
    const parsed = deviceSchema.safeParse(request.body);
    const account = request.syncAuth?.account;
    if (!parsed.success || !account) {
      response.status(400).json({ error: "invalid_request" });
      return;
    }

    await input.limiter.check(`device-register:${account.id}`, 10, 3600);
    const authorization = await authorizeDeviceRegistration({
      database: input.database,
      account,
      deviceToken: request.get("x-device-token") ?? undefined,
      recoveryCode: request.get("x-recovery-code") ?? undefined,
      pepper: input.pepper,
    });

    const result = await registerDevice({
      database: input.database,
      accountId: account.id,
      name: parsed.data.name,
      platform: parsed.data.platform,
      pepper: input.pepper,
    });

    await recordAudit(input.database, {
      accountId: account.id,
      deviceId: result.device.id,
      action: "device.registered",
    });

    response.status(201).json({
      deviceId: result.device.id,
      deviceToken: result.token,
      ...(authorization.recoveryCode ? { recoveryCode: authorization.recoveryCode } : {}),
    });
  });

  router.get("/", requireDevice, async (request, response) => {
    const account = request.syncAuth?.account;
    if (!account) {
      response.status(401).json({ error: "unauthorized" });
      return;
    }

    await input.limiter.check(`device-list:${request.syncAuth!.device!.id}`, 60, 60);
    const devices = await input.database.syncDevice.findMany({
      where: { accountId: account.id },
      select: {
        id: true,
        name: true,
        platform: true,
        lastSeenAt: true,
        revokedAt: true,
        createdAt: true,
      },
      orderBy: { createdAt: "desc" },
    });

    response.json({ devices });
  });

  router.delete("/:id", requireDevice, async (request, response) => {
    const account = request.syncAuth?.account;
    const id = typeof request.params.id === "string" ? request.params.id : "";
    if (!account) {
      response.status(401).json({ error: "unauthorized" });
      return;
    }

    await input.limiter.check(`device-manage:${request.syncAuth!.device!.id}`, 60, 60);
    const device = await input.database.syncDevice.findFirst({
      where: { id, accountId: account.id },
    });
    if (!device) throw new NotFoundError("device_not_found");

    await input.database.syncDevice.update({
      where: { id },
      data: { revokedAt: new Date() },
    });
    await recordAudit(input.database, {
      accountId: account.id,
      deviceId: id,
      action: "device.revoked",
    });

    response.json({ status: "revoked" });
  });

  return router;
}
