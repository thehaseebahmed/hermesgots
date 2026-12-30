# A canvas has two screens, and each one has its address

A canvas was one screen with its session folded over it: a 412px lane beside the page on a wide
screen, and on a phone a sheet raised from an Edit pill at half height and dragged to full. The
session had no address of its own, so back from it was the app's back, a reload landed on the page,
and a message being typed had half a screen to be typed in. **A canvas now has two screens — the
preview, at `/canvas/:id`, and the edit screen, at `/canvas/:id/edit` — each with an address, one
header row drawn by both, one 44px control named for the screen it goes to, and a head that leads by
how the reader arrived.**

**Amended 2026-11-13**: the head's first control follows the arrival rather than the width, and the
44px a thumb is given belongs to the block — the title with its line — rather than to a box drawn
round the title's words. The decision above holds: two screens, two addresses, one row. What changed
is the row.

**Amended 2026-11-16**: that one rule now holds on both screens. The chat was the exception — once a
canvas had a version its head led with the drawer, and its back press answered with the preview — on
the reading that the `Preview` corner was already a control for leaving it. The corner is not: it is
the way to the canvas's other screen, one control to a page beside a chat, so it never decides what
leads the row. A head follows the arrival, and the screen's guard is the same move, so the press goes
where the leading control does: back to the list a reader came from, or the app's own press where the
app opened the canvas itself — a sidebar row, a pinned canvas, an address opened cold. The rejected
alternative below is reversed by this amendment.

**Amended 2026-11-16, on the page that isn't there yet**: a canvas whose bot has not written the
first version has no page to draw, and the preview says so in an empty state of its own — the frame
icon the app's Canvas entry wears, at the chat list's own size and tone, centred in the pane over the
line "Canvas is building…", in one block it draws for the three lines it has to say: reading the
record, the bot building it, or a bot this device cannot reach. The building line is a canvas with no
version's alone — one that has a version and whose page is still being read says it is reading, since
the bot finished that page long ago — and a canvas the host calls gone, and a page that failed or
keeps leaving, are errors rather than empty pages and stay plain lines. The edit screen says nothing
about the build. It is the chat, and on a phone it is the only screen a canvas with no version has, so the
line about the build sat over the only thing that screen draws. A phone is sent to the edit screen
before it draws a page, so it sees the empty page only in the frame between a cold open and that
replacement, which is what the two addresses already cost.

**Amended 2026-12-02, on the line while a page is read**: that empty state now says "Loading…" where
a canvas with a version and a page still on its way is drawn in it. "Reading the canvas…" claimed an
act and named nothing of what was being read, and the pane it stands in is drawn only where there is
nothing to draw yet — a record whose page has not arrived, or one no version has been written of — so
the words are a statement about the wait rather than about the canvas. The rule above holds: a
canvas with a version is never called a build while its page is on its way, and a bot this device
cannot reach still says so in its own sentence. What changed is the one line the wait is said in.

**Amended 2026-12-02, on the two heads' actions**: the page's head carries no Undo, and nothing
stands in its place. A version's way back is the lane's version card — Preview the kept version, then
Restore, which copies it forward as the next one (ADR 0177) — one step further than the head's button
was, and reached from the chat where the reader who wants it is already typing. The canvas's own
actions — Pin, Archive and Delete — live in the chat screen's head alone, as a `…` after the Preview
corner, because the page head's title is already the options door and a second door on the same head
would be two answers to one question (G7, G9). `CanvasOptions` keeps the mark and name block, the tool
grants, Back up to a wiki and Export, and the delete's question travelled with the `…` row that opens
it. The one consequence to name: on a wide screen, where the edit address folds into the canvas's
own, that head is the page's, so the actions are a phone's — a wide reader manages the canvas by
narrowing, or from a phone.

**Amended 2026-12-08, on the hierarchy and the pane**: the canvas list is the last feature list not
drawn on the app's list pattern, and the canvas's two screens were the only ones that replaced their
list and flipped between two siblings. **So the list keeps its lane wherever one fits**
(`useCanvasPane`, beside `useFeaturePane`), and the canvas's two screens are that lane's item: back
is a rung of a hierarchy — list, page, chat — rather than a flip between equals.

The three tiers are stated, and they are the whole rule:

- **A phone**, below `useSplit` (1024px with the sidebar as a rail, 1280px with it open), draws one
  screen at a time. The tile pushes the page; the page's pencil pushes the chat; the chat's one
  leading control is the page, and the back press runs the same function.
