---
status: accepted
---

# The Mac app migrates a manually installed gots CLI and shims PATH

A gots CLI installed from a terminal stays on the user's `PATH` and keeps its own service after the
Mac app takes over, so two copies compete for `gots` and the service. The app owns its copy and its
Node (ADR 0345), so it can retire the terminal install and put its own copy where `gots` was found.

## Decision

1. **One row migrates a manual install.** Settings › Hosts › This Mac shows a single row, `Gots CLI`
   · `Manually installed` · `Click here to migrate`, where the two rows used to be. Pressing it
   opens an `AskOnce` dialog that closes before the shell runs.
2. **The shell owns the filesystem steps and the journal.** `local_host_migrate` runs Node, Cli,
   Link, Service, Uninstall and Path in order. Each step is idempotent and recorded in
   `migration.json` once done. An interrupted run leaves `status: running`, a failed step leaves
   `failed` with its error, and a finished shell run leaves `awaiting_link` with the address and key.
3. **The page owns the dialog and the link.** It links the returned address and key through
   `linkHostFromEntry`, then calls `local_host_migration_done`, after which `local_host_state`
   reports the Mac set up.
4. **A launch resumes an interrupted migration.** A journal left `running` resumes at its first
   unfinished step on the next launch. A journal left `awaiting_link` is linked and marked done by
   app boot. A failed step stays on the row with its error and can be retried.
5. **Uninstall removes only an npm package.** When `gots` resolves into `node_modules` (an npm or
   `install.sh` install), the shell runs `npm uninstall -g @hermesgots/cli`. A checkout or `_npx`
   copy stays on disk and only its `gots` entry is replaced.
6. **The `gots` shim replaces the entry where it sits.** Every fresh setup writes it after the
   service step, and migration's Path step writes it too: a small `/bin/sh` script that executes the
   app's Node on the app's CLI copy. If no existing entry or writable login-PATH folder exists it
   falls back to `~/.local/bin`.

## Consequences

- `gots` in a terminal runs the app's copy, so `gots --version` reports that it comes with the app.
- `~/.gots` data and profiles stay untouched; only the package and its `gots` entry are removed.
- A Mac where `npm` is missing from the login shell's `PATH` fails the Uninstall step with the
  error on the row, ready to retry after fixing it.
- The shell journal is `~/Library/Application Support/dev.hermesgots/migration.json`.
