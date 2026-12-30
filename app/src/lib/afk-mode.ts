/**
 * AFK, as this device draws it: **on only where a developer turned it on.** Developer Settings'
 * **AFK** switch is the one fact — a project's options row and its pop-up, Code's AFK pill and a
 * bot's Coding page all ask this rule, so none of them can disagree about it (ADR 0254).
 *
 * Off by default: a fresh install, a device whose settings row never wrote the field, and a row from
 * before the switch all draw no AFK. The app's code, the plugin's routes and a project already left
 * to work are untouched — the switch decides what is drawn, never what exists.
 *
 * A rule that imports nothing, so `scripts/test-afk-mode.mjs` reads it with no database and no DOM,
 * as `list-screens.ts` and `progress-reminder.ts` are read. `use-afk-shown.ts` keeps it live for a
 * screen.
 */

/** Whether AFK's surfaces are drawn: `afk` is the switch, and an unread or absent row is off. */
export function afkShown(settings: { afk?: boolean } | null | undefined): boolean {
  return settings?.afk === true
}
