import { z } from "zod";

import { ValidationError } from "../errors.js";

export const SYNC_MODULES = [
  "network",
  "audio",
  "peripherals",
  "updater",
  "dock",
  "launcher",
  "background",
  "screensaver",
  "appearance",
  "power",
  "screen_edge",
] as const;

export type SyncModule = (typeof SYNC_MODULES)[number];

const wifiConnectionSchema = z.object({
  ssid: z.string().min(1).max(64),
  security: z.enum(["wpa-psk", "wpa2-psk", "wpa3-sae"]),
  password: z.string().min(8).max(128),
  hidden: z.boolean().optional(),
  autoconnect: z.boolean().optional(),
  priority: z.number().int().min(-999).max(999).optional(),
});

const networkSchema = z
  .object({
    connections: z.array(wifiConnectionSchema).max(100),
  })
  .strict();

const MAX_JSON_BYTES = 256 * 1024;

export function assertModule(module: string): asserts module is SyncModule {
  if (!(SYNC_MODULES as readonly string[]).includes(module)) {
    throw new ValidationError("Unknown sync module.");
  }
}

export function validateModuleData(module: SyncModule, data: unknown): unknown {
  if (module === "network") {
    const parsed = networkSchema.safeParse(data);
    if (!parsed.success) {
      throw new ValidationError(
        "Unsupported network payload. Only personal WPA/WPA2/WPA3 Wi-Fi is supported in v1.",
      );
    }
    return parsed.data;
  }

  if (data === undefined || data === null) {
    throw new ValidationError("Module data is required.");
  }

  const size = Buffer.byteLength(JSON.stringify(data), "utf8");
  if (size > MAX_JSON_BYTES) {
    throw new ValidationError("Module data is too large.");
  }

  return data;
}
