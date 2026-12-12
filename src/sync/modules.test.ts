import { describe, expect, it } from "vitest";

import { validateModuleData } from "./modules.js";

const appearance = {
  version: "1.0",
  font_size: 9,
  gtk: "deepin-dark",
  icon: "deepin",
  cursor: "deepin",
  font_standard: "Noto Sans CJK TC",
  font_monospace: "Noto Mono",
};

function connectionFile(input: {
  type?: string;
  keyMgmt?: string;
  extra?: string;
}): string {
  const lines = [
    "[connection]",
    "id=Home",
    `type=${input.type ?? "wifi"}`,
    "",
    "[wifi]",
    "mode=infrastructure",
    "ssid=Home",
    "",
  ];
  if (input.keyMgmt) {
    lines.push("[wifi-security]", `key-mgmt=${input.keyMgmt}`, "psk=secret123", "");
  }
  if (input.extra) lines.push(input.extra);
  return Buffer.from(lines.join("\n")).toString("base64");
}

function network(contents: string, type = "wifi") {
  return {
    version: "1.0",
    connections: [{ type, filename: "Home.nmconnection", contents }],
  };
}

describe("validateModuleData", () => {
  it("accepts a real DDE appearance payload", () => {
    expect(validateModuleData("appearance", appearance)).toEqual(appearance);
  });

  it("accepts personal WPA-PSK Wi-Fi", () => {
    expect(
      validateModuleData("network", network(connectionFile({ keyMgmt: "wpa-psk" }))),
    ).toBeTruthy();
  });

  it("accepts WPA3 SAE and open Wi-Fi", () => {
    expect(
      validateModuleData("network", network(connectionFile({ keyMgmt: "sae" }))),
    ).toBeTruthy();
    expect(validateModuleData("network", network(connectionFile({})))).toBeTruthy();
  });

  it("rejects enterprise Wi-Fi", () => {
    expect(() =>
      validateModuleData("network", network(connectionFile({ keyMgmt: "wpa-eap" }))),
    ).toThrow();
    expect(() =>
      validateModuleData(
        "network",
        network(connectionFile({ keyMgmt: "wpa-psk", extra: "[802-1x]\nidentity=me" })),
      ),
    ).toThrow();
  });

  it("rejects VPN and PPPoE connections", () => {
    expect(() =>
      validateModuleData("network", network(connectionFile({ type: "vpn" }))),
    ).toThrow();
    expect(() =>
      validateModuleData(
        "network",
        network(connectionFile({ keyMgmt: "wpa-psk", extra: "[pppoe]\npassword=x" })),
      ),
    ).toThrow();
  });

  it("rejects proxy credentials", () => {
    expect(() =>
      validateModuleData(
        "network",
        network(connectionFile({ keyMgmt: "wpa-psk", extra: "[proxy]\nproxy-password=x" })),
      ),
    ).toThrow();
  });

  it("rejects non-Base64 contents", () => {
    expect(() => validateModuleData("network", network("not base64!"))).toThrow();
  });

  it("rejects data without a version", () => {
    expect(() => validateModuleData("appearance", { theme: "dark" })).toThrow();
  });
});
