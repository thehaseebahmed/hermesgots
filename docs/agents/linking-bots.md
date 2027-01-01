# Linking bots

How a bot is installed, linked and brought online.

A path that starts with `app/`, `plugin/`, `cli/`, `bench/`, `website/`, `docs/` or `.github/` is from the repository root; any other is relative to `app/`. The root
`AGENTS.md` is where a run starts; this file is read when its map names it.

A host links itself instead of a code being typed in. On the host's default profile,
`hermes gots link` configures the profile's `.env`, saves the host's address and prints a
`gots://link?url=…&key=…` deep link and terminal QR code; the phone camera opens the app and links
that host. The first host a device links becomes its sync server, and every later host joins the
same sync group as a bot host. The old `<code> --site <url>` link is refused, and no profile home
gets a registry link any more (ADR 0281).

**Where it starts:** setup's link step on a device that holds nothing yet
(`app/src/components/setup/setup.tsx`, steps `welcome`, `link`, `meet`, ending with
`setupDone`), the Hosts page's **Link a host** row
(`app/src/screens/settings-place.tsx`), the New bot sheet's **Link a host** panel when it has
no linked host or through its **Link another host** button
(`app/src/screens/new-bot-sheet.tsx`), and a `gots://link` arrival. In the Mac app, first run's
**Use this Mac** step and the Hosts page's **This Mac** group install, link and start the gots CLI on
that Mac and run the same link with the address and key it answers (ADR 0345, `docs/agents/desktop.md`). The link step shows
**Host address** and **Sign in with Hermes** inline (`LinkHostForm` in
`app/src/components/link-host-form.tsx`), and behind **Sign in with API key instead** (shown after five taps on the disabled **Sign in with Hermes** button) the
`hermes gots link` command and the **API key** field, which runs the same link flow as the QR deep
link; no sheet stands in front of them, and the whole `gots://link` address pasted in either field
fills both. A `gots://link` arrival is handled in `app/src/App.tsx` beside
the canvas link, and Android's manifest declares the `gots`/`link` intent filter. Settings has a
**Hosts** page listing every linked host and its bots, marking the host that matches the stored sync
server with a **Sync server** badge, and holding **Forget this device**.

**The host command.** `hermes gots link` runs `_cmd_link_host` in `plugin/link.py` and refuses a
named profile with `Only the default profile links to Gots.` (exit 2), leaving it untouched.

- It asks for the address the phone reaches this Hermes host at (`--url` sets it without asking;
  the default is the saved URL, else Hermes's dashboard public URL, else
  `http://<hostname>:<API_SERVER_PORT>`), validates it as an http(s) address and saves it in
  `$HERMES_HOME/plugin-data/gots/link.json` (0600).
- Through `plugin/host_env.py` it writes the missing `.env` lines: `API_SERVER_ENABLED=true`, a
  64-character `API_SERVER_KEY` (`openssl rand -hex 32`) when none is held, and
  `API_SERVER_CORS_ORIGINS` with `https://app.hermesgots.dev`, `https://localhost` and `tauri://localhost` (the Mac app) plus every
  repeatable `--origin` value; `--yes` accepts the defaults. It turns `platforms.gots.enabled` on
  in the profile's `config.yaml`, then prints the gateway restart hint and warns about a plain
  `http://` address outside loopback.
- It prints the `gots://link?url=…&key=…` deep link and a terminal QR code through the `qrcode`
  module, or `Address:` and `Key:` lines when `qrcode` is absent. The deep link carries the host's
  API key, so the QR code is a credential like a password. The no-code path never calls the
  registry.
- It then arms every profile this host serves with Gots, as the gateway's own startup does
  (`plugin/propagate.py`, ADR 0289): the plugin linked to `default`'s, `gots` in that profile's
  `plugins.enabled`, `platforms.gots.enabled` and `GOTS_HOME_CHANNEL`. A profile that lists `gots`
  in `plugins.disabled` is left alone, and the profiles it armed are printed above the restart
  hint, which is what loads them.
