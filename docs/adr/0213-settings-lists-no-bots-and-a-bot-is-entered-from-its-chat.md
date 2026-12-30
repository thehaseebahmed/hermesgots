# Settings lists no bots, and a bot is entered from its own chat

[ADR 0151](0151-a-bots-row-says-its-state-not-its-chats-words.md) put every bot on the Settings menu,
a row each carrying its connectivity dot and its state, and a `Link a bot` row under them.
[ADR 0211](0211-a-bots-door-opens-only-the-hosts-chat.md) made a bot's door open only the chat its
host publishes. Living with the two showed what the menu had become:

- Settings was two screens in one. Half of it was a list of bots, which a reader opened to reach a
  bot; half was the app's own settings, which have nothing to do with a bot.
- A bot's page — the page its address and key, its model and its mute are set on — was reached from a
  menu that said what the bot's state was and nothing about the conversation it is for.
- Linking stood at the foot of that list, where a reader who had just opened the Chat screen had no
  reason to look, and where the row read as one more bot.

**The decision: Settings is the app's settings; a bot is entered from its own chat; the Chat list
links one; and a bot whose chat cannot be made lands its settings.**

**Settings lists no bots.** The menu is the app's own rows — account, appearance, dictation,
notifications, community, local data, developer — and no bot's row, no online dot and no `Link a bot`
stand on it. The per-bot state that dot carried is said where the bot is read: its presence is the
line under a chat's title, and its plugin's version and an out-of-date banner stand on its page.

**A bot is entered from its Main chat's header.** The bar over a bot's own conversation is titled with
the bot's name, and its title is the press onto `/settings/bots/<bot>` — the page the menu used to
open, now reached from the conversation itself. That holds under either layout, so one record is
named and pressed one way wherever it is drawn. Nothing else of the Edit sheet follows a Main: its
title is Hermes's, its place is permanent, and no surface renames, pins, archives or deletes it
(ADR 0182) — and the sheet that used to open for it, under the Chat list's layout, is no longer mounted,
so **a Main can no longer be muted**. The bot's own **Mute notifications**, on its page, stands: it
mutes every push from the bot rather than one conversation's.

**`Link a bot` stands in the Chat list's `…`.** The bar of the app's one Chat list gains the `…` it did
not have, holding one row: `Link a bot`, which opens the sheet setup's last step draws. The list is
where a bot's face stands, so it is where a reader who wants one more looks. Setup keeps its own last
step, which is the only way in on a device that holds no bot at all.

**A door that cannot mint a Main lands the bot's settings.** [ADR 0211](0211-a-bots-door-opens-only-the-hosts-chat.md)'s
order is unchanged — the Main this device holds, else the host asked once, else nothing opened — but
its last case now says its one sentence and lands `/settings/bots/<bot>` rather than the list the
reader could only be lost in. With the menu no longer listing bots, that page is the only way to put a
bot's address and key right, so a door that withheld it would lock a reader out of their own bot. The
door asks under both layouts for the same reason: the page is what a failed mint lands, and a layout
cannot be the thing that decides it.

## What this costs, said plainly

- Under Bot Chat v1 the sidebar has no Chat row (ADR 0182), so the `…` that links a bot is not in that
  layout's navigation. A v1 device reaches `/chat` by address, and a bot with no Main lands its
  settings with no link row in reach.
- The Settings menu loses each bot's online dot and out-of-date line. Presence is still the line under
  a chat's title and the sidebar's own rows; the plugin's version and its banner are still on the
  bot's page.
- A bot's settings, landed on from its door, backs onto the Settings menu on a phone — a screen that
  no longer lists the bot it is about.
- A Main can no longer be muted as one conversation, which is intended: its mute is the bot's.

## Alternatives considered

- **`Link a bot` on a chat's `…`.** Every bot's chat has one, and a Main has none under Bot Chat v1;
  a conversation's menu is about that conversation. The Chat list is the screen the bots stand on, so
  the row belongs there.
- **A Settings section of its own holding only `Link a bot`.** A section of one row, one press deeper
  than the menu it left.
- **Landing the Chat list with the error, as before.** Rejected: with no bot row on the menu, the
  reader had no way to the page that could fix the bot, and a locked-out reader is a bug.
- **Opening the bot's page from the title under v1 alone.** Rejected: one record drawn two ways, and
  the layout a device kept would decide whether its own bot could be configured. The mute that went
  with it is the cost, and it is a smaller one than a bot with no page.
