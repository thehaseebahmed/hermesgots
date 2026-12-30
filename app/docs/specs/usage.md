# Usage, in full

What every provider account the bots run on has left, in one place. Each account is a tank and its
bots float in it. The week ahead is a track you drag, or play, to see which tanks run dry and when
they refill. It opens from the button beside the Settings cog.

- **Screen:** `UsageScreen` in `src/components/usage-screen.tsx`
- **Stories:** `Redesign/Screens/Usage` in `src/components/redesign-screen-usage.stories.tsx`

The rules every screen shares are in [DESIGN.md](../../DESIGN.md). This file holds what is
particular to this screen.

## Moments

Each moment is one Screens story. A line reads: the story's name in bold, the screen's `start`, the
moment's tag, then the bots it draws and the device it was drawn on where they matter (no device
means a phone). The note under it is what the moment shows.
`scripts/test-redesign-screens.tsx` reads this list, so a story named, tagged or started unlike its
line here fails the tests.

- **Every account** · `home` · Needs plugin work
  The five providers Hermes reads usage for by itself: Claude, Codex, OpenCode Go, Nous Portal and OpenRouter. The tanks show how much each has, and every limit is listed below.
- **Two days ahead** · `ahead` · Needs plugin work
  The track dragged to Thursday. Codex is empty, Coder has moved in with Claude, and every number on the screen is Thursday’s.
- **Two accounts, one provider** · `logins` · Needs plugin work
  Coder and Critic each on a Codex login of their own, Hermes and Scout each on a Claude one. Every login is a tank, named by its email where Hermes has one and by its bots where it doesn’t.
- **From the sidebar** · `menu` · New in the app
  The phone’s menu with Usage beside Settings, its mark a gauge.
- **With today’s plugin** · `today` · New in the app
  In Lineup, every bot’s accounts from the `usage` route as it is; in Spotlight, the open bot’s alone. Levels, resets and plan, with one tank per shared login. No pace, so no week ahead; no money, and no Nous.
- **Fewer providers** · `few` · New in the app
  Claude and OpenRouter are set up; Codex and OpenCode Go sit greyed out after them, and a tap opens Providers to set one up.
- **Two run out** · `spent` · Needs plugin work
  Codex and OpenCode Go are both spent, and their tanks say when they are back. Coder has a fallback model set, so it has hopped into Claude’s tank. Tutor has none, so it sleeps where it is.
- **When one can’t be read** · `unread` · Needs plugin work
  A provider that is limiting checks keeps its last numbers and says when they were read. One that failed is a dashed tank with Try again. An API key says it has no limits. The route answers all three with an empty list today.
- **First read** · `loading` · New in the app
  The accounts by name, their tanks dashed and empty. A later refresh keeps the numbers on screen, turns the button’s icon, and splashes the water when the new ones land.
- **Nothing to show yet** · `empty` · New in the app
  No provider that reports usage is signed in: Hermes in a dry tank, and the way to add one.
- **More providers, later** · `later` · Future
  Copilot, Kimi, Z.ai and a DeepSeek balance beside the first five: shorter tanks on two rows, so the week ahead stays on the first screen. The names and limits are examples.
- **More than ten** · `many` · Future
  Thirteen accounts: the ten that need a look first, and a button for the other three.

## Rules

### Two accounts on one provider

- Every login is its own tank, never added together: their limits are spent and refill apart.
- What tells them apart, in order: the shortest part of the login that differs (`work` and `ada`,
  or `home.example` and `acme.example`), the bots on it, a number. An account alone on its provider
  shows none of it.
- The headline and a chat’s note name it too: “Codex (work) runs out”.
- They share their provider’s colour, the second and third in darker shades (lighter in dark mode).

### When an account runs out

- A bot stops until its account is back, unless its own settings name a Fallback model. Nothing is
  ever looked for on its behalf, and Usage never offers to pick one: it shows what is set.
- A bot with no fallback sleeps on the floor of its empty tank. It is never drawn as failed.
- A bot with one moves to that model’s tank, and hops home at the refill, as Hermes does. A
  row under the tanks says so, for those bots alone.
- The empty tank is grey and says when it is back. The number under it carries the red.
- The estimate doesn’t add a bot’s spending to the account it moves to, since a token on one plan
  isn’t a token on another. That account will drain faster than drawn.

### Providers not set up

- The providers Hermes reads usage for that have no account follow the accounts, greyed out in a
  dashed tank with Set up and their name.
- A tap opens Providers settings for the bot; in Lineup it opens the first bot’s Providers settings.

### More than five accounts

- Six or more: 108 px tanks on a phone and 188 px tanks from 1024 px. Each row holds as many tanks
  as fit: four per row on a 390 px phone, eight at 768 px, and nine in the 880 px wide page.
- More than ten: the ten that need a look first, and “Show 3 more”. The headline, the track and the
  rows still count every account, and one on course to run out ranks above those with room, so
  nothing that needs you is behind the button.

