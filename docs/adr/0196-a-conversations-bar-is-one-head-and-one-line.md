# A conversation's bar is one head and one line, and the line is decided once

**Amended by [ADR 0228](0228-the-bars-picture-is-a-door-and-the-title-has-room.md):** the head is
drawn on a chat's and a session's bar at every width, not only where no list stands beside the pane,
and it is the press onto the bot's profile.

**Amends [ADR 0070](0070-the-status-line-is-muted-and-the-count-is-the-only-blue.md) and
[ADR 0076](0076-the-thread-decides-its-one-live-row-and-the-reply-draws-it.md)**: the reply's one live
row keeps its place, its renderer and its rule, and the bar over the thread now says the same words by
the answer that row already decided. It amends
[ADR 0165](0165-code-is-drawn-as-a-bots-chats-are.md) where a session's bar keeps the `centred`
arrangement, which no longer exists.

**Supersedes in part [ADR 0153](0153-a-bot-s-list-is-the-way-into-every-conversation.md)**: a chat's
bar trails a `…` again, holding the pin, the archive and the delete that record moved into the Edit
sheet, and the sheet keeps only what a chat's record holds.

**A conversation's bar did not read as the rest of the app did.** Three things about it had drifted.
The title's block could be drawn `centred` — a grid, a spacer standing in for the leading control, and
the muted mark moved out into the actions — so the one arrangement a reader met on a code session was
the one no other screen had. The picture at the row's start arrived as three props (`botId`, `botMood`,
`showBot`), with `showBot` defaulting to true and `botId` falling back inside `Bot`, so a bar could not
say plainly that it draws no head. And the line under the title was a bare string each screen composed
for itself: a chat drew nothing at all at rest, a session drew its bot and repositories, and while a
reply streamed each screen worded the activity its own way while the reply's foot rotated another word
for the same moment.

