# A bot switches on and off on its host's page, and nowhere else

**Amends [ADR 0248](0248-settings-lists-hosts-and-a-host-lists-its-bots.md), whose host's page already
made the switch its own, and [ADR 0104](0104-a-bots-general-page-is-its-own-hermes-general-tab.md),
whose emptied General page left one behind.** What both built stands: Settings lists hosts, a host's
page switches its bots, and a bot's own page keeps what the bot is.

ADR 0248 gave a host's page one row per bot: the switch turns the bot on or off on every device, and
the rest of the row opens its profile. The bot's profile kept an Enable switch of its own, carried
from the General page ADR 0104 emptied — two addresses for one registry flag, drawing the same line
and writing the same `PATCH`.

**The decision: the Enable switch leaves the bot's profile, and a host's page's row is the one control
that switches a bot on or off.**

- **Every bot keeps its switch.** A host's page lists its bots, disabled ones included, and a bot
  added by hand stands under its own address, so nothing loses the control.
- **The profile keeps what it alone holds:** its three profile files, the brain, the dictation rows,
  the capabilities and *Delete bot*.
- **Presence is said where the switch is.** The line under the host's row — `Online`, `Last seen 2 hr.
  ago`, `Not seen yet`, or `Hidden in Gots` for a bot switched off — stays `useBotEnabled`'s, and it is
  the one place the hidden word appears. The profile's header still says the bot's own state, and the
  sidebar's row still says whether it is online.
- **No copy points at the new home.** Settings lists hosts, and a host's row stands one press back
  from the profile it opened, so the profile needs no sentence explaining itself.

## Considered options

- **Keeping the switch on both screens.** Rejected: two controls writing one flag are two lines to
  keep in step, and a reader who flips one has to trust that the other says the same.
- **A row on the profile that opens its host's page.** Rejected: the profile's back already leads to
  the host's page whenever that page opened it, and one screen with two addresses is a navigation
  nobody asked for.
- **Hiding it behind a flag for hosts on an older plugin.** Rejected: a host's page is drawn from the
  profiles this device holds, not from what the host's plugin advertises, so it exists for every bot
  the app can switch.

## Consequences

- `EnabledSetting` is deleted; `useBotEnabled` and the presence sentence stay for the host's page.
- A reader who knew the switch on the profile finds it one screen back, on the row that opens that
  profile.
- The component tests that read the profile's switch now assert its absence, and presence is read off
  the host's page's row (`scripts/test-bot-presence.tsx`).
