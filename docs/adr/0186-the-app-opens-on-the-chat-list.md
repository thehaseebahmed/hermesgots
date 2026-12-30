# The app opens on the Chat list, and New chat is a screen of its own

**Supersedes [ADR 0182](0182-one-chat-list-for-every-bot.md)'s "The foot picks a bot before it starts
anything", which now holds of New room alone.**

ADR 0182 gave the app one Chat list and left two things unsaid: where the app opens, and how a chat is
started from a list that has no bot. The launch was the last informal door — `/` still handed over to
the active bot's Main — and New chat still asked which bot first, as New room did then. This record closes
both.

**Under the new UX the app opens on the Chat list.** `/` is replaced by `/chat`, so the first thing a
reader sees is the list of every enabled bot's chats and rooms, and the sidebar's Chat row is the way
back to it. A bot's **Main** is reached at its address, `/b/<bot>` — the door ADR 0182 said it has —
rather than being what the app opens onto. Bot Chat v1 is untouched: there `/` still hands over to the
active bot's Main, because a bot opening on its Main is what that whole layout is.

**New chat is a screen of its own, at `/new-chat`.** Chat's foot puts it in the list's place as a push,
so the list stays the rung behind it and a reader can reload the screen. The bot is picked above the
composer, the way New room seats its bots: the enabled bots in the picker's own order, opening on the
last bot this device picked and, on a first run, the first bot that list offers — never the oldest
record `getActiveProfile` falls back to. A pick is held on the screen and written beside it as the
device's active bot, so a send that follows at once is the new bot's chat; the face, the line and the
draft are keyed to the bot, so a pick moves all three.

**Nothing is written until the first send.** The press makes no chat, no draft and no row: the screen
is a **Blank chat** — chat-next's surface with the picker in its composer's box — and its first send is
what calls `beginChat` and puts the chat's address in this one's place, handing the message over as the
chat's first turn (ADR 0110, ADR 0096). A reader who opens New chat and leaves leaves nothing behind,
as a reader who opens New room and leaves already does.

**The foot asks of New room alone.** New room still opens the bot sheet over the list and carries the
pick to the room screen, which is what makes the room. That sheet has one thing to ask about now, so it
says New room and `BotChooser` no longer takes a title. (2026-12: `BotChooser` is gone — New room opens
the room screen, whose seats pick the bots, ADR 0258.)

**What this costs, said plainly.** New chat used to land a chat, empty; it now lands a screen, and a
reader who types and leaves leaves a draft rather than a row. `/new-chat` takes the whole width at the
split width, as `/new-room` does, so the list is not beside it while the first message is written —
back returns to the list it came from. A pick changes the device's active bot, so it also changes which
bot a later New chat, section or blank opens on, and a draft belongs to a bot, so words typed for one
are not in the field after a pick. The bot the screen opens on may have no server, so New chat can meet
a reader with the setup copy until they pick one that answers. And under the new UX a Main has no door
in the app at all, only its address.
