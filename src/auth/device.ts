import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

import type { SyncAccount, SyncDevice } from "@prisma/client";

import type { Database } from "../db/client.js";
import { ForbiddenError, UnauthorizedError } from "../errors.js";

export function hashDeviceToken(token: string, pepper: string): string {
  return createHmac("sha256", pepper).update(token).digest("hex");
}

export function hashRecoveryCode(code: string, pepper: string): string {
  return createHmac("sha256", pepper).update(`recovery:${code}`).digest("hex");
}

export function generateRecoveryCode(): string {
  return randomBytes(32).toString("base64url");
}

export async function authorizeDeviceRegistration(input: {
  database: Database;
  account: SyncAccount;
  deviceToken?: string | undefined;
  recoveryCode?: string | undefined;
  pepper: string;
}): Promise<{ recoveryCode?: string }> {
  if (!input.account.recoveryCodeHash) {
    const recoveryCode = generateRecoveryCode();
    await input.database.syncAccount.update({
      where: { id: input.account.id },
      data: {
        recoveryCodeHash: hashRecoveryCode(recoveryCode, input.pepper),
        recoveryCodeIssuedAt: new Date(),
      },
    });
    return { recoveryCode };
  }

  if (input.deviceToken) {
    await authenticateDevice({
      database: input.database,
      accountId: input.account.id,
      token: input.deviceToken,
      pepper: input.pepper,
    });
    return {};
  }

  if (
    input.recoveryCode &&
    input.account.recoveryCodeHash &&
    timingSafeEqual(
      Buffer.from(hashRecoveryCode(input.recoveryCode, input.pepper), "hex"),
      Buffer.from(input.account.recoveryCodeHash, "hex"),
    )
  ) {
    const recoveryCode = generateRecoveryCode();
    await input.database.syncAccount.update({
      where: { id: input.account.id },
      data: {
        recoveryCodeHash: hashRecoveryCode(recoveryCode, input.pepper),
        recoveryCodeIssuedAt: new Date(),
      },
    });
    return { recoveryCode };
  }

  throw new ForbiddenError();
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
