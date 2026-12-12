import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const IV_BYTES = 12;
const KEY_BYTES = 32;

export interface EncryptedPayload {
  ciphertext: Buffer;
  nonce: Buffer;
}

export interface WrappedDek {
  wrappedDek: Buffer;
  wrapNonce: Buffer;
}

export function parseMasterKey(hex: string): Buffer {
  const key = Buffer.from(hex, "hex");
  if (key.length !== KEY_BYTES) {
    throw new Error("Master key must be 32 bytes (64 hex characters).");
  }
  return key;
}

export function generateDek(): Buffer {
  return randomBytes(KEY_BYTES);
}

function encrypt(key: Buffer, plaintext: Buffer, aad: string): EncryptedPayload {
  const nonce = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key, nonce);
  cipher.setAAD(Buffer.from(aad, "utf8"));
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return { ciphertext: Buffer.concat([ciphertext, tag]), nonce };
}

function decrypt(key: Buffer, payload: EncryptedPayload, aad: string): Buffer {
  if (payload.ciphertext.length <= 16) {
    throw new Error("Invalid ciphertext.");
  }
  const ciphertext = payload.ciphertext.subarray(0, -16);
  const tag = payload.ciphertext.subarray(-16);
  const decipher = createDecipheriv("aes-256-gcm", key, payload.nonce);
  decipher.setAAD(Buffer.from(aad, "utf8"));
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

export function wrapDek(dek: Buffer, masterKey: Buffer, masterKeyVersion: number): WrappedDek {
  const aad = `wrap:${masterKeyVersion}`;
  const result = encrypt(masterKey, dek, aad);
  return { wrappedDek: result.ciphertext, wrapNonce: result.nonce };
}

export function unwrapDek(
  wrapped: WrappedDek,
  masterKey: Buffer,
  masterKeyVersion: number,
): Buffer {
  const aad = `wrap:${masterKeyVersion}`;
  return decrypt(
    masterKey,
    { ciphertext: wrapped.wrappedDek, nonce: wrapped.wrapNonce },
    aad,
  );
}

export function payloadAad(input: {
  accountId: string;
  module: string;
  revision: number;
  dekVersion: number;
}): string {
  return `${input.accountId}\n${input.module}\n${input.revision}\n${input.dekVersion}`;
}

export function encryptPayload(dek: Buffer, data: unknown, aad: string): EncryptedPayload {
  return encrypt(dek, Buffer.from(JSON.stringify(data), "utf8"), aad);
}

export function decryptPayload<T>(dek: Buffer, payload: EncryptedPayload, aad: string): T {
  return JSON.parse(decrypt(dek, payload, aad).toString("utf8")) as T;
}