- **The split width**, `useSplit` but not `useSplitWide`, keeps the list in its 412px lane and swaps
  the page and the chat in the item pane. The head is the page's, or the chat's — never the list's,
  and never two of them.
- **A large display**, `useSplitWide` (1440px with the sidebar as a rail, 1600px with it open, so
  412 + 412 + at least 400 fits beside it), draws list | page | chat, and **one head spans the page
  and the chat**, because the two are one item. The edit address folds into the canvas's own there.

**The `Preview` corner is gone, and the flip is a child navigation.** The page pushes
`/canvas/:id/edit` and the chat leads back with the page, so the two are a rung apart rather than the
same rung twice: a canvas the list opened retraces list → page → chat, and back pops one rung at a
time. The chat's leading control is the page when the canvas has a version and the list when it has
none — a step where the page stands behind it, and a replacement where it does not, which is the
address the preview itself replaced on a phone. **The version-0 back rule follows from that**: a
canvas with no page leads with the list, the first version makes the page its lead, and a reader sent
to the chat by the canvas's own address has the page drawn in that entry's place — so the press after
it is the list.

The edit screen is a phone's. A wide screen already has room for the session in a lane on the left of
the page — the canvas's header above it in the same column, the page filling the pane to its right —
so the edit address folds into the canvas's own address there, in place, and no flip is drawn: the
lane is the desktop's, and a second layout for it would be two ways to do one thing. A canvas that
has no version has nothing to preview, so the preview replaces its own address with the edit one on a
phone — a replacement, never a push. A pushed default would leave the page behind it, and back
would land on the page and be sent to Edit again.

Back is what the addresses are for, and both screens answer it the same way: each guard steps back to
whatever opened the screen, as a list's own child does, and a press with nothing behind it is left to
the app, which arms its exit. Flipping to the preview replaces the edit entry: the page stands where
the chat stood, so back from either screen leaves the canvas rather than ping-ponging between them.
The version decides when the `Preview` corner is drawn: absent while the bot is building, present from
the first version, from the same live read the frame is drawn from, so nothing has to be reloaded to
see it.

The list's create opens the canvas's own address and lets that one rule decide the screen: a canvas the
bot has not finished has a session to read and no page to look at, so a phone forwards to the edit
address and a wide screen stays on the lane. One owner decides, so the create cannot disagree with a
link.

The head leads by how the reader arrived, because the row is where a reader looks for the way out of a
screen. An address the browser opened, a sidebar row and a pinned canvas are the app's own entry:
nothing stands behind them, so the head leads with the drawer the sidebar is collapsed into — and on a
wide screen, where the sidebar stands, with nothing at all — and the back press is the app's, which
arms its exit. A screen the canvas list opened leads back to that list, and the same press steps
there. The `Preview` / `Edit` corner is the way to the canvas's other screen, never a way out of the
screen the reader is on, so it does not decide the left of the row. The thumb's 44px is the block's —
the title with the line under it — so the line sits as tight under the title as in a code session's
head, and a press on either line, or beside a short title, opens the canvas's options. One component
decides both, so the two screens cannot disagree about the row they wear.

The one thing a phone cannot do on a single screen is tap the page, so pointing is a round trip. The
edit screen's `+` sends the reader to the page with pointing armed, the page outlines the element
under the finger, one tap answers it, and the app returns them to the chat with that element as a chip
above the field — removable with its own cross, or carried by the next message. The element rides a
small hand-over keyed by the canvas and taken once, so a point the reader removed cannot come back.

**Amended 2026-12-08, on the head's marks**: both of the canvas's heads now carry the canvas's own
actions — Pin, Archive and Delete — drawn by one `CanvasMenu`, with the delete's question and the
sentence it leaves travelling with the row that opens it. The page's title is still the options door,
so a head holds one door to the sheet and one to the actions rather than two of either; at a display's
width, where one head spans the page and the chat, that head is where they stand. The way to the chat
moved with them: the page's pencil is gone, and *Edit canvas* is a row of the options sheet — absent
at a display's width, where the chat already stands beside the page. The consequence the 2026-12-02
amendment named is reversed with them: a wide reader no longer manages the canvas by narrowing.

The head takes the bar's wide form (ADR 0228's `wide`), so its ends stand on the item pane's corners
rather than a chat's 672px column: the title begins on the page's own edge and the marks end on the
chat's. A page fills its pane, and the bar over it does too.

