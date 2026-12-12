import "dotenv/config";

import { loadConfig } from "../src/config/env.js";
import { rotateMasterKeys } from "../src/crypto/rotation.js";
import { createDatabaseClient } from "../src/db/client.js";

const oldKey = process.env.SYNC_OLD_MASTER_KEY;
const oldVersion = Number(process.env.SYNC_OLD_MASTER_KEY_VERSION ?? "1");
const newVersion = Number(process.env.SYNC_NEW_MASTER_KEY_VERSION ?? "2");

if (!oldKey) {
  throw new Error("SYNC_OLD_MASTER_KEY is required.");
}

const config = loadConfig();
const database = createDatabaseClient();

try {
  const count = await rotateMasterKeys({
    database,
    oldKeyHex: oldKey,
    newKeyHex: config.SYNC_MASTER_KEY,
    newKeyVersion: newVersion,
  });
  console.log(JSON.stringify({ status: "rotated", accounts: count, oldVersion, newVersion }));
} finally {
  await database.$disconnect();
}
