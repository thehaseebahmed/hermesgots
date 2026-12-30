# Where things live

A map of this repository.

## The code

| Folder | What's in it |
| --- | --- |
| `app/` | **The app:** web, Android and Mac. Start here. |
| `app/android/` | The Android side: the Bubble, widgets, notifications |
| `app/src-tauri/` | The Mac side |
| `app/netlify/` | The account and sharing functions |
| `app/scripts/` | Tests, build scripts and the pretend host |
| `cli/` | The [gots CLI](gots-cli.md) |
| `plugin/` | The Gots plugin that runs inside Hermes. Python. |
| `website/` | hermesgots.dev, and the online copy of this wiki |
| `bench/` | Speed and quality measurements for dictation and canvases |
| `.github/` | Automatic tests, builds and releases |

## The writing

| Where | What it is | Who it's for |
| --- | --- | --- |
| `docs/wiki/` | This wiki | Everyone |
| `app/DESIGN.md` | How the app looks and moves, and why | Anyone changing a screen |
| `app/docs/specs/` | One file per screen, with every state it has. The tests read these. | Anyone changing that screen |
| `docs/adr/` | Decisions, one per file: what was chosen and why. Old ones stay, even when replaced. | Anyone asking "why is it like this?" |
| `GLOSSARY.md` | The exact words the code uses | Contributors |
| `AGENTS.md`, `docs/agents/`, `.agents/skills/` | Instructions for AI coding agents, one area per file. Detailed, and useful to people too. | AI agents and contributors |
| `plugin/ROUTES.md` | Exactly how the plugin behaves, address by address | Anyone changing the plugin |
| `fixes.md`, `migrations/` | Known problems, and work still to move from the app to the plugin | Contributors |

## How a message travels

1. You press Send. The app calls Hermes on your host, with your key.
2. Hermes runs the bot, and streams back what it does.
3. The plugin sits next to Hermes. It answers what Hermes alone can't, such as "which chats are there?" or "which routines failed?".
4. If you close the app, nothing stops. The plugin notices when the bot is done, and notifies your phone.

That leads to the one rule that shapes most of the code: **work that has to finish belongs in the plugin, never in the app.** The app only shows and controls it.

The app keeps a copy of what it has seen in the browser's own database, so it opens fast and can show old chats without a connection.
