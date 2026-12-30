# Home opens the conversation the reader left

**Supersedes the "No conversation is remembered" clause of
[ADR 0154](0154-a-conversation-sits-one-step-off-its-bot-s-list.md), and the landing half of
[ADR 0236](0236-home-is-one-tree-of-rooms-agents-projects-and-chats.md). The rest of 0154 stands: a
conversation is one step off its list, and it carries one way back.**

Home at `/` draws the app's tree of rooms, agents, projects and chats (ADR 0236). At a width that holds
two panes — a tablet with the sidebar as a rail, a laptop — the tree keeps its 412px lane and the item
lane beside it draws an empty pane that says *Pick a chat*. Every time. A reader who has been in a
conversation all day opens the app, or presses Home, and is asked to choose one from the tree they can
already see.

ADR 0154 deleted the opposite — `lib/launch.ts`, which kept `gots:last-chat` and reopened it within the
hour — because a launch that lands in a conversation answers a question the reader did not ask. That
reasoning is about a **single pane**: on a phone the app's landing screen would be a chat, the tree
would be behind a sidebar row, and every Home press would put the reader back in one. At a two-pane
width the tree is not displaced by what stands beside it, so the objection does not reach: the pane can
fill itself and cost the reader nothing.

**The decision: at a two-pane width, Home's item lane opens the conversation this device drew last,
while it drew it within the hour — else the Main of the bot this device was last on — else the first
bot the picker lists, on its Main.**

**The memory is the conversation, not the bot.** A chat, a room and a project session are all
conversations of the app's, all at `/c/<id>`, and the last one drawn is where the reader was. It is
kept on the device (`lib/last-open.ts`, `gots:last-open`, `{ id, at }`) as the deleted memory was,
with the same hour on it: a conversation read yesterday is not where the reader is, and its bot's Main is
a better landing than a thread they have moved on from. The clock is stamped as the screen draws the
conversation and again as the reader leaves it, so an hour spent inside one conversation is not an hour
away from it. A memory that is not the shape, or a store that refuses it, opens nothing rather than
throwing — the app's landing screen must draw whatever the device holds.

**A memory the app cannot draw as a conversation is dropped.** The row must still be here, its bot must
be one this device still holds and has not turned off, and it must be neither a canvas's chat nor a
run's record — those two have screens of their own, and neither is an item of Home's. Anything else
falls through to the bot. A chat the reader archived is still remembered: an archive takes a row out of
every list but Archived, and it does not take the reader out of the place they were reading.

**What opens is what the agent's row presses.** A device that holds the bot's **Main** opens it; a device
that holds none opens the bot's doorway (`/b/<bot>`), which asks the host once and lands on the Main it
mints (ADR 0221, 0222). The press carries Home's own tag (`HOME_STATE`), so the tree stays the lane
beside what opened, and the bot's row is marked as the tree's open item.

**A single pane opens nothing.** On a phone and at any width below the two-pane cut, `/` stays the tree
and the reader picks. This is 0154's objection kept where it holds, and it is why this record does not
read "a launch lands in the last conversation": a landing is the same screen at either width, and only
one of them has a lane to spare.

**The first bot means the picker's first.** With no memory, and no bot this device was last on, Home
opens the first enabled bot in the order the picker lists them (`getOpeningBot`, ADR 0149's label
order) — the bot a new chat would open on. A device with no bot at all draws the empty pane it draws
today; onboarding puts an agent there before the app is reached, so this is guarded, not designed.

## Considered options

- **Remembering the bot only, and opening its Main.** The literal reading of the request, and less to
  store. Rejected by the product owner: a reader who was in a side chat comes back to a Main they were
  not reading, which is the same empty-pane answer with more steps.
- **Every reach of Home opening the conversation, at every width.** Rejected: on a phone the tree would
  be reachable only from the sidebar, and back from a Home press would be a chat rather than the app.
- **The memory without an hour on it.** Rejected: a conversation read a week ago is not where the
  reader is, and the deleted memory's hour is the app's own answer to the same question.
- **A memory per bot, so each bot's screens reopen where that bot was left.** What ADR 0136 did and
  ADR 0153 deleted: one is where the reader was, several is a screen filling itself with every bot's
  past.
- **A setting to turn the memory off.** Left out: nobody asked for one, and a memory that only decides
  the item beside a tree already on screen is not worth a switch.

## Consequences

- `routes/chat.tsx` writes on `/c/<id>` — the address, not the record — so a canvas's chat and a run's
  record are written as they are drawn and dropped on read. One rule, in the reader.
- `test-main-navigation.tsx`'s "a chat open writes no memory" becomes "a chat open remembers where the
  reader is"; `scripts/test-home-opening.tsx` holds the choice, and the `home` browser flow gains a
  1280px leg in both themes beside the four widths it walked.
- `docs/agents/app-layout.md` described `src/lib/launch.ts`, which 0154 deleted. It describes
  `src/lib/last-open.ts` instead.
- At a two-pane width, a Home press from a conversation lands in the conversation this device last
  drew — the one just left — rather than in an empty lane. That is the same screen it was on.
