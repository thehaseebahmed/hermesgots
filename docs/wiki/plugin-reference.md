# Plugin reference

The Gots plugin adds web addresses, called **routes**, to your Hermes host. The app uses them, and your own scripts can too. This page lists what's there. [ROUTES.md](../../plugin/ROUTES.md) has the exact details of each.

## Try one

On the host, with the key that `hermes gots link` printed:

```bash
curl -H "Authorization: Bearer YOUR_KEY" \
  http://localhost:8642/api/plugins/gots/info
```

It answers with the plugin's version and a list of the features this host offers. Always check that list first: a feature that isn't in it won't work on that host.

## The basics

- Every route starts with `/api/plugins/gots/`.
- Every request needs your key, as in the example. The exceptions are links that carry their own one-time code, such as the buttons in a notification.
- For a bot other than the default one, put `p/` and its name in between: `/api/plugins/gots/p/scout/info`. Use that bot's own key.
- Answers are JSON. An error has a short sentence that says what went wrong.

> [!WARNING]
> These routes are made for the app and can change with any version. If you build on them, pin a plugin version.

## What's there

### Bots and settings

| Route | What it's for |
| --- | --- |
| `info` | Version and features |
| `profiles` | The host's bots: list, make, rename, delete |
| `profile-files` | A bot's Soul, User and Memory |
| `model`, `fallbacks`, `model-timeout`, `delegation` | Which models it uses, and for what |
| `llm-providers`, `usage` | Provider keys, and how much of a plan is left |
| `config/…` | Advanced settings |
| `skills`, `mcp`, `market` | What it can use, and adding more |
| `peers`, `external-agents`, `mcp-bridge`, `agents` | Talking to other agents |
| `automations` | Steps the host runs by hand or on a timer |
| `speed-tests` | How fast a model answers |

### Chats

| Route | What it's for |
| --- | --- |
| `chats`, `reads`, `batch` | The chat list, what's been read, and archiving or deleting several |
| `sessions/…` | One conversation: its context, to-dos, files, queue, sub-agents and work |
| `runs/…` | What's running now, and answering its questions and approvals |
| `rooms` | Chats with several bots |
| `search` | Words inside chats |
| `media` | Files a bot refers to |
| `events` | A live signal that something changed |

### Places

| Route | What it's for |
| --- | --- |
| `projects`, `github`, `prs`, `closes` | Code projects, repositories and pull requests |
| `research` | Research jobs, from the brief to the result |
| `canvases`, `gallery` | Canvases, their versions and data, and ready-made ones |
| `cron/runs`, `cron/jobs` | Routines and their history |
| `meetings` | Recordings and their notes |
| `shelf` | Saved things |

### Voice

| Route | What it's for |
| --- | --- |
| `dictation`, `dictations`, `takes`, `stt` | Speech to text, its history and its settings |
| `speak`, `speech` | Reading aloud |
| `continuous-talk` | Calls |

### Devices

| Route | What it's for |
| --- | --- |
| `sync/…` | The bot list and settings your devices share. Default bot only. |
| `push` | Notifications |
| `account` | The optional sign-in |
| `browser`, `browse`, `webbridge` | The bot's own browser, and your Chrome |
| `phone` | A paired Android phone |
| `vault` | Unlocking Hermes's password store for a bot |

### Not used by the app today

| Route | What it's for |
| --- | --- |
| `projects/…/afk`, `afk`, `projects/…/tasks` | Working through a project's GitHub issues while you're away |
| `charm`, `talk` | Gots Charm, a hardware gadget that was dropped |

## Settings the plugin reads

Set one on the host with `hermes config set NAME value`, then restart the gateway. For a bot other than the default one, start with `hermes -p` and its name. All are optional.

| Name | What it's for |
| --- | --- |
| `GITHUB_TOKEN` or `GH_TOKEN` | GitHub, if you don't use `gh auth login` |
| `NTFY_SERVER_URL`, `NTFY_TOKEN` | [Notifications through ntfy](notifications.md#set-up-ntfy) |
| `OPENALEX_API_KEY` | [Literature reviews](research.md#what-the-host-needs), when the free limit runs out |
| `GOTS_SENTRY_DSN` | Sending the plugin's crash reports to a Sentry project of your own |

## Limits worth knowing

- Hermes keeps the newest 1,000 routine runs, across all routines.
- After a gateway restart, messages waiting in a queue for a bot other than the default one start again when the app next talks to that bot.
- One synced document can hold 1 MB.
