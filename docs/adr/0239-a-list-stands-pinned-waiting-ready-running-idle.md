# A list of chats and sessions stands pinned, waiting, ready, running, idle

**Amends [ADR 0236](0236-home-is-one-tree-of-rooms-agents-projects-and-chats.md) where it says an
expanded agent draws its chats "by recent activity" and leaves the head of a row "reserved but empty
at rest", and [ADR 0182](0182-the-chat-list-is-rows-of-every-bots-chats.md) where Chat's one flat band
ranks its rows by pin and then by clock.**

Code's list has folded its rows into sections since [ADR 0202](0202-a-session-list-is-drawn-in-status-sections.md):
**Pinned**, **Waiting for input**, **Ready**, **Running**, **Idle**. That is what a reader scanning
work needs first: what they put there, then what wants them, then what a green pull request left for
them, then what runs, then what rests. Every other list of the same rows answers the same question
with a different order — Home's chats went by activity alone and ignored the pin, Home's folders put
their pins first and then sorted the rest by activity, and Chat's flat band was pin-then-clock — so a
row's place changed depending on which screen drew it, and a chat that waited on an answer could sit
below a chat that had merely been spoken in more recently.

**The decision: one ladder orders every list of chats and sessions — what the reader pinned, what
waits on them, what a green pull request left for them, what runs, what rests — and each band keeps
the order its rows already had.**

**Where it lives.** `BAND_ORDER` and `bandRank` in `lib/item-groups.ts`, beside the section labels
Code's list already read, so a sectioned list and a flat one cannot say the ladder differently. A
session's band is its state, with a run in flight read as Running; a chat's band is what it waits on
(`needs`) or what runs in it (a run the host reports, or a reply this device still streams) or
nothing, since a chat holds no pull request and can never be Ready. A pin is a band of its own,
above every other, ordered by when it was made.

**What it changes.** Home's chats, Home's folder sessions and the app's Chat list read the ladder.
Code's list keeps its sections, which were already this order. Inside a band nothing moves: a chat is
as new as the last thing received in it, and a session as its last activity.

**A chat's row says what it is doing.** The ladder is also the row's mark, one rule for a chat and a
session: a run in flight is the loader, a wait on the reader the alert, news the dot, a green pull
request its arrow, the reader's pin the pin, and a row at rest a plain dotted circle — every icon at
the loader's own 16px. A live mark outranks what the reader set, so pinning a chat hides nothing.

## Considered options

- **Leave each list its own order.** Rejected: the reader asked for one order, and two lists that
  disagree about where a waiting chat stands make the count before an agent's fold unreadable.
- **Sections with headings in Home and Chat, as Code has.** Rejected: a tree wants its rows to read
  as one list under an agent, and Chat's band is one flat list by design; the ladder orders them
  without adding headings to screens that do not draw one.
- **A Ready band for a chat.** Rejected: Ready is a pull request's claim, and a chat list holds no
  session (`listsAsChat`) — a chat's ladder has four bands, and the type says so.
- **Sorting only in the screens.** Rejected: the rule would be written twice, in Home's tree and in
  the Chat list, and the two would drift as they had.

## Consequences

- A waiting or running chat climbs above rows the reader touched more recently. That is the ladder,
  and it is the same move Code's list has made since ADR 0202.
- A pinned row that also has news wears the dot rather than the pin in its lead; its place at the top
  of the list still says it is pinned.
- `compareChatOrder` keeps its old order when a list hands in no band, so a list that draws rows with
  no state to band by — the sidebar's — is unchanged.
