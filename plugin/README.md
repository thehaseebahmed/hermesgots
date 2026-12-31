# Gots plugin for Hermes

This plugin connects [Hermes Agent](https://hermesagent.com) to the [Gots](../README.md) app. It runs on your own computer, next to your bots, and keeps their work going while the app is closed.

## Install

You need Hermes 0.22.5 or newer.

```bash
hermes plugins install thehaseebahmed/hermesgots/plugin --enable
hermes gots link
hermes gateway restart
```

The second command turns on the connection the app uses, and prints an address, a key and a QR code. Enter them in Gots.

> **Treat the key and the QR code like a password.** They give full use of your bots.

Run this once, on Hermes's default profile. Every other profile on the host shows up in Gots by itself. The [Quick start](../docs/wiki/quick-start.md) explains each step, and [Reach your host](../docs/wiki/reach-your-host.md) covers using it from a phone.

## Commands

| Command | What it does |
| --- | --- |
| `hermes gots link` | Links this host. It asks for the address your phone uses. |
| `hermes gots link --url ADDRESS` | The same, without asking for the address |
| `hermes gots link --origin SITE` | Also accepts a Gots web app on another site. Can be repeated. |
| `hermes gots link --yes` | Accepts every default |
| `hermes gots status` | Shows the saved address and the host's profiles |
| `hermes plugins update gots` | Updates the plugin. Restart the gateway after. |
| `hermes plugins remove gots` | Removes it. Your bots stay. |

## What linking changes

- In the `.env` file in `~/.hermes`, it adds what's missing: `API_SERVER_ENABLED`, `API_SERVER_KEY` and `API_SERVER_CORS_ORIGINS`, the list of websites that may connect.
- In `~/.hermes/config.yaml`, it lets routines send their answers to Gots.
- It turns the plugin on for the host's other profiles. One that lists `gots` under `plugins.disabled` is left alone.

The plugin keeps its own data in `~/.hermes/plugin-data/gots/`, so an update never touches it.

## More

- [Plugin reference](../docs/wiki/plugin-reference.md): the addresses it answers, and the settings it reads.
- [Plugin tools](../docs/wiki/plugin-tools.md): the tools a bot gets.
- [ROUTES.md](ROUTES.md): exactly how each one behaves, for people changing the plugin.
- [Troubleshooting](../docs/wiki/troubleshooting.md)
