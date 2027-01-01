# Tuya Local Thermostat

[![certified-by-homebridge](https://img.shields.io/endpoint?url=https://raw.githubusercontent.com/homebridge/plugins/latest/assets/badges/homebridge-tuya-local-thermostat.json&style=flat)](https://github.com/homebridge/plugins/wiki/Certified-by-Homebridge)

A Homebridge plugin for **local LAN control** of Tuya floor-heating thermostats (category `wk`, protocol `3.5`). It speaks directly to the thermostat over TCP port `6668` — no Tuya Cloud, no developer account, and no subscription.

## Relationship to other Tuya plugins

This plugin is an **independent implementation**, not a fork or copy of another Homebridge plugin.

It is intended as a **local, cloud-free replacement for cloud-dependent Tuya thermostat plugins**, such as `@homebridge-plugins/homebridge-tuya` (Tuya Cloud). It provides the same core thermostat control in Apple Home — power on/off, target temperature, current temperature, manual mode, and the device schedule mode — but without Tuya Open API credentials, Tuya Cloud, a developer account, or a cloud subscription.

Control is performed directly over the local network using Tuya protocol `3.5` on TCP port `6668`.

## Features

- Turn heating on/off (`DP 1`).
- Set the target temperature with 0.5 °C steps (`DP 16`).
- Read the current room temperature (`DP 24`).
- HomeKit thermostat modes:
  - `Off` — heating is off.
  - `Heat` — manual mode (`DP 2 = manual`).
  - `Auto` — the thermostat's built-in schedule (`DP 2 = auto`), when `scheduleMode` is enabled.
- Heating activity indicator from the valve state (`DP 36`: `open`/`close`).
- Periodic polling with automatic reconnection.
- Preserves the accessory UUID generated from the Tuya `deviceId`, so existing HomeKit accessories, rooms, and automations can survive migration from other Tuya plugins.

## Tested hardware

- Tuya wall-mounted underfloor heating thermostat
- Product ID: `l26ggao46s756sno`
- Category: `wk`
- Model: `mowa`
- Protocol: `3.5`

Other Tuya thermostats using the same data-point layout may work too, but only this model has been tested.

## Requirements

- Homebridge `1.8+` or `2.x`
- Node.js `20.19+`, `22.12+`, or `24+`
- A Tuya thermostat that is reachable on the local network and its `deviceId` + `localKey`

## Installation

### From npm (when published)

```sh
npm install -g homebridge-tuya-local-thermostat
```

Or install it from the Homebridge UI plugin search.

### From GitHub (manual)

Inside the Homebridge storage directory:

```sh
npm install --save git+https://github.com/MaksymBilenko/TuyaLocalThermostat.git
```

Or, with Homebridge in Docker, run the same command inside the container (the storage directory is `/homebridge`):

```sh
podman exec homebridge npm install --save git+https://github.com/MaksymBilenko/TuyaLocalThermostat.git
```

Restart Homebridge after installing.

## Configuration

Add a platform block to Homebridge `config.json`. **Never commit real local keys to a public repository.**

```json
{
  "platform": "TuyaLocalThermostat",
  "name": "Tuya Local Thermostat",
  "devices": [
    {
      "name": "Bathroom floor",
      "id": "<tuya-device-id>",
      "localKey": "<16-character-local-key>",
      "ip": "192.168.1.50",
      "version": "3.5",
      "pollInterval": 15,
      "minTemp": 5,
      "maxTemp": 35,
      "scheduleMode": true
    }
  ]
}
```

### Options

| Option | Required | Default | Description |
| --- | --- | --- | --- |
| `name` | no | `Tuya Thermostat <last 4 chars of id>` | HomeKit accessory name |
| `id` | yes | — | Tuya device ID (also called virtual ID in the Tuya app) |
| `localKey` | yes | — | Tuya local key, exactly 16 characters |
| `ip` | yes | — | Local IP address of the thermostat |
| `version` | no | `3.5` | Local Tuya protocol version (`3.1`–`3.5`; tested with `3.5`) |
| `pollInterval` | no | `15` | Poll interval in seconds, minimum `5` |
| `minTemp` | no | `5` | Minimum target temperature in °C |
| `maxTemp` | no | `35` | Maximum target temperature in °C |
| `scheduleMode` | no | `true` | Expose `Auto` mode (the device's built-in schedule) |

## Data points

Verified on a Tuya `mowa` / `l26ggao46s756sno` thermostat:

| DP | Type | Meaning |
| --- | --- | --- |
| `1` | boolean | Power / heating on or off |
| `2` | string | `manual` or `auto` (device schedule) |
| `16` | integer | Target temperature × 10 (for example `335` = 33.5 °C) |
| `24` | integer | Current air temperature × 10 |
| `36` | string | Valve state: `open` or `close` |
| `101` | integer | Floor / external sensor temperature × 10 |
| `102` | string | Sensor selection (`AL` = both sensors) |
| `103` | integer | Hysteresis |
| `104` | integer | Overheat limit × 10 |
| `26` | integer | Minimum target temperature × 10 |
| `19` | integer | Maximum target temperature × 10 |
| `27` | integer | Temperature calibration |
| `40` | boolean | Child lock |

## Schedule support

This thermostat does not expose a writable schedule data point over the local protocol that could be found. Therefore the plugin can:

- switch the device's existing built-in schedule on and off through HomeKit `Auto` mode;
- rely on Apple Home automations for fully local time-based schedules.

## Security and reliability

- `localKey` is a device secret. Keep `config.json` on the Homebridge host only.
- The plugin does not contact Tuya Cloud and does not require internet access.
- Pin thermostat IP addresses in DHCP so they do not change after a reboot.
- The plugin logs connection errors without printing local keys.

## Troubleshooting

- **`No Response` in Apple Home** — verify the thermostat is reachable from the Homebridge host on TCP port `6668` and that the configured IP and local key are correct.
- **`localKey must be 16 characters`** — the key in `config.json` is incomplete or was copied incorrectly.
- **Changes do not appear immediately** — state is polled every `pollInterval` seconds; the next poll reconciles the state.
- **Accessory missing after renaming** — the accessory UUID is derived from the Tuya `deviceId`, not from its display name or IP.

## Development

```sh
npm install
# syntax checks
node --check index.js
node --check lib/TuyaLocalThermostatPlatform.js
node --check lib/TuyaThermostatAccessory.js
node --check lib/TuyaThermostatDevice.js
```

## Disclaimer

This is an unofficial community plugin. It is not affiliated with or endorsed by Tuya or Homebridge.

## License

MIT
