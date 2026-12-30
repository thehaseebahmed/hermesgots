# Gots propagates itself to served profiles

Hermes discovers and loads plugins strictly per profile (`<profile_home>/plugins/<name>/plugin.yaml`, gated by `plugins.enabled` and `plugins.disabled` in `<profile_home>/config.yaml`). On a multiplexed host, installing Gots on the `default` profile serves HTTP routes for every `/p/<profile>` bot, but routine delivery (`platform_gots`), all per-profile hooks, plugin tools, and system-prompt sections only run where that profile itself loaded Gots.

**The `default` profile propagates Gots into every served named profile automatically.** On gateway startup (after configuration load, off the event loop), profile creation (`create_profile`), and `hermes gots link`, the `default` profile symlinks `<profile_home>/plugins/gots` to `default`'s own plugin directory — replacing any existing non-symlink `plugins/gots` copy so every profile runs one version — adds `gots` to `plugins.enabled`, turns `platforms.gots.enabled` on, and writes `GOTS_HOME_CHANNEL=gots`. When the OS refuses symlinks, it falls back to a copy staged in the plugin's own data folder and swapped in by rename — the old tree is moved aside rather than deleted, so an interrupted or refused swap never leaves a profile without a plugin — and re-syncs whenever `plugin.yaml`'s version differs from `default`'s. A stage never stands under `plugins/`, where Hermes would read it as a second plugin of the same name.

Propagation respects explicit opt-out: any profile that lists `gots` in `plugins.disabled` is left completely untouched. Only `default` propagates, and every replacement verifies `default`'s `plugin.yaml` and distinct resolved paths before removing an existing target.

## Considered Options

- **Observe `cron/executions.db` from `default` without installing Gots in named profiles.** Rejected: it would never run per-profile hooks (`fill_deliver`, `alerts`, `context`, `sessions`, `canvases`, `events`), plugin tools, or prompt sections on named profiles, and would have to approximate Hermes's `[SILENT]` and `deliver: local` semantics from outside.
- **Keep independent per-profile copies or leave manual non-symlink installs untouched.** Rejected: stale copies drift from `default` after `hermes plugins update gots`, causing inconsistent hook and delivery behaviour across profiles on the same host.
- **Wait for upstream Hermes host-wide shared plugins.** Rejected: requires an upstream change and user upgrade, leaving current Hermes (`>=0.22.5`) hosts broken.

## Consequences

- Updating Gots on `default` updates every symlinked profile atomically with no per-profile install step.
- Routine delivery (`deliver: gots`) keeps all Hermes cron semantics natively (`[SILENT]`, `deliver: local`, `failure_deliver`, `standalone_sender_fn`, restart-safe ledger deduplication).
- A named profile that was never linked before activates its hooks and delivery platform on the next gateway restart when first linked during startup; newly created profiles are armed before their first load.
- If a user removes Gots from `default`, symlinks on named profiles become dangling and Hermes's `scan_directory` (`child.is_dir()`) skips them cleanly.
