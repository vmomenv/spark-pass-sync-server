import type { SyncRecord } from "@prisma/client";
import { z } from "zod";

import type { Database } from "../db/client.js";
import { ConflictError, NotFoundError } from "../errors.js";
import { parseMasterKey } from "../crypto/envelope.js";
import {
  decryptPayload,
  encryptPayload,
  generateDek,
  payloadAad,
  unwrapDek,
  wrapDek,
} from "../crypto/envelope.js";
import { assertModule, validateModuleData, type SyncModule } from "./modules.js";

const DEK_VERSION = 1;

export interface DecryptedRecord {
  module: string;
  revision: number;
  updatedAt: Date;
  data: unknown;
}

export class SyncService {
  constructor(
    private readonly database: Database,
    private readonly masterKeyHex: string,
    private readonly masterKeyVersion: number,
    private readonly oldMasterKeyHex?: string,
    private readonly oldMasterKeyVersion?: number,
  ) {}

  async get(accountId: string, module: SyncModule): Promise<DecryptedRecord | null> {
    const record = await this.database.syncRecord.findUnique({
      where: { accountId_module: { accountId, module } },
    });

    if (!record || record.deleted) return null;

    return this.decryptRecord(record, module);
  }

  async put(input: {
    accountId: string;
    module: SyncModule;
    baseRevision: number;
    data: unknown;
  }): Promise<DecryptedRecord> {
    assertModule(input.module);
    const data = validateModuleData(input.module, input.data);
    const dek = await this.ensureKey(input.accountId);

    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        return await this.database.$transaction(
          async (transaction) => {
            const current = await transaction.syncRecord.findUnique({
              where: {
                accountId_module: { accountId: input.accountId, module: input.module },
              },
            });
            const currentRevision = current?.revision ?? 0n;

            if (BigInt(input.baseRevision) !== currentRevision) {
              const currentData = current
                ? await this.decryptRecord(current, input.module)
                : null;
              throw new ConflictError(currentData);
            }

            const nextRevision = currentRevision + 1n;
            const revisionNumber = Number(nextRevision);
            const aad = payloadAad({
              accountId: input.accountId,
              module: input.module,
              revision: revisionNumber,
              dekVersion: DEK_VERSION,
            });
            const encrypted = encryptPayload(dek, data, aad);

            const saved = await transaction.syncRecord.upsert({
              where: {
                accountId_module: { accountId: input.accountId, module: input.module },
              },
              create: {
                accountId: input.accountId,
                module: input.module,
                revision: nextRevision,
                ciphertext: new Uint8Array(encrypted.ciphertext),
                nonce: new Uint8Array(encrypted.nonce),
                dekVersion: DEK_VERSION,
              },
              update: {
                revision: nextRevision,
                ciphertext: new Uint8Array(encrypted.ciphertext),
                nonce: new Uint8Array(encrypted.nonce),
                dekVersion: DEK_VERSION,
                updatedAt: new Date(),
              },
            });

            return {
              module: input.module,
              revision: Number(saved.revision),
              updatedAt: saved.updatedAt,
              data,
            };
          },
          { isolationLevel: "Serializable" },
        );
      } catch (error) {
        if (isRetryable(error) && attempt < 2) continue;
        if (isUnique(error)) {
          const current = await this.database.syncRecord.findUnique({
            where: {
              accountId_module: { accountId: input.accountId, module: input.module },
            },
          });
          if (current) throw new ConflictError(await this.decryptRecord(current, input.module));
          if (attempt < 2) continue;
        }
        throw error;
      }
    }

    throw new Error("Unreachable");
  }

  async status(accountId: string) {
    const records = await this.database.syncRecord.findMany({
      where: { accountId, deleted: false },
      select: { module: true, revision: true, updatedAt: true },
      orderBy: { module: "asc" },
    });

    return records.map((record) => ({
      module: record.module,
      revision: Number(record.revision),
      updatedAt: record.updatedAt,
    }));
  }

  async deleteAccount(accountId: string): Promise<void> {
    await this.database.syncAccount.delete({ where: { id: accountId } });
  }

  private async decryptRecord(record: SyncRecord, module: SyncModule): Promise<DecryptedRecord> {
    const dek = await this.ensureKey(record.accountId);
    const aad = payloadAad({
      accountId: record.accountId,
      module,
      revision: Number(record.revision),
      dekVersion: record.dekVersion,
    });
    const data = decryptPayload(dek, {
      ciphertext: Buffer.from(record.ciphertext),
      nonce: Buffer.from(record.nonce),
    }, aad);

    return {
      module,
      revision: Number(record.revision),
      updatedAt: record.updatedAt,
      data,
    };
  }

  private keyForVersion(version: number): Buffer {
    if (version === this.masterKeyVersion) {
      return parseMasterKey(this.masterKeyHex);
    }
    if (this.oldMasterKeyHex && version === this.oldMasterKeyVersion) {
      return parseMasterKey(this.oldMasterKeyHex);
    }
    throw new Error("No master key available for stored key version.");
  }

  private async ensureKey(accountId: string): Promise<Buffer> {
    const existing = await this.database.syncAccountKey.findUnique({ where: { accountId } });

    if (existing) {
      return unwrapDek(
        {
          wrappedDek: Buffer.from(existing.wrappedDek),
          wrapNonce: Buffer.from(existing.wrapNonce),
        },
        this.keyForVersion(existing.masterKeyVersion),
        existing.masterKeyVersion,
      );
    }

    const dek = generateDek();
    const wrapped = wrapDek(dek, parseMasterKey(this.masterKeyHex), this.masterKeyVersion);

    try {
      await this.database.syncAccountKey.create({
        data: {
          accountId,
          wrappedDek: new Uint8Array(wrapped.wrappedDek),
          wrapNonce: new Uint8Array(wrapped.wrapNonce),
          masterKeyVersion: this.masterKeyVersion,
        },
      });
      return dek;
    } catch (error) {
      if (isUnique(error)) {
        const raced = await this.database.syncAccountKey.findUniqueOrThrow({
          where: { accountId },
        });
        return unwrapDek(
          {
            wrappedDek: Buffer.from(raced.wrappedDek),
            wrapNonce: Buffer.from(raced.wrapNonce),
          },
          this.keyForVersion(raced.masterKeyVersion),
          raced.masterKeyVersion,
        );
      }
      throw error;
    }
  }
}

function isUnique(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error &&
    (error as { code?: string }).code === "P2002";
}

function isRetryable(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error &&
    (error as { code?: string }).code === "P2034";
}
