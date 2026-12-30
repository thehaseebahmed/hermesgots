---
status: accepted
---

# The shelf runs yt-dlp as an isolated CLI tool, not a plugin Python dependency

Declaring `yt-dlp` under `python_dependencies` in `plugin/plugin.yaml` made Gots a Hermes workspace
member and triggered Hermes's interactive dependency-consent gate on updates, refusing unattended
CLI updates with `deps_declined`. The shelf now omits `yt-dlp` from `plugin/plugin.yaml` and runs it
as a bounded CLI subprocess instead: it checks host `PATH`, Hermes's read-only isolated tool lookup
(`pm.python_tool`), and the current Python environment (`sys.executable -m yt_dlp`) in order, and
otherwise installs `yt-dlp>=2026.12.12,<2027` lazily on the first media save through Hermes's
isolated tool installer (`pm.ensure_python_tool`, with a `uvx` fallback on older Hermes builds).

- **Host `PATH` only (no auto-install):** simplest implementation, matching `deno`/`node` and
  `pypdf`, but fresh hosts would fall back to page-only reading for videos and podcasts until the
  operator manually installed `yt-dlp`.
- **Ephemeral `uvx` on every run:** avoids persistent tool state, but adds `uvx` launch and cache
  overhead on cold runs and bypasses Hermes's managed isolated tool store
  (`pm.ensure_python_tool`).
- **Eager install at plugin startup:** avoids first-save latency, but triggers network and disk work
  on hosts that never save video or podcast links.

`plugin/captions.py` is where all of that lives, so the reading worker keeps nothing of the tool's
lifecycle. What it promises:

- Unattended `hermes plugins update` and install runs no longer prompt for Python dependencies or
  rebuild Hermes's shared virtual environment.
- `GET /api/plugins/gots/info` stays fast and read-only while advertising `shelf_transcript`
  whenever a JS runtime (`deno` or `node`) and either an installed or acquirable `yt-dlp` runner are
  present.
- The first video or podcast save on a fresh host absorbs the one-time isolated tool install on the
  shelf's background reading thread; if that install fails (for example offline), the item falls
  back to page-only reading and can be retried later.
- **A host that turned lazy installs off is not routed around.** `security.allow_lazy_installs`
  is the operator's decision about the host, so the `uvx` route is taken only where Hermes has no
  isolated tool installer at all — never in place of a refusal. Such a host withholds
  `shelf_transcript` and reads media pages, with the item saying so, until its operator installs the
  tool.
- **The command ignores the host's yt-dlp config.** Both calls pass `--ignore-config`, because
  `yt_dlp.YoutubeDL(params)`, which this replaces, never read one: a config file's `--exec` would run
  a command on every media save, and its `--proxy` would move the fetch off the address `_public`
  just checked. What the shelf passes is the whole of what yt-dlp is told.
- Direct `subprocess.run` invocation without a shell keeps Hermes's `plugin_guard` install scan at
  `Verdict: safe`.
