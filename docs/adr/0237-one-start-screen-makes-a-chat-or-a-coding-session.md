# One start screen makes a chat or a coding session

Starting a chat and starting a coding session were two screens with the same top half. `NewChatScreen`
(`/new-chat`) picks a bot, draws its face and line, keeps a draft and makes a chat on the first send
(ADR 0186). `NewSessionScreen` (`/code/new`) picks a bot, draws its face and line, keeps a draft, and
adds a project pill, the project's repositories and a mode before it makes a session. Both hold the
same picker, the same composer, the same handover of the first turn, and two copies of the rule that
a screen with no record yet writes nothing until the first send.

The only thing that distinguishes the two outcomes is **whether a project is chosen**: a session is a
chat in a project's worktree. Two screens said that choice twice, once by existence and once by a pill.

**The decision: one start screen at `/new` makes both, and the project choice is the mode.**

The screen opens on a **chat**. Its project control reads **Chat**, and the popup it opens lists Chat
first, then the bot's projects; choosing a project turns the screen into a session — the project's
repositories appear under the bot's face, the mode control joins the composer, and the first send
starts the session in the chosen folders — and choosing Chat again clears the project and takes the
screen back to a chat. A project chosen before the screen opened (a project chip's filter) opens it in
session mode, which is the reader's stated intent. The remembered project is no longer applied on
open: a chat is the default, and the remembered repositories still apply once a project is picked.

**The project picker is a popup, not a drawer.** From 1024px the pill opens a menu beside itself, the
way the composer's model pill does (ADR 0145's popup rule): a small pick made from a button should not
move the eye across the screen for one tap. Below 1024px it keeps the bottom sheet every popup is. Its
rows are **pick rows** in a **pick group**, since it lists project names rather than drawing the
Projects screen's own row in a sheet. A project's row is one line — its name — and a row that cannot
start a session says why behind a muted info mark at its end, on a press or a hover: a clone that
failed or is still cloning, or a project with no repository to work in. A repository line under every
name turned a list of choices into a list of cards, and a line under the three rows that cannot start
made those rows the only ones that said anything at all.

**The old addresses go.** `/new-chat` and `/code/new` redirect to `/new`, and the feet of Chat, Code
and Home all open it. One screen means one place the composer, the draft and the first-send rule live.

## Considered options

- **Keep two screens and share a component.** Rejected: the shared component would be the whole
  screen but for one branch, and the two addresses would keep two drafts, two back rules and two
  e2e flows for one decision.
- **A segmented Chat / Code switch above the composer.** Rejected: the project *is* the switch. A
  second control would let the two say different things, and a reader in Code mode with no project
  would have a mode that cannot start anything.
- **Opening on the remembered project, as `NewSessionScreen` did.** Rejected: a reader starting a
  chat would land in session mode and have to clear it, and the reader asked for a chat by default.
- **Keeping the side drawer on large screens.** Rejected: it is one tap from a pill, and the app
  already has the menu form for exactly that shape of pick.
- **A New room on the same screen.** Left out: a room picks its members, not a project, and the Chat
  list's foot already asks which bots.

## Consequences

- `chat-message` and the component tests that drive `/new-chat` and the project sheet are rewritten
  against `/new`. `test-project-sheet` loses the screen it mounted and gains the picker's own rows.
- Starting a coding session takes one tap more than it did when the remembered project opened with
  the screen. The project a reader last worked in is still one press away and still remembered.
- A project chosen from Code's foot no longer opens beside Code's list as a page of Code's: the
  screen is Home's item under the new UX. The press still carries where it came from, so the list the
  reader left keeps its lane.
