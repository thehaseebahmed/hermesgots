---
status: accepted
---

# A bot's Main is a Gots chat of its own

**Supersedes [ADR 0160](0160-a-bot-s-main-is-its-host-s-bot-chat.md)'s shared Main and
[ADR 0252](0252-a-main-is-minted-as-the-host-owner.md)'s mint, and amends
[ADR 0361](0361-a-bot-s-chat-opens-its-main-minted-when-missing.md)'s minting rule.**

A bot's Main was the profile's Hermes Bot Chat, so every list answer had to find it in `state.db`,
mint it through Hermes's private gateway API as the host owner, and follow it whenever that row
changed. A probe of one bot across three list answers held two different Main ids: the host's
`bot-1` when its Bot Chat existed, and Gots's own `gots-main-` session when the host's was archived.
Keeping track of Main meant tracking Hermes's row, its title, its owner and its archive, none of
which Gots controls.

**The decision: a bot's Main is a Gots chat of the bot's own.** The plugin mints one record into its
own chat store (`chats.own_main`) under a session id derived from the store's path
(`chats.own_main_id`), and every list answer lays exactly one record flagged `main` over it
(`chats.carrying_main`). It never resolves, mints, re-owns or adopts Hermes's Bot Chat. The record is
minted once and stays the bot's Main for the bot's whole life, while Hermes's Bot Chat appears,
changes or is archived.

The plugin is the one writer of this chat, and it is an ordinary Gots chat: a `gots-` session that
runs over the API server's normal run path, with the deltas, approvals, questions and steering every
other chat has. The delivered-run projection in `bot_chat.py` therefore serves only chats an earlier
build bound to a host Bot Chat, and stays until those records go.

On upgrade, `carrying_main` retracts the flag from every other record and dates the retraction past
the record it was, so a device that synced the old Main applies the change. The old Main record — the
host Bot Chat's — keeps its history as a side chat; Hermes's Bot Chat itself stays what it is in
Hermes's own surfaces.

## What this costs, said plainly

- A bot whose Main was the host Bot Chat gets a new, empty Gots Main. Its old conversation stays as a
  side chat in Gots and remains the bot's chat in Hermes Desktop and the TUI.
- The Desktop's Bot Chat and Gots's Main are now two conversations. The two apps no longer share one
  thread for the bot's Main.
- The old side chat points at a host local session, so sending in it still goes through the
  delivered-run projection.

## Considered options

- **Ask Hermes to mint the Bot Chat through its public API** (`POST /api/sessions` titled `Bot
  Chat`, the route `hermes peer dm` uses). Rejected: Main would still follow Hermes's row, still move
  when the row changed, and still be a local session whose turns need the `bot_chat.py` projection.
- **Keep the host Bot Chat and accept Main changing when Hermes changes it.** Rejected: that is the
  difficulty being removed, and the app's Chat opens whatever record carries `main`.
- **Leave the old Main record flagged.** Rejected: Gots would answer with two Mains, and the app
  reads one flag.

## Consequences

- `sessions.bot_chat`, `sessions.mint_bot_chat`, `sessions.reown_bot_chat` and the host Bot Chat
  reader are deleted. `sessions.list_state` answers the archive and pin flags alone.
- `plugin/routine_target.py` names a bare `gots` ref's session from the Main record, else the bot's
  own Main session id. `plugin/search.py`, the archive refusal and the batch archive read the own
  Main too.
- `sessions.chat_kind` answers `app` or nothing: Main carries the app's id prefix, so it needs no
  ancestry rule of its own.
- `plugin/bot_chat.py` still projects a delivered turn for a chat an earlier build bound to a host Bot
  Chat.