**The bar reads from the left, on every screen.** `centred` is gone from `ChatHeader`, from the bar's
own hook and from the title press that used it; the new-room screen, its only other caller, reads left
with everything else. One row: the leading control (or the drawer's own button), the head, the title
over its line, the actions last, the muted mark beside the title.

**The head is one 40px picture, and only where no list stands beside the screen.** The head is a slot a
caller fills or leaves empty, sized by the bar (`size-10`, about 90% of the 44px the row used to wear).
A chat and a code session pass it only in single-pane view, because a list beside the pane already
draws the bot's face. 40px is below the 44px floor on purpose: that floor is a target's, and this is an
image — the row still stands at 44px because the leading control does.

**The line is one rule.** `barLine` (`src/lib/bar-line.ts`) answers, in this order, and the first that
answers is the whole line:

1. **The host being away** — `Host unreachable` where the device has a network, `You're offline` where
   it has none, and nothing else on the line (ADR 0071, ADR 0082).
2. **The words the thread's own live row is showing** — the `FootLine` the thread already decided
   (`threadLineOf`, ADR 0076), never a second reading of the reply. A line that carries only the count
   of subagents has no words, so it falls through: a bare number under a title reads as a count of the
   title.
3. **What the screen says when nothing is live** — a chat's bot's presence, worded by `presence.ts`'s
   own rule (`Online`, `Last seen 2 hr. ago`), and nothing where this device cannot answer for the bot
   at all.

A chat's line is therefore never empty while the device can say anything, which is the point: the bar
answers which chat this is and whether it is alive, and a hole where the line goes says neither.

**One word, drawn twice.** The kind a line is dressed in comes from `busy-words.ts`'s one rule
(`kindOf`), which the reply's foot and the bar both read, and the thread hands the bar the seed its own
row rotates from — the reply's row id where the reply draws the line, else the chat's. The bar buys no
own rotation: it is `useBusyWord(kind, seed)`, the same call the foot makes, so the title and the foot
cannot word one state differently. Only the reply's and the bar's 4s ticks can meet a few milliseconds
apart, which is a lag of one word and never a different state. The rotating word is not announced; the
plain state (`Thinking`, `Writing`) is, in `sr-only`, exactly as `StatusLine` already does (ADR 0087).

**Both lines stand.** ADR 0076's fear was two *producers* of one row — two rules that could word or
colour it differently. There is still one: the thread decides, and the bar repeats the decision it was
handed, for a different question than the row answers. The row is where a reader looks while reading
the reply, on the reply's edge, with the count of subagents riding it; the bar is where a reader looks
to know which chat this is. Neither gives way.

**The bar also trails one `…`, and its order is the component's.** A conversation's actions that mark
it or end it stand in one menu beside the ring, drawn by one `BarMenu`
(`src/components/chat/bar-menu.tsx`): what stands above the groups, the marks the screen may offer,
then the destructive pair — a separator wherever two groups meet, and a group that holds nothing drawn
as neither itself nor its rule. A caller supplies items, never an order, and the item that ends
something wears `variant="destructive"`. That is what lets five screens offer five different sets of
the same actions and still be read the same way: a reader who has met the menu on a chat does not have
to look twice on a session, a project, a meeting or a canvas.

This reverses ADR 0153's "a chat's bar holds its context and one press, and that press is its
settings", and the `…` it removed with it. That record's reason was that a chat's name, its mute, its
pin, its archive and its delete should be read in the one sheet the title opens, and a menu of the same
actions beside it would be a second door to the same room. It held while the sheet was where those
actions lived. Two things then changed. The pin and the archive were never the record's settings but a
reader's marks on it, and the sheet could offer the pin only because it unmounted — `pinSwitchOf`'s
cap reads every room's row and its Host's log, and a bar that mounted that read would do it on every
screen at once. And once the sheet is what its name says — a chat's name and its mute — the actions
have no home but the bar. A menu is then the one place they can stand in an order no screen invents
for itself.

**What each screen's menu holds.** A chat's is `Pin` (or `Unpin`), `Archive` (or
`Unarchive`) | `Delete`, each only where the screen offers it: no `Pin` on an archived chat, whose mark
no list would draw, no `Archive` on a chat nothing was said in, and no menu at all on Main. A `Pin`
that the app's book cannot hold is not a shut row — the menu does not read that book, for the reason
above — but a refused write answered with `PIN_FULL_SUBTITLE` in a toast, and the mark stays off. A
project session's is `Pin` (or `Unpin`), `Resolve` (or `Reopen`), `Discard` | `Delete`: `Resolve` and
`Discard` are offered only while the session is not discarded, since a discarded session has nothing
left to resolve and nothing left to discard. `Discard` stands above the rule beside the states a
reader sets, not with the danger rows: putting a session away reads as it did in the sheet, and only
`Delete` wears the danger tone. Its `Discard` and `Delete` each ask the host to close the session's
work in the words the sheet asked them in, each with its own confirmation. A room, a
routine's run and Main draw none at all. A mission's is `Copy`, `Markdown`, `Share`, `Reading stats`
and `Revisions`, then `Missed something?` and `Rewrite with another model` where the mission offers
them, all above the `Delete` that ends it — the same set, words and order the menu hand-built, now
drawn by `BarMenu`; its rows each stood behind a rule of their own, and only the one rule between
what the mission offers and what ends it is left.

**What it does not decide.** A code session's line keeps its own words — its repositories — and takes
no live word from the thread: its bar names what the session works in (G4), and the repositories become
its only rule when they get one of their own. The current screen counts no read misses of its own, so
it reads the chat-list pass's own answer for its bot (`chatStores` in `sync.ts`): a host that pass
could not reach says `Host unreachable` where the screen would otherwise draw presence, and a device
with no network still says `You're offline`. Project Details keeps its subtitle, and a mission's and a
meeting's line carry no live state.

## Considered options

- **Let the bar derive the words itself, from the reply's facts.** Rejected: that is the second
  producer ADR 0076 exists to prevent, and two readings of one reply can straddle a tick or a resolve
  and disagree.
- **Push the resolved word up from the thread instead of the seed.** Rejected: the word would be frozen
  between the thread's renders — the bar would say whatever the thread last drew, a token behind — while
  the seed is all the bar needs to draw the same word at the same moment.
- **Let the reply's foot give way, so the words stand in the bar alone.** Rejected: the foot is on the
  reply's edge, where a reader watching a reply looks; the bar answers a different question, so the two
  are not two answers to one (Q1).
- **A count in the bar when the line has no words.** Rejected: a number beside a title reads as a
  property of the title, and the count already has a home on the row that opens its sheet.
- **Leave a quiet chat's line empty.** Rejected (Q4): the line is a slot every screen fills, and an
  empty one under a title reads as a missing piece.
- **Keep the marks and the delete in the sheet, and no menu in the bar.** It is ADR 0153's shape, and
  it lasts exactly as long as the sheet is where a reader goes to act on a conversation. It cannot
  hold the pin on a bar, since the cap's read is too heavy to mount there, and a sheet that offers the
  pin, the archive and the delete beside a name and a mute is four ideas in one place.
- **Draw the first group's rule even when nothing stands above it.** Rejected: a rule with nothing
  over it is a line that says a group was meant to be there, and a menu of one group should read as
  one group.

## Consequences

- **The bar is no longer empty at rest.** A chat whose bot this device has heard from says `Online`;
  the `away` sweep asserted the header carried no line of its own and now asserts the same words the
  rule answers.
- **The same words stand twice on one screen** — under the title and under the reply. That is the
  decision; a reader of a short thread may read it as a stutter.
- **A session's bar stops saying what it is running.** Anyone who watched that bar for progress reads
  the reply's foot instead.
- **A 40px picture is below the 44px target floor**, because an image is not a target; the row's 44px
  comes from its leading control.
- **The thread tells its screen the line only when its words change**, so a streamed token rebuilds the
  reply and not the route's bar.
- **A pin pressed from the menu learns the cap only by being refused**, so a full book is the app's
  sentence in a toast rather than a line under a shut row — the price of a bar that reads no pin book.
- **A chat's actions are one press further than they were**: the sheet's rows stood on the sheet's
  first screen, and the menu is one press to open before one of them can be pressed.
- **A working reply with no line of its own still says what it is doing in the bar.** A thought row or
  a call's own row is saying it in the thread (ADR 0070), so the thread hands the bar no line; the bar
  takes the words the reply would be saying — the call it runs, or the state it is in — rather than
  falling to the bot's presence, which would read as idle while the thread works.
- **One clock dresses every row.** `busyWord` is the word for a moment, so `useBusyWord` reads one
  page-wide moment: two rows with their own timers drift with their mounts, and the bar over a thread
  would read one word while the foot under it read the next.
- **The current chat screen's away words are the chat-list pass's.** It counts no read misses of its
  own, so it takes the answer `chatStores` already keeps for its bot: a host the pass could not reach
  says `Host unreachable`, while `online` stays this screen's, so a device with no network still says
  `You're offline`.
- **A session with no repositories has no line.** Its line is its repositories; a session whose
  project has none, or whose repositories the plugin has not reported yet, says nothing rather than
  the bot's name, which the request took away.
- **A session's `Pin` goes through the app's pin book.** The sheet wrote the flag straight to the
  record and knew no cap; the menu writes it the way a chat's does, so a sixth pin is refused and a
  pinned session carries the clock the book orders by.
- **The head is a rule for a bar, not for every screen.** A screen that draws no bar (New chat, New
  session) draws no head, and shows its bot in the empty state instead.
