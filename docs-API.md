# Sync Server API

Base: `https://sync.example.com`

## Auth

- `Authorization: Bearer <Spark Pass access token>`
- `X-Device-Token: <device token>` for `/v1/sync/*`
- Token client must equal `deepin-sync`

## Modules

`network audio peripherals updater dock launcher background screensaver appearance power screen_edge`

## Device

`POST /v1/devices` → `{deviceId, deviceToken, recoveryCode?}`
Additional devices require `X-Device-Token` or `X-Recovery-Code`.
`GET /v1/devices`
`DELETE /v1/devices/:id`

## Sync

`GET /v1/sync/status`
`GET /v1/sync/:module`
`PUT /v1/sync/:module` → `{module, revision, updatedAt, data}`; stale revision returns 409 with `current`
`DELETE /v1/sync`

## Network payload

`network` uses the GXDE `com.deepin.sync.Config` format. Each connection carries a
Base64-encoded `.nmconnection` file:

```json
{
  "version": "1.0",
  "connections": [
    {
      "type": "wifi",
      "filename": "SparkWiFi.nmconnection",
      "contents": "W2Nvbm5lY3Rpb25dCmlkPVNwYXJrV2lGaQp0eXBlPXdpZmkK..."
    }
  ]
}
```

Only personal Wi‑Fi is accepted in v1: open, WPA‑PSK and WPA3‑SAE. Enterprise
`wpa-eap`, VPN, PPPoE and proxy credentials return `400`.