- On Hermes 1.0 or newer it then looks at the host's Hermes sign-in (`plugin/link_sign_in.py`, ADR 0364).
  With no password set it asks to set one, default Yes, or No where another login exists, and runs
  `hermes webapp password`, so Gots never reads the password. With a sign-in and the Webapp off or
  loopback-only it asks, default No, to run `hermes webapp`, which opens the Webapp to the network and
  restarts the gateway. `--yes` and a run without a terminal ask nothing and print the commands; inside
  the gateway it never offers the restart. Nothing here can fail a link that already worked.

New bot rows from creation, discovery or later host links reserve an unused drawn coin type against all device profiles (including hidden and legacy fallback faces), inside the same database transaction. The face is synced with the row. Pulling a known face never reallocates it; the first link leaves the initial onboarding choice available. Concurrent creations across devices use each device's observed synced roster; a local reservation does not impose a new server-side global lock.

**Linking with a Hermes sign-in** (ADR 0364, ADR 0365; routes in `plugin/ROUTES.md`). Nobody runs
`hermes gots link` for it: `_wire_api_server` adds `APP_ORIGINS` to the running API server's allowed
origins without writing configuration, and the first traded code saves the address and turns the Gots
platform on. **Sign in with Hermes** on `LinkHostForm` asks the typed host `GET signin/webapp`, keeps
one pending sign-in on the device for 15 minutes (`app/src/lib/hermes-sign-in.ts`), and opens Hermes'
login page at once, in this tab on the web and in the system browser from the apps. The plugin's page
on the Webapp sends a one-use code back to `/link/return`, or to `gots://link` for the Android, Mac
and Windows apps, with no press where ADR 0365 allows. The app takes only a return whose `state` it
kept, asks first when the host names another address than the one typed (ports count), and trades the
code at the typed address for the API key. From there it is the link below. The device holds the same
key a QR code gives, so ending its access means changing the key. A Gots CLI host has no Hermes
sign-in, and a Nous-hosted instance (`*.agents.nousresearch.com`) is refused before any request.
What a sign-in still needs from the host: the plugin, a running API server the device reaches, and a
Webapp with a login the device reaches; the app tries the sign-in page before it opens a tab and
says Hermes' own message when it does not answer.

