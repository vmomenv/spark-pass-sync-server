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

Only personal WPA/WPA2/WPA3 Wi‑Fi is accepted in v1:

```json
{
  "connections": [
    {
      "ssid": "SparkWiFi",
      "security": "wpa2-psk",
      "password": "secret",
      "hidden": false,
      "autoconnect": true,
      "priority": 0
    }
  ]
}
```

Unsupported enterprise/VPN/PPPoE/proxy secrets return `400`.
