import { Router } from "express";
import { z } from "zod";

import { recordAudit } from "../audit.js";
import { createRequireDevice, createRequireUser } from "../auth/middleware.js";
import type { TokenVerifier } from "../auth/token-verifier.js";
import type { Database } from "../db/client.js";
import { NotFoundError, ValidationError } from "../errors.js";
import { RateLimiter } from "../rate-limit.js";
import { SyncService } from "../sync/service.js";
import { assertModule } from "../sync/modules.js";

const putSchema = z.object({
  baseRevision: z.number().int().min(0),
  data: z.unknown(),
});

export function createSyncRouter(input: {
  database: Database;
  verifier: TokenVerifier;
  pepper: string;
  service: SyncService;
  limiter: RateLimiter;
}): Router {
  const router: Router = Router();
  router.use(createRequireUser({ database: input.database, verifier: input.verifier }));
  router.use(createRequireDevice({ database: input.database, pepper: input.pepper }));

  router.get("/status", async (request, response) => {
    const auth = request.syncAuth;
    if (!auth?.device) throw new ValidationError("Device required.");
    await input.limiter.check(`read:${auth.device.id}`, 120, 60);

    response.json({
      modules: await input.service.status(auth.account.id),
      deviceId: auth.device.id,
    });
  });

  router.get("/:module", async (request, response) => {
    const auth = request.syncAuth;
    if (!auth?.device) throw new ValidationError("Device required.");
    const module = String(request.params.module);
    assertModule(module);
    await input.limiter.check(`read:${auth.device.id}`, 120, 60);

    const record = await input.service.get(auth.account.id, module);
    if (!record) throw new NotFoundError("sync_record_not_found");

    await recordAudit(input.database, {
      accountId: auth.account.id,
      deviceId: auth.device.id,
      action: "sync.read",
      module,
    });

    response.json(record);
  });

  router.put("/:module", async (request, response) => {
    const auth = request.syncAuth;
    if (!auth?.device) throw new ValidationError("Device required.");
    const module = String(request.params.module);
    assertModule(module);
    await input.limiter.check(`write:${auth.device.id}`, 30, 60);

    const parsed = putSchema.safeParse(request.body);
    if (!parsed.success) throw new ValidationError("Invalid sync payload.");

    try {
      const record = await input.service.put({
        accountId: auth.account.id,
        module,
        baseRevision: parsed.data.baseRevision,
        data: parsed.data.data,
      });

      await recordAudit(input.database, {
        accountId: auth.account.id,
        deviceId: auth.device.id,
        action: "sync.write",
        module,
        metadata: { revision: record.revision },
      });

      response.json(record);
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "revision_conflict") {
        await recordAudit(input.database, {
          accountId: auth.account.id,
          deviceId: auth.device.id,
          action: "sync.conflict",
          module,
        });
      }
      throw error;
    }
  });

  router.delete("/", async (request, response) => {
    const auth = request.syncAuth;
    if (!auth?.device) throw new ValidationError("Device required.");
    await input.limiter.check(`delete:${auth.device.id}`, 5, 3600);

    await recordAudit(input.database, {
      accountId: auth.account.id,
      deviceId: auth.device.id,
      action: "sync.deleted",
    });
    await input.service.deleteAccount(auth.account.id);
    response.status(204).end();
  });

  return router;
}
