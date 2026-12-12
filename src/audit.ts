import type { Prisma } from "@prisma/client";

import type { Database } from "./db/client.js";

export type AuditAction =
  | "device.registered"
  | "device.revoked"
  | "sync.read"
  | "sync.write"
  | "sync.conflict"
  | "sync.deleted"
  | "auth.denied";

export async function recordAudit(
  database: Database | Prisma.TransactionClient,
  input: {
    accountId: string;
    deviceId?: string;
    action: AuditAction;
    module?: string;
    metadata?: Prisma.InputJsonValue;
  },
): Promise<void> {
  await database.syncAuditLog.create({
    data: {
      accountId: input.accountId,
      ...(input.deviceId ? { deviceId: input.deviceId } : {}),
      action: input.action,
      ...(input.module ? { module: input.module } : {}),
      ...(input.metadata !== undefined ? { metadata: input.metadata } : {}),
    },
  });
}
