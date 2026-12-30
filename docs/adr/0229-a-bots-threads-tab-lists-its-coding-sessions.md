# A bot's Threads tab lists the coding sessions it is running

[ADR 0219](0219-a-bots-profile-is-its-own-screen-and-its-settings-are-advanced.md) gave a bot's profile
five tabs and said the first draws "the bot's chats and rooms as every list draws them". That sentence
was true of every chat list, and it left out the other half of what a bot does: the coding sessions it
runs. A session is a bot's work as plainly as a chat is its words — it carries the bot's `profileId` —
but it lives on Code's screen under its project, and
[ADR 0153](0153-a-bot-s-list-is-the-way-into-every-conversation.md) kept it there ("a project session
and a canvas still answer to Code's and their own panes"). So a reader asking a bot's profile what the
bot was doing saw its conversations and nothing of its work, and had to leave for Code to find out.

**The decision: a bot's Threads tab draws the coding sessions that bot is running beside its chats and
rooms, each as Code's own row.**

**One list, two kinds of row.** The tab still heads its rows by when they moved, newest first. A
session's clock is its last activity — the one its Code row reads — so chats and sessions fall under
one day's head by one rule, and a session is drawn by `SessionItem`, not by a second row invented for
this tab: its state (a spinner working, a warning waiting, its pull request's arrow), its project's
name and its unread dot read exactly as they do on Code. A press opens the session at `/c/<id>`, which
is Code's own screen wherever it was opened from.

**Only what Code's All pill keeps.** A resolved or discarded session is put away in Code and is no row
of the tab, as an archived chat is no row of it; Code's list is where either stands. The tab's empty
sentence now means what it says: it is drawn only when the bot has no chats, no rooms and no sessions.

**No row wears the bot's face.** A row's corner carries the bot it belongs to because a list may draw
rows of many bots ([ADR 0182](0182-one-chat-list-for-every-bot.md), [ADR 0192](0192-a-chat-row-gives-the-disc-to-its-icon.md)).
Nothing on this tab is another bot's, and the profile's own face stands over every row — so a face on
each would be the same face repeated, and the corner is left bare on the chats' rows and the
sessions' alike. A row that opens from here still opens the same screen it opens from Code.

**The tab composes the two; `chat-rows` is not taught sessions.** That query is the one every list
reads — the Chat list, the sidebar's bots and a bot's side chats — and a coding session is no chat of a
bot's (`listsAsChat`). Teaching it sessions would put them in every list, and each would then have to
leave them out again. The profile is the only screen that wants both, so the merge is its own, over
the rules that already exist (`compareChatOrder`, `threadGroups`, `lastActivityAt`); the sessions read
takes the bot it is for (`useSessionRows(undefined, { bot })`), so opening a profile asks that bot's
host for its projects and no other's.

**Amended 2026-12-10: the tab's press keeps the tab's lane.** This ADR said a press opens the session
at `/c/<id>`, "Code's own screen wherever it was opened from". The reader who opened it from a bot's
**Threads** tab had to leave the bot for the Code list, while the same press from Home's tree, from a
project the tree opened and from the Projects list now keeps the list it came from (ADR 0236). A
session's press from this tab carries the bot (`lane.ts`'s `botLane`), and `useBotChatsPane` seats that
bot's **Side Chat List** beside the session under Bot Chat v1 — the tab is a screen of the bot's own,
so the bot's list is the lane it stood in. The record stays the authority: the list is seated only when
the press names the bot the session's record belongs to, so a link naming another one seats nothing, and
under the new UX — where no bot's list stands on screen — Code's list takes the session as before.
