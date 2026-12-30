# Home is one tree of rooms, agents, projects and chats

**Amended by [ADR 0239](0239-a-project-s-press-unfolds-it-where-the-tree-stands-beside-it.md)**: where
the tree stands beside what it opened, a project's press unfolds the folder too.

**Amended by [ADR 0247](0247-two-rows-of-a-list-stand-2px-apart.md)**: every list of rows now keeps
the 2px gap this tree kept, so a tree row is no shorter than the list row of its kind.

**Amended by [ADR 0240](0240-home-opens-the-conversation-the-reader-left.md)**: the landing half — at a
two-pane width Home's item lane opens the conversation this device drew last, or the bot it was last
on, or the first bot, rather than an empty pane.

The app keeps three lists of the same work. **Chat** (`/chat`) is every bot's chats and rooms as one
flat band (ADR 0182). **Projects** (`/projects`) is every bot's Hermes Projects. **Code** (`/code`) is
every project session, grouped by state. A reader asking "what have my bots been doing" has to visit
all three, and none of them says how a chat, a project and a session stand to one another: a session
belongs to a project, a project belongs to a bot, and a chat belongs to a bot beside them.

The three lists are also each shaped by a control of their own — Chat's five pills, Code's state
sections and project chips, Projects' two pills — so the question is asked in three vocabularies
before any answer is read.

**The decision: Home is one screen that draws every enabled bot's rooms, chats, projects and open
sessions as one tree, and it is the app's landing screen.**

**What the tree holds.** A **Rooms** section stands above an **Agents** section, and each header is
drawn only when it holds something. A room is a row of the Rooms section, drawn as a room row is.
An agent is a **bot**: its row opens the bot's **Main** on a press, and a trailing arrow expands it.
An expanded agent draws its projects first, alphabetically, then its chats by recent activity. Every
project of the bot is a folder, even one with no open session — a folder is the project, not a filter
over sessions. A project's row press opens the project's own page; a trailing chevron expands the
**open** sessions it holds, drawn in the shape a chat's row is: a mark's column at its head, a title,
and the last activity at its end, written in the tree's short hand — `<1m`, then minutes, hours, days
and years. The head is reserved but empty at rest; while a run works it is the loader, while it waits
on the reader the alert, and when a run has finished since this device read it the unread dot. The
dot leads the row rather than standing in its age's place, which the row keeps. An agent's mark is its
bot image and a folder's its project glyph; none of them wears a disc, the mark and the words sit
half as far apart as a list's, and the child rows line up on the bot image rather than indenting under
it — only a project's sessions step in under their folder. An agent's row names how much work stands
under it (`X Projects, Y Threads`), and an unread count stands before each agent's and each folder's
fold; an agent whose fold is open, or whose Main is the item beside the tree, is shaded. A row's
press is the row's own box, and the tree's rows keep the 2px every list keeps between its rows (ADR
0247), so two rows' shades never meet while a row stands as far from the next as it did. A resolved,
discarded or archived session, and an archived chat or project, are no row of Home: the screens that
own those marks keep them.

**What Home is not.** It is not a replacement for Chat, Projects or Code. Those screens keep their
pills, their sections and their own orders, and the session that a start screen makes still opens on
Code's screen — unless the start was begun from Home, whose tree stays beside it (amended 2026-12-09,
below). Home answers a different question — how the work stands together — and a reader who
wants one list with one filter has the list that does that.

**Home is `/` and leads the sidebar.** The app's index was a doorway to the active bot's Main. It now
draws Home under the new UX; under **Bot Chat v1** it keeps the door, since a v1 sidebar carries bots
rather than the app's one list, and Home is a screen of the new layout. **Chat**, **Projects** and
**Code** stand below Home's row, where they were.

**"Agents" is Home's heading, and the domain word stays Bot.** The reader asked for it, and it names
the row a reader meets there. In code the node is `HomeAgent`, because `Agent` is already read as a
subagent (`lib/agents.ts`, the **Subagent** of the glossary), and one word for two things is how a
screen and a card start to disagree. `GLOSSARY.md` records the heading under **Agent (Home)**.

**What expands is saved on the device.** A first visit opens every agent collapsed. From then on the
set of open agents and open projects is kept locally, so a reader returns to the tree they left.
A search expands the branches it matches for the search alone and restores the saved set when it is
cleared — a search is a look, not an edit of what the reader arranged.

**What Home reads.** The three reads the three screens already make: one bot-rows read for chats and
rooms (`useBotRows`), the projects copy every bot's servers hold (`useProjectsCopy`), and the session
rows Code's screen composes (`useSessionRows`). Agents keep the sidebar's stored bot sort, computed
from that one rows read rather than a second subscription to the same tables.

## Considered options

- **Replace Chat, Projects and Code with Home.** Rejected by the reader at this stage: the three
  screens each own a control — a pill, a project chip, a session's state sections — that Home does
  not draw, and a reader who wants one of them would lose it.
- **One flat band, as Chat is.** Rejected: it cannot say that a session belongs to a project, which
  is the relation the reader is asking about, and a flat band of chats, projects and sessions would
  have to invent a row that means three things.
- **Code's state sections inside a folder.** Left out for now: a folder is a place, and a section is
  an order. The folder's sessions keep the order Code gives them, without its headings.
- **Grouping sessions by state or by project chip in Home's bar.** Rejected: it is Code's vocabulary
  in a screen whose question is not "what is running" but "what is where".
- **A second `useBotSummaries` subscription for the agent order.** Rejected: every streaming write
  would run it twice on a wide screen, and the facts it needs are already on the rows Home reads.

## Consequences

- Home costs three reads where each old screen costs one. It uses their existing bounds and adds no
  read of its own; a seeded large account's first paint is measured before the screen is called done.
- Two bots on one connection share their projects, so the same folder can stand under both. A
  folder's sessions are the bot's own, so the two rows do not say the same thing.
- A chat opened from Home is drawn beside Home's lane. A cold reload of `/c/<id>` carries no state,
  so it opens beside the list that holds it, as it does today (ADR 0182).
- **A start made from Home stays in Home's item lane (amended 2026-12-09).** A chat, a session or a
  room begun in Home's start screens lands beside the tree it was begun from, not beside the Chat or
  Code list whose record happens to hold the new thread. The lane travels with the state a start
  hands over, and the thread keeps it when it clears what it took. A reload keeps it too, since the
  browser carries an address's state through one; an address opened cold — a notification, a copied
  link — carries none and lands beside the list that holds it, as before.
- The "Agents" heading is not the glossary's word for a bot. The scoped entry says so, and the code
  keeps the two apart.

**Amended: the chats and a folder's sessions stand in one ladder, and a row's head is no longer empty
at rest.** [ADR 0239](0239-a-list-stands-pinned-waiting-ready-running-idle.md) takes back "then its
chats by recent activity" and "The head is reserved but empty at rest": a chat and a session stand
pinned, then waiting, then ready, then running, then idle, and a row at rest leads with a dotted
circle — with the pin where the reader pinned it and a green pull request's arrow where a session is
Ready. Everything else here stands.
