import { Router } from "express";
import { z } from "zod";

import { createRequireUser } from "../auth/middleware.js";
import type { Database } from "../db/client.js";
import { recordAudit } from "../audit.js";
import { registerDevice } from "../auth/device.js";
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
}): Router {
  const router: Router = Router();
  router.use(createRequireUser({ database: input.database, verifier: input.verifier }));

  router.post("/", async (request, response) => {
    const parsed = deviceSchema.safeParse(request.body);
    const account = request.syncAuth?.account;
    if (!parsed.success || !account) {
      response.status(400).json({ error: "invalid_request" });
      return;
    }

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
    });
  });

  router.get("/", async (request, response) => {
    const account = request.syncAuth?.account;
    if (!account) {
      response.status(401).json({ error: "unauthorized" });
      return;
    }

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

  router.delete("/:id", async (request, response) => {
    const account = request.syncAuth?.account;
    const id = typeof request.params.id === "string" ? request.params.id : "";
    if (!account) {
      response.status(401).json({ error: "unauthorized" });
      return;
    }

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
