---
status: accepted
---

# The sidebar is what you pinned and an inbox

**Supersedes [ADR 0276](0276-a-routines-answer-lands-in-a-chat.md) where a routine's answer is written
into the bot's main chat by default, and [ADR 0320](0320-today-is-the-one-home-of-a-wait.md) where
Today is the home of a wait.**

Today listed a bot's whole day under the places: what waits, works, runs later, rests and is done. Most
of it asked nothing of the reader, and it buried what did. Meanwhile a routine's answer was written into
the main chat, between the turns of whatever was being said there, where it read as part of a
conversation it had no part in.

**Under the places stand two lists.** *Pinned* is the threads the reader chose. *Inbox* is what they
haven't dealt with: threads that wait on them, then what routines answered. A wait keeps its place at the
top because its prompt runs out in minutes; the rest of ADR 0320 (time left, a prompt that ran out, one
home for a signal) holds, with the inbox as that home. Work that is going, resting or done is counted on
the places and listed on their pages.

**The plugin keeps the inbox** (`inbox.py`, feature `routine_inbox`), so an answer is there with the app
closed and read once for every device. `deliver: gots` and `gots:main` both mean the inbox now, so stored
routines need no edit. `gots:<chat id>` still writes into that chat as ADR 0276 has it, because the reader
named it, and a ref naming no chat goes to the inbox rather than being lost.

**A conversation starts from an answer, and only when the reader speaks.** The bot can't see the inbox from
its main chat, so a follow-up there would be about words it doesn't have. An answer's page carries a box;
its first message makes a thread whose transcript begins with the answer, as the bot's own row, and the
turn runs over that. Nothing is made by opening or reading.

## Considered options

- **Continue the run's own session.** Rejected: Hermes refuses a turn on a cron session, and its
  transcript carries the routine's prompt and tools rather than a conversation.
- **Quote the answer into a new thread's first message.** Rejected: the reader's message would open with
  a page of text they didn't write, and the bot would read its own words as theirs.
- **Make the thread when the answer is opened.** Rejected: most answers are read and left, and each would
  leave an empty thread in the list.
- **Write the answer to both the main chat and the inbox.** Rejected: the interruption is what this
  removes, and one answer would be unread in two places.

## Consequences

- The bot no longer has its routines' answers in its main chat's context.
- An app older than the plugin shows no answer in the main chat and has no inbox: it still gets the
  notification, and the answer stays in the routine's runs.
- Today's *Done* check and its fold leave the sidebar; a thread is archived or resolved from its own
  menu or its list.
