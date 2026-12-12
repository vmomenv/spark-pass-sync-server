import { createHmac, randomBytes } from "node:crypto";

import type { SyncAccount, SyncDevice } from "@prisma/client";

import type { Database } from "../db/client.js";
import { UnauthorizedError } from "../errors.js";

export function hashDeviceToken(token: string, pepper: string): string {
  return createHmac("sha256", pepper).update(token).digest("hex");
}

export async function ensureAccount(database: Database, sparkSub: string): Promise<SyncAccount> {
  return database.syncAccount.upsert({
    where: { sparkSub },
    create: { sparkSub },
    update: {},
  });
}

export async function registerDevice(input: {
  database: Database;
  accountId: string;
  name: string;
  platform: string;
  pepper: string;
}): Promise<{ device: SyncDevice; token: string }> {
  const token = randomBytes(32).toString("base64url");
  const device = await input.database.syncDevice.create({
    data: {
      accountId: input.accountId,
      name: input.name,
      platform: input.platform,
      tokenHash: hashDeviceToken(token, input.pepper),
    },
  });

  return { device, token };
}

export async function authenticateDevice(input: {
  database: Database;
  accountId: string;
  token: string;
  pepper: string;
}): Promise<SyncDevice> {
  if (!input.token) throw new UnauthorizedError();

  const device = await input.database.syncDevice.findUnique({
    where: { tokenHash: hashDeviceToken(input.token, input.pepper) },
  });

  if (!device || device.revokedAt || device.accountId !== input.accountId) {
    throw new UnauthorizedError();
  }

  await input.database.syncDevice.update({
    where: { id: device.id },
    data: { lastSeenAt: new Date() },
  });

  return device;
}
