# The gots CLI

The gots CLI lets Gots talk to Claude Code on your own computer, without installing Hermes. You chat with it from your phone, approve what it wants to do, run coding sessions in their own git worktrees, and set routines that keep running while the app is closed.

It's newer than the Hermes plugin and does less. If you want Research, Canvas, Meetings, Rooms or calls, use [Hermes](quick-start.md). If you already use Claude Code and want to reach it from your phone, the CLI is the quicker start.

## On a Mac with the Gots app

The Mac app can do all of this for you. Open Gots and choose **Use this Mac** on the first screen, or later in **Settings › Hosts › This Mac**. It installs the CLI, keeps it running in the background, links it, and updates it whenever the app updates. You need only Claude Code, signed in. The app downloads its own copy of Node the first time.

It also puts its own `gots` on your `PATH`, so running `gots` in a terminal uses the app's copy. If you installed the CLI in a terminal before, the app shows **Gots CLI · Manually installed · Click here to migrate** instead: press it and confirm, and the app removes the old npm or `install.sh` package, keeps your `~/.gots` data, and replaces the `gots` entry where it sits. A checkout or `npx` copy stays on disk. If the migration is interrupted, it picks up from its last done step the next time Gots opens.

If Tailscale is on your Mac, leave **Reach it from your phone** on: the app turns on Tailscale Serve at port 8443 so your phone reaches these bots too. Without it, they work on this Mac only.

If your device already syncs with a host, this Mac joins it. If not, this Mac becomes the sync server. **This Mac** in Settings then starts, stops and restarts it, and adds project folders.

The rest of this page is for a terminal install, on Linux or on a Mac without the app.

## What you need

- **A Mac or Linux computer that stays on.** Windows isn't supported yet.
- **Node.js 22.12 or newer, and git.** [Get Node.js](https://nodejs.org/en/download) if `node --version` says something older.
- **Claude Code, signed in.** Run `claude` once in a terminal and sign in.
- **A way to reach the computer over HTTPS**, such as [Tailscale](https://tailscale.com). [Reach your host from anywhere](reach-your-host.md) explains the choices.

## Install

Paste this into a terminal:

```bash
curl -fsSL https://raw.githubusercontent.com/thehaseebahmed/hermesgots/main/cli/install.sh | bash
```

It checks Node, npm and git, installs `gots`, and prints what to do next. You can run it again at any time, and it installs over what is there.

If npm says it can't write to its global folder, the script tells you how to point npm at a folder in your home directory. It never uses `sudo`.

## Set up

1. **Put it on HTTPS.** The service only listens on your own computer, at port 8765, so something has to carry your phone's requests to it. With Tailscale, a spare port leaves the rest of your machine alone:

   ```bash
   tailscale serve --bg --https=8443 http://127.0.0.1:8765
   ```

2. **Link it**, with the address your phone reaches:

   ```bash
   gots link --url https://my-machine.my-tailnet.ts.net:8443
   ```

   It prints a QR code. Scan it in Gots, or enter the address and key it shows. The code holds your key, so treat it like a password.

   Add `--name "Sam"` to call the bot that name, and `--name codex="Codes"` to name another bot the same link adds, if Codex is installed too. The app shows that name everywhere, and you can rename the bot later on its own page.

3. **Keep it running in the background:**

   ```bash
   gots service install
   ```

   On Linux, the service stops when you log out unless you run `sudo loginctl enable-linger "$USER"` once.

4. **Let it reach your projects.** The app can only open folders you add on the computer:

   ```bash
   gots project add ~/code/my-app
   ```

Then send your first message.

## Everyday commands

| Command | What it does |
| --- | --- |
| `gots --version` | The version and its commit, when it was built, and where it was installed from |
| `gots update` | Installs the newest version and restarts the service |
| `gots status` | The address, whether the service answers, the agents, live runs and the next routine |
| `gots doctor` | Checks Node, Claude Code, git, file permissions and HTTPS |
| `gots logs` | The service's recent requests, then new ones as they come in |
| `gots project add`, `list`, `remove` | The folders the app can reach |
| `gots service start`, `stop`, `status`, `uninstall` | The background service |
| `gots key rotate` | New keys for every bot; linked devices link again |

## What works

- Chat with streaming replies, Stop, steering, queued messages and a model picker for each message
- A name of your own for the bot, given with `gots link --name` and changed later on the bot's page, beside its picture
- Approvals, Claude's questions, and its to-do list
- Helper cards: when Claude sets a subagent to work, it shows as a card in the chat that moves as it works, and opens to what the helper did
- [Code](code.md) sessions in git worktrees, in plan, accept-edits or auto mode, with safe closing
- Projects, for the folders you added with `gots project add`
- [Routines](routines.md): run history, edit, pause, resume and run now, with each run's answer as a message in the bot's main chat
- Your Claude Code skills, listed in Skills and the `/` menu, read-only
- Photos and files: what you attach is saved on the computer for Claude to open, and a file Claude names opens in the app, from your project folders, its worktrees and what you attached
- The User and Memory tiles on the bot's profile, each a CLAUDE.md. **User** is Claude Code's own `~/.claude/CLAUDE.md`, which every Claude Code session on the computer reads, the terminal's too. **Memory** is the bot's own, `~/.gots/profiles/<bot>/CLAUDE.md`, added to every chat, coding session and routine that bot runs. Claude Code has no soul file, so there is no Soul tile.
- Read status and drafts, kept in step across your devices
- [Notifications](notifications.md) when a reply lands, a run waits for your approval or answer, a plan is ready, or a run or routine fails. They come through the browser, through Google (once you sign in to an [account](account.md)) or through ntfy, and Mute works for a bot and for a thread. They open the app: the **Allow once** and **Deny** buttons and the reply box in the notification aren't there yet.

## Not there yet

These work on a Hermes host but not yet on the CLI:

- **Answering from a notification.** Notifications arrive, but approving, denying or replying is done in the app.
- **Pages with their own files.** An HTML page Claude names opens without the pictures and styles it loads from beside it.
- **Codex.** If Codex is installed, `gots link` adds a Codex bot, but it can't run yet, so every message to it fails.
- **Research, Canvas, Meetings and Shelf.** They say to update the Gots plugin, which doesn't apply here. Rooms and Marketplace stay empty.
- **The thinking level.** The composer has no thinking chip; the model picker works.
- **Projects on GitHub.** No to-dos lane, pull request status or Merge on sessions.
- **Calls and dictation on the host.** Read aloud works, in the computer's own voice.
- **The plugin version.** The host's page always says an update is available. Use `gots update` and ignore it.
- **Windows.**

## Remove it

```bash
gots service uninstall
npm uninstall -g @hermesgots/cli
```

Your settings and history stay in `~/.gots`. Delete that folder too if you want them gone.

If the Mac app set it up, `gots service uninstall` is enough: the app keeps its own copy in `~/Library/Application Support/dev.hermesgots`, and puts the service back if you choose **Use this Mac** again.