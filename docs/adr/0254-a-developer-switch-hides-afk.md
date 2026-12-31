# A developer switch hides AFK

**Superseded by ADR 0362** ([AFK is removed](0362-afk-is-removed.md)): AFK is gone from the plugin, so there is nothing left for the switch to hide.

**AFK** is a project worked without its user present: a project's switch has its host claim the ready
tasks on GitHub and run them, one session each, while nobody is watching. Its surfaces are a project's
options row and the pop-up behind it, the **Coding** page of each bot it runs on, and Code's **AFK**
pill over the sessions it made.

Those surfaces are met by every reader of the app, whether or not they use them: a project's menu
carries a mode most projects never turn on, a bot's settings carry a page of numbers only AFK reads,
and Code offers a filter for work the mode has not started.

**The decision: Developer Settings offers one switch, *AFK*, off by default, that draws AFK's
surfaces.** Off, a project's menu draws no AFK row and opens no pop-up, Code draws no AFK pill, and a
bot's settings list no Coding row — a typed `/settings/bots/<botId>/coding` lands on the bot's own
page, as a page its host withholds does. On, every surface comes back where it was.

**Off by default, so AFK is hidden for now.** A fresh install, and a device whose settings row never
wrote the field, draws none of it. The switch stays local — a phone that shows AFK and a laptop that
hides it are two devices' answers, as **Bot Chat v1** and **Hide Chat, Projects and Code** are — and it
never rides `APPEARANCE_FIELDS`.

**What it does not take away.** AFK's code, the plugin's routes and its sweep on the host. A project
already left to work keeps being worked: the switch decides what is drawn, never what exists, and
turning a project off is the user's own act rather than one this app writes for them. A session the
mode already made keeps its AFK mark in Code, since that mark says where the work came from.

**One rule, one leaf.** `src/lib/afk-mode.ts` holds `afkShown(settings)` and imports nothing, so
`scripts/test-afk-mode.mjs` reads it with no database and no DOM, as `list-screens.ts` is read;
`src/lib/use-afk-shown.ts` keeps the same answer live from the settings row for the three screens that
ask it. A switch not yet read counts as off for the surfaces that only add a row — a project's menu
and Code's pill fill in when the answer lands — and as a wait for the page that would otherwise
bounce a visit: a typed Coding address draws nothing until the switch has been read.

**The switch is the page's own, not the Developer switch.** Developer is turned on for the network log
and Debug Charm, and a reader who did that never asked to be shown AFK.

## Considered options

- **Drawing AFK wherever the Developer switch is on, with no row of its own.** Rejected: a developer
  turning on the network log would meet AFK's row, pop-up and page again, which is the surprise the
  gate exists to avoid.
- **Deleting AFK's screens and routes.** Rejected: the mode is hidden, not withdrawn. Its host routes,
  its claims and its sessions stay, and the switch must be able to return every surface.
- **Turning off every project left to work, on the host, while the switch is off.** Rejected: that is
  a write the reader did not ask for, and it stops work a project's owner may still want. The risk is
  recorded instead: a project already on keeps being worked while its switch is out of reach.
- **Hiding the AFK mark on a session in Code.** Rejected: the mark names where the work came from, and
  the session stays in the list either way.
