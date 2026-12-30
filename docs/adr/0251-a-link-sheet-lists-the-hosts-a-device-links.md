# The link sheet lists the hosts, and a host answers through its bots

**Amends [ADR 0246](0246-a-host-links-once-and-every-profile-it-serves-arrives.md)'s sheet, whose
title and one address for two screens stand.** ADR 0246 made the link the host's: one code links every
profile the host serves, and each arrives as its own bot.

The sheet drew that arrival as bots. One press on a host serving five profiles grew five rows, each
named by its bot's own name, and nothing said which host they came from or that they came from one
press. A reader who linked two hosts read ten rows about bots and no row about a host, on the screen
whose title says *Link a host*.

**The decision: the list under the commands is one row per host this device is linked to.**

- **The row is the host's.** Its title is the host's name, as Settings' hosts group and the host's
  page draw it, and its subtitle says how many of the host's bots stand on this device
  (`2 bots`), so a profile adopted at the host's next check-in moves that number rather than adding a
  row.
- **A host answers through its bots.** The sheet asks `/health` of each of the host's bots, as it did
  per row before, and folds the answers into one verdict: `Ready` where one bot answers, `Can't reach
  it from this device` where none does, `Checking…` while one is unanswered. The dot beside the name
  is green, warning or neither on the same three.
- **The gate is unchanged.** Setup's last step still lets *Start chatting* through once any bot
  answers, since a host answering is a bot answering.
- **A host with nothing to ask says only its count.** Every bot switched off leaves the row saying
  `0 of 2 bots on` and no verdict, since there is no address this device may ask, and a dot that is
  neither green nor warning.
- **A device with no link waits for a host.** The dashed line reads *Waiting for a host to link…*,
  where it named the bot that would arrive.
- **Which hosts stand here is the sheet's own query.** Bots carrying a `hostId`, as before: a bot
  added by hand was never linked, and this sheet is the link's own account of itself.

## Considered options

- **The bots, headed by their host.** Draft PR #179's shape for every other list: a heading a host and
  its bots under it. Rejected here: one press on one host would still be five rows, and the list would
  answer a question — which bots arrived — that Settings' host page answers in full.
- **A row a host that opens its bots.** Rejected: the sheet is where a link is read, and the host's
  page is where its bots are read and switched. A sheet that opens a screen is a step nobody asked
  for.
- **A `/health` per host rather than per bot.** Rejected: an older plugin answers at a profile's own
  address, so the bots' addresses are the only ones this device knows a host by.

## Consequences

- `components/link-bots.tsx` draws `LinkedHost` rows off `hostGroups`, and a hidden `Answer` renders
  each bot's `useReachable` for its host.
- A host whose second bot is down reads `Ready` while that bot's own row on the host's page says it
  cannot be reached. The sheet speaks for the host, not for each profile.
- `scripts/test-link-sheet.tsx` holds the rows, the verdicts and the wait.
- `docs/agents/app-layout.md` and `docs/agents/linking-bots.md` say what the sheet lists.
