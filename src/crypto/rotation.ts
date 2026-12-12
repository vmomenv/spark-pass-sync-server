import type { Database } from "../db/client.js";
import { parseMasterKey, unwrapDek, wrapDek } from "./envelope.js";

export async function rotateMasterKeys(input: {
  database: Database;
  oldKeyHex: string;
  newKeyHex: string;
  newKeyVersion: number;
}): Promise<number> {
  const oldKey = parseMasterKey(input.oldKeyHex);
  const newKey = parseMasterKey(input.newKeyHex);
  const keys = await input.database.syncAccountKey.findMany();
  let rotated = 0;

  for (const key of keys) {
    const dek = unwrapDek(
      {
        wrappedDek: Buffer.from(key.wrappedDek),
        wrapNonce: Buffer.from(key.wrapNonce),
      },
      oldKey,
      key.masterKeyVersion,
    );
    const wrapped = wrapDek(dek, newKey, input.newKeyVersion);

    await input.database.syncAccountKey.update({
      where: { accountId: key.accountId },
      data: {
        wrappedDek: new Uint8Array(wrapped.wrappedDek),
        wrapNonce: new Uint8Array(wrapped.wrapNonce),
        masterKeyVersion: input.newKeyVersion,
      },
    });
    rotated += 1;
  }

  return rotated;
}
