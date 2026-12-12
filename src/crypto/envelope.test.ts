import { describe, expect, it } from "vitest";
import {
  decryptPayload,
  encryptPayload,
  generateDek,
  parseMasterKey,
  payloadAad,
  unwrapDek,
  wrapDek,
} from "./envelope.js";

const master = parseMasterKey("a".repeat(64));

describe("envelope encryption", () => {
  it("round-trips a payload with AAD", () => {
    const dek = generateDek();
    const aad = payloadAad({ accountId: "u1", module: "network", revision: 1, dekVersion: 1 });
    const encrypted = encryptPayload(dek, { password: "wifi-secret" }, aad);
    expect(decryptPayload(dek, encrypted, aad)).toEqual({ password: "wifi-secret" });
  });

  it("rejects a changed revision AAD", () => {
    const dek = generateDek();
    const encrypted = encryptPayload(
      dek,
      { password: "wifi-secret" },
      payloadAad({ accountId: "u1", module: "network", revision: 1, dekVersion: 1 }),
    );
    expect(() =>
      decryptPayload(
        dek,
        encrypted,
        payloadAad({ accountId: "u1", module: "network", revision: 2, dekVersion: 1 }),
      ),
    ).toThrow();
  });

  it("wraps and unwraps a DEK", () => {
    const dek = generateDek();
    const wrapped = wrapDek(dek, master, 1);
    expect(unwrapDek(wrapped, master, 1)).toEqual(dek);
  });

  it("rejects a wrong master key", () => {
    const dek = generateDek();
    const wrapped = wrapDek(dek, master, 1);
    expect(() => unwrapDek(wrapped, parseMasterKey("b".repeat(64)), 1)).toThrow();
  });

  it("rejects a tampered payload", () => {
    const dek = generateDek();
    const aad = payloadAad({ accountId: "u1", module: "network", revision: 1, dekVersion: 1 });
    const encrypted = encryptPayload(dek, { a: 1 }, aad);
    encrypted.ciphertext[0] ^= 1;
    expect(() => decryptPayload(dek, encrypted, aad)).toThrow();
  });
});