The line under the title now says one state at a time, in one order: the host being away, a plan
waiting on the reader's OK in the warning ink, a build at work with its spinner, and only then the
bot's name and a slow read's Syncing. No version is named anywhere: the page is always the latest,
and the host's versions are its own record (ADR 0232). It is a statement, never a control: the title
block's press is the options, and the answer to a waiting plan is the card in the chat below.

**Amended 2026-12-09, on what the tiers supersede**: the paragraphs above that the tiers replace are
kept as history and no longer hold. The 2026-12-02 amendment on the two heads' actions is superseded
by the head's marks: both heads carry Pin, Archive and Delete, and a display's width draws them in
the one head over the page and the chat. "The edit screen is a phone's" is superseded by the split
tier: the split width keeps the edit screen in its item pane, and a large display draws list | page |
chat. "Back is what the addresses are for" and "The head leads by how the reader arrived" are
superseded by the hierarchy: there is no flip and no `Preview` corner, a phone's page leads to the
list at any history — the browser's own entry included — and the chat leads to the page when it has
one and to the list when it has none. At the split width and a large display the list stands beside
the page, so the page's head leads with nothing; the drawer is not a canvas screen's way out.

## Considered and rejected

- **A mode on one screen, held in state or a query parameter.** Cheaper, and it fails the thing the
  address is for: a reload and a deep link land on the wrong screen, and the app would carry a second
  way of moving between screens beside its router.
- **Keeping the sheet and enlarging it.** The sheet is what the request was about: half a screen for
  typing, and no address to come back to.
- **Making `/canvas/:id` the edit address and `/canvas/:id/preview` the page.** It inverts the default
  that every tile, every sidebar row and the `/c/:id` redirect already point at, and makes a versioned
  canvas's first paint wrong.
- **A back arrow on the edit screen once the canvas has a version.** Reversed 2026-11-16. The corner
  control goes to the canvas's other screen, which is a different move from leaving the one the
  reader is on, and the left of the row is where a reader looks for that move — so the arrow is
  drawn there, following the arrival as it does on the preview. Counting the two as one control for
  one move made the corner the way out as well as the way across, and had the chat's back press
  answer with the preview rather than with the step the leading control takes. (The hierarchy of
  2026-12-08 reverses this again: the chat is a rung under the page, so its arrow is the way back,
  and there is no corner.)
- **Arming the page under the chat.** Keeping the frame behind the edit screen, outlined and tappable,
  would save the trip — and it is the sheet again: a page half-covered by the screen that exists to
  replace it.

## Consequences

**Amended 2026-12-09**: the flip, version and undo consequences below are superseded by the hierarchy
and ADR 0232. Pushing the chat unmounts the page, so anything the page kept only inside itself — a
half-typed field, not its data on the host — is gone when the reader returns; the reader's scroll
position returns, and no version is drawn. The app has no version card, no Preview and no Undo: a
canvas shows its page, and the page is always the latest.

- Flipping unmounts the frame, so anything a canvas kept only inside its own page — a half-typed
  field, not its data on the host — is gone when the reader returns. The version and the reader's
  scroll position are what return.
- Pointing from the edit screen costs that trip, and the page is drawn again on the way back: the
  frame's own unsaved state does not survive it, as it does not survive a flip.
- The phone's header now carries back, the title and the marks in one row, and the way to the chat is
  a row of its options rather than a corner of the head. The page's head carries no Undo, so the one
  thing the row gave up is a version's button; the version cards take it back.
- Undo costs two steps where it cost one — the chat, then a version card's Preview, then Restore — on
  the screen where a mistaken edit is the reason to reach for it.
- The canvas's actions stand on both of the canvas's heads, so they are reachable from either screen and
  from the one head a large display draws over both (amended 2026-12-08).
- A reader holding the address of a canvas that never got a version now lands on its session rather
  than its page. A plugin older than this change still answers that address, so an old link opens
  the page it always did.

**Amended 2026-12-09, on the list and the sheet**: the Canvas list draws rows rather than picture
tiles, flat and in name order, and the screen that makes a canvas is its own address, `/canvas/new`
(ADR 0234). The sentence above that puts the way to the chat in the sheet no longer holds: the page's
head carries Edit to the left of its `…`, and Export is a row of that menu, so the sheet is the
canvas's record and nothing else.
