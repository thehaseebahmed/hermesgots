---
status: accepted
---

# The Mac app makes this Mac a gots CLI host

The gots CLI (ADR 0344) gave a Mac with Claude Code a host without Hermes, but only through a
terminal: install Node and git, run the installer, `gots link` with an address, `gots service
install`, and type the address and key into the app. The Mac app runs on the same Mac, so it can do
all of that for its user, and a Mac app with no Hermes host anywhere becomes usable on its own.

## Decision

1. **The bundle carries the CLI, and the app fetches its own Node.** `pnpm desktop:cli`
   (`app-next/scripts/stage-cli.mjs`) builds `cli/` and installs its production dependencies flat
   into `src-tauri/cli/`, which `bundle.resources` puts in `Contents/Resources/cli` (about 30 MB, 7 MB
   compressed). The Agent SDK's per-platform Claude Code binaries are left out, since the CLI runs the
   user's own `claude`. Node is downloaded from nodejs.org the first time the Mac is used as a host,
   pinned to one release and checked against its SHA-256 before anything of it is unpacked
   (`local-host/src/node.rs`). A Node the Mac already has is never used, because a later
   `brew upgrade` or `nvm use` would change what the service runs on.
2. **The service never runs from the bundle.** The app copies the bundled CLI into its data folder
   (`~/Library/Application Support/dev.hermesgots/cli/current`) and installs the service from there,
   since the bundle may be on a disk image or moved, and an update replaces it under a running
   service. At launch, a Mac that is a host gets the copy and Node a new build carries, and its
   service is installed again onto them. So the CLI updates when the app does; `gots update` on that
   copy says so instead of installing over it (`installKind` is `app`).
3. **Everything a host does is the CLI's own command.** The shell runs `gots link --url … --yes
   --json`, `gots service install|start|stop` and `gots project add` with the user's login-shell
   `PATH` behind the app's Node, so the service finds `claude` and `git` as a terminal would. The
   CLI's home stays `~/.gots`: a CLI installed in a terminal earlier keeps its keys, profiles and
   projects, and its service is pointed at the app's copy.
4. **Tailscale when the Mac has it, loopback otherwise.** With Tailscale connected and port 8443 free
   (or already serving the CLI), the setup offers "Reach it from your phone", on by default: the app
   runs `tailscale serve --bg --https=8443 http://127.0.0.1:8765` and links the CLI at
   `https://<name>.ts.net:8443`, which both the Mac and a phone reach. It never replaces what else is
   served on that port. Without Tailscale, the CLI is linked at `http://127.0.0.1:8765` and its bots
   work on this Mac only; a phone in the same sync group sees them as unreachable.
5. **The link is the app's own link flow.** The address and key go through `linkHostFromEntry`, as a
   QR code does: a device with no sync server makes this Mac its sync server, and one that already
   syncs adds this Mac to that group (`linkHost`'s join), refusing a CLI already in another group.

## Consequences

- First run in the Mac app offers **Use this Mac** beside **Link a host**, and Settings › Hosts gets
  a **This Mac** group: set it up, or see the CLI's state and build, stop, start or restart it, and add
  a project folder with the Mac's own picker.
- The DMG grows by about 7 MB. The Node download is about 26 MB, once per Node version.
- No Linux gate builds the shell; `local-host/` is a crate of its own whose tests stand in for the
  Mac's programs, run by `macos.yml` (on Linux they need OpenSSL's headers, for `native-tls`), and
  `check-mac-bundle.sh` fails a bundle without the CLI or with the SDK's Claude Code binary.
- Moving the Node pin means moving both hashes in `node.rs` with it, inside the CLI's `engines`.