### The tank

- A tank is one login, not one bot: two bots on one Claude account float in one tank.
- Its level is the limit the host judged deciding, else the account’s tightest. It says what is
  **left**, as every number on the screen does.
- Whether an account is out is the host’s answer (`deciding`), so a spent Opus week never reads as
  Claude being out, and credits in hand mean the account still runs.
- Its colour is the provider’s, one of nine drawn from the chart colours, and says nothing about health. The
  number does: amber at 20% left or less, red when out.
- The bots show it too: at ease with room, wide-eyed when low, gone or asleep when out.
- The mark on its side is where an even pace would be now. A level under it is going too fast.
- An account with money but no limit, or one that couldn’t be read, is a dashed tank with no water.
- Tanks order by need as things stand now: out, low, on course to run out, with room, unread. They never change place while
  the week is dragged.
- On a phone, a tap splashes the tank and scrolls to its limits.
- On a wide screen one tank is always picked, the first to begin with. It stands on a shaded ground,
  and its account’s card, with every limit, is directly below the row. Pressing another swaps it.

### Motion

- The water moves when its level does, when a bot hops in, or when it is pressed, then settles. Nothing moves at rest.
- Under reduced motion levels simply change, and Play is not offered; the track still drags.

### The week ahead

- Seven days, to the hour. Play runs them in seven seconds.
- Everything on the screen is redrawn for the moment picked: the line, the tanks and every limit.
- It carries each limit on at its average pace since it last reset. A limit with no known pace holds
  until its reset.
- After a reset a limit that runs a day or longer drains again; a shorter one stays full, since
  nobody spends a 5-hour window round the clock.
- A coloured stretch on the track is an account with nothing left, each on a stripe of its own.
- It is an estimate, so it always says “at this pace”, and Now brings the real numbers back.
- With no window lengths from the host there is no track.

### Every limit

- Limits keep the provider’s own names and order, and the app never reads meaning from a label.
- “Runs out” shows only when that comes before the reset, and never in the first tenth of a window,
  when a pace means little.

### Lineup and Spotlight

- Lineup’s Usage is every bot’s accounts, at `/all/usage` and from the sidebar’s Usage button.
- A bot hub in Spotlight shows that bot’s accounts alone, read from its host.
- The Usage button opens the page from the sidebar, rail or phone menu in both layouts.

### In the sidebar and in chats

- The sidebar’s button is a gauge, in the cog’s weight, its needle stirring under a pointer. It never shows a
  level or a dot. How an account stands is said in the chats that
  run on it, and here.
- A chat’s own ring, note and card are in [chat.md](chat.md), under Usage in a chat. They read the
  same rules (`chatRun` and `chatNotice` in `src/lib/provider-usage.ts`).

### Sizes

- Phone: 65 px wide tanks, 176 px tall, bots 38 px, the limits in a list below; past five accounts
  the tanks are 108 px tall with 30 px bots.
- From 1024 px: 88 px wide tanks, 188 px tall, bots 50 px, or 42 px past five accounts. The page
  stops at 880 px. The card’s limits sit side by side, at least 170 px each.
- Tank corners 18 px. Meters 6 px. Play and the track are 44 px tall.
- The sidebar’s button is a 44 px square between Settings and Search, and over Settings on the rail.

### Adding a provider

- A provider the host learns to read is one more tank. It needs nothing in the app but, at most, its
  mark and a colour in `TINTS`; without one it takes a colour from its id.
- One that reports nothing is named in the line at the foot, and leaves it when the host can read it.

### What this needs, honestly

- Works today: `GET usage?provider=` gives one provider’s label, percent used, reset time, detail,
  scope, plan, deciding window and hashed login identity. Hermes reads Claude, Codex, OpenRouter and
  OpenCode Go. A provider whose snapshot carries no identity takes the hashed login Hermes resolved
  for the profile, where it names one login. The app reads every bot’s host and puts bots with the
  same provider and identity in one tank.
- Needs plugin work:
  - the login’s label or email, for telling two accounts apart. Codex carries an account id, so two
    sign-ins to one account fold into one. Claude gives only a fingerprint of the token, so two
    sign-ins to the same Claude account would show as two;
  - which account each bot’s fallbacks run on. The `fallbacks` route already gives their provider
    and model;
  - each window’s length, for the pace marks and the week ahead;
  - `details` as label and value: balances, extra usage, banked resets;
  - why a read failed (`unavailable_reason`) and when it was read (`fetched_at`);
  - Nous Portal, which Hermes reads through `build_nous_credits_snapshot`, not
    `fetch_account_usage`.
- Claude’s usage answer names no plan, so none is shown.
- The plugin also reads Ollama Cloud itself. It is left off the first five, which are Hermes’s own.
- The live sidebar draws the Usage button in every bot hub and in Lineup, beside Settings.
