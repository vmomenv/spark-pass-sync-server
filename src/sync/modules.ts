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

const MAX_JSON_BYTES = 256 * 1024;
const MAX_NETWORK_CONNECTIONS = 100;

const baseModuleSchema = z
  .object({
    version: z.string().min(1).max(16),
  })
  .passthrough();

const networkConnectionSchema = z
  .object({
    type: z.literal("wifi"),
    filename: z.string().min(1).max(255),
    contents: z.string().min(1),
  })
  .passthrough();

const networkSchema = z
  .object({
    version: z.string().min(1).max(16),
    connections: z.array(networkConnectionSchema).max(MAX_NETWORK_CONNECTIONS),
  })
  .passthrough();

export function assertModule(module: string): asserts module is SyncModule {
  if (!(SYNC_MODULES as readonly string[]).includes(module)) {
    throw new ValidationError("Unknown sync module.");
  }
}

export function validateModuleData(module: SyncModule, data: unknown): unknown {
  if (data === undefined || data === null) {
    throw new ValidationError("Module data is required.");
  }

  const size = Buffer.byteLength(JSON.stringify(data), "utf8");
  if (size > MAX_JSON_BYTES) {
    throw new ValidationError("Module data is too large.");
  }

  if (module === "network") {
    return validateNetwork(data);
  }

  const parsed = baseModuleSchema.safeParse(data);
  if (!parsed.success) {
    throw new ValidationError("Module data must be a JSON object with a version.");
  }

  return parsed.data;
}

function validateNetwork(data: unknown): unknown {
  const parsed = networkSchema.safeParse(data);
  if (!parsed.success) {
    throw new ValidationError(
      "Unsupported network payload. Only personal Wi-Fi connections are supported in v1.",
    );
  }

  for (const connection of parsed.data.connections) {
    if (!connection.filename.endsWith(".nmconnection")) {
      throw new ValidationError("Network connection filename must end with .nmconnection.");
    }

    const contents = decodeBase64(connection.contents);
    assertPersonalWifi(contents);
  }

  return parsed.data;
}

function decodeBase64(value: string): string {
  const compact = value.replace(/\s+/g, "");
  if (compact.length === 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(compact)) {
    throw new ValidationError("Network connection contents must be Base64.");
  }

  const decoded = Buffer.from(compact, "base64");
  if (decoded.length === 0) {
    throw new ValidationError("Network connection contents are empty.");
  }
  return decoded.toString("utf8");
}

function assertPersonalWifi(contents: string): void {
  if (contents.includes("\u0000")) {
    throw new ValidationError("Network connection contents are not text.");
  }

  const forbidden = [
    /^\s*\[vpn\]/m,
    /^\s*\[pppoe\]/m,
    /^\s*\[802-1x\]/m,
    /^\s*key-mgmt\s*=\s*wpa-eap\s*$/mi,
    /^\s*proxy-password(?:-flags)?\s*=/mi,
  ];
  if (forbidden.some((pattern) => pattern.test(contents))) {
    throw new ValidationError(
      "Enterprise Wi-Fi, VPN, PPPoE and proxy credentials are not supported in v1.",
    );
  }

  if (!/^\s*type\s*=\s*wifi\s*$/m.test(contents)) {
    throw new ValidationError("Only Wi-Fi network connections are supported in v1.");
  }

  if (!/^\s*ssid\s*=\s*\S+/m.test(contents)) {
    throw new ValidationError("Wi-Fi connection is missing an SSID.");
  }
}