**What the app does with a link.** `linkHost` (`app/src/lib/link-host.ts`) normalizes the
address (adding `https://` when no scheme is typed, stripping a trailing slash and `/v1`; a local,
private or tailnet address https doesn't answer is tried over http where the app may, `reachedAddress`) and
`parseHostLink` reads `gots://link?url=…&key=…`; `hostBotId` gives a host the stable id
`host:<address>`. It calls `GET /info` with the host's Bearer key and refuses a host whose profile
is not `default` (`not_default_profile`) or that does not advertise `sync_host`
(`not_sync_host`).

- **The first link makes the host this device's sync server.** With no sync server stored locally,
  it calls `GET /sync/group` then `POST /sync/group`, stores `{ url, key, group }` as
  `gots-next:sync-server` (`readSyncServer`/`writeSyncServer`), and adds one bot row built from
  `/info`: `baseUrl` `<address>/v1`, `apiKey`, name from `display_name` or `Hermes`, `hostId`,
  `hermesProfile: "default"`, model `hermes-agent` and character `bubble`.
- **Later links join the store's group as a bot host.** `GET /sync/group` returns another group:
  `linkHost` refuses it with 409 `another_group` and `syncServer`, adds no bot and sends no join.
  The same group adds the bot without joining again. No group calls `POST /sync/group/join` with
  `{ group, syncServer, address }`; a member record is saved on that host and it calls the sync
  server's member route best effort. A 409 from the join carries its sync server and again adds no
  bot. The group contract and its routes are summarised in `docs/agents/sync.md`; the
  `plugin/sync.py` docstring is canonical.
- **The link is saved and synced in one flow.** `link-host-runtime.ts` gives `HostLinkConfirm`
  (incoming `gots://link?url=&key=` deep links) and `linkHostFromEntry` (typed address and key) the
  same `linkHostFromInput` path: it saves the bot row in `db.profiles` and starts `syncNow()`.
  Incoming key-carrying `gots://link` arrivals are held in memory (`host-link-confirm.ts`) and
  routed to `/link/confirm` (`host-link-confirm.tsx`) with zero network calls or writes until
  confirmed; omitted schemes pin to HTTPS on confirm (HTTP-only hosts require an explicit `http://`
  scheme in the deep link), leaving the screen clears the captured link by reference identity, and
  account host-credential handoff is bound to the account impact shown at confirmation time. On a
  new device, linking the sync server pulls the `bots` document and restores every linked host from
  its rows.

**The sync pass lists every profile the host serves.** After the `bots` document merges,
`syncNow` (`app/src/lib/sync.ts`) runs `discoverProfiles`
(`app/src/lib/profile-discovery.ts`). For each linked host whose default-profile row it holds,
it asks `GET /api/plugins/gots/profiles` where the host advertises `profiles_list`. The plugin
answers every profile with its name, display name, address, key and previous names, and the gots CLI
also with its `runtime` (`claude` or `codex`). The app keeps that runtime on the row; where a
listing names none, the default profile takes the root's own `/info` runtime. The app adds a
bot row for each profile the device lacks (unless it holds a `bot:<id>` tombstone) and updates a
row it already has. A profile renamed on the host outside the app keeps its row id: the app matches
it by the host and the key first, then by the current address's id, then by a previous name's
address id, so its chats, face and settings stay with it. When discovery wrote anything, `syncNow`
sends the `bots` document once more so every device receives the added or renamed bots.

**A new bot is made on a linked host, not linked by hand.** New bot
(`app/src/screens/new-bot-sheet.tsx`) picks a linked host and creates a profile through the
plugin's `POST /api/plugins/gots/profiles` where the host advertises `profiles_create`. The plugin
answers the new profile's `base_url` and `api_key` — for a host linked by `hermes gots link`, at
`<host>/p/<name>` — and the app saves its bot row locally (clearing any old `bot:<id>` tombstone)
and runs `syncNow`, so the new bot appears in the `bots` document and the sheet closes on it. With
no linked host — or for another computer — the sheet shows the link commands.

**Unlink a host, or forget this device.** Deleting a bot from its profile page takes the link when
it is the host's linked bot (the app's `unlink` path, `deleteHostBots` in `app/src/lib/db.ts`):
it removes every local bot that host linked and leaves a `bot:<id>` tombstone for the `bots`
document, while its profiles and chats stay on the host. Where the host advertises
`profiles_delete` and the bot is a named profile, deleting it removes that profile and its data on
the Host instead (`deleteHostProfile`); a bot with no host removes its local row and leaves the
same tombstone, and its sessions stay on the server. **Forget this device** in Settings
(`forgetDevice` in `app/src/lib/sync.ts`) clears every local store and the sync server record,
and leaves the host's documents alone. A host whose bots are all gone can be linked back; adding the
sync host back recovers every linked host from the `bots` document.

**The registry link is retired.** `hermes gots link <code> --site <url>` is refused with the host
link command. The plugin keeps no legacy host token, publishes no bot record, checks in nowhere and
adopts no sibling profile; its only account credential is the account-minted host credential stored
per profile for Android relay and Community reporting (ADR 0295), and a host's profiles arrive
through `GET /profiles` and the sync pass above. The Netlify registry function stays for the Account, Firebase and Community features (ADR 0295).

`hermes gots status` prints the saved host address and the profiles the host serves.

**Gots CLI hosts.** A machine running `@hermesgots/cli` (`cli/`, `docs/agents/cli.md`) links with
`gots link`, which prints the same `gots://link?url=…&key=…` deep link and QR code, stores its
config and per-profile 256-bit keys under `~/.gots/` (`0700`/`0600`), and serves `GET /info` with
`sync_host`, `profiles_list`, `profiles_rename`, `push`, `push_ntfy` (and `registry_push` once the account gives it a
host credential) and an optional `runtime` (`"claude"` or `"codex"`; absent means
Hermes). Setup's link step shows `hermes gots link` on its API key side, and shows `gots link` beside it once
`SHOW_GOTS_CLI_LINK` (`components/link-step.tsx`) is turned on after the first npm release;
`linkHost` falls back to `Claude`, `Codex` or `Hermes` when `display_name` is absent. `gots link --name [profile=]name` calls each bot the link adds — bare for the default bot, `profile=` for another it serves — and `POST profiles/rename` renames one afterwards, which is what the app's own rename posts to; both write the display name alone, so a bot's address, key and chats stay where they are (ADR 0348). `gots status` reports the host URL,
health, detected agents and whether each one's config was found, live runs and next routine without
printing API keys.
