# A Main is minted as the host owner, and one minted as Gots is moved aside

**Superseded by [ADR 0368](0368-a-bots-main-is-a-gots-chat-of-its-own.md):** the plugin no longer
mints or re-owns Hermes's Bot Chat for Main.

**Amends [ADR 0160](0160-a-bot-s-main-is-its-host-s-bot-chat.md)'s mint, whose rule stands:** a bot's
Main is its host's Bot Chat, and where the host has none the plugin asks the gateway's own creation for
one.

ADR 0160 handed that creation an actor whose subject was `gots-main`. Hermes stamps the subject that
minted a local session as its owner, and `SessionAuthority.authorize` refuses every write into a local
session from anyone else (`same_owner(source.user_id, actor.subject)`, with only `session:operator`
past it). Hermes is single-user: the Desktop, the TUI and a dashboard login all act as one subject,
the host owner (`gateway.owner_identity.host_owner_subject`, a POSIX user's `uid:<n>`). So a Bot Chat
Gots minted answered `permission_denied` to the user's own surfaces, for good: Hermes never moves a local chat off the title (`displaceable_bot_chat`
answers None for every `local-` row), and nothing else frees it.

It surfaced as a bot whose chat "died": a gateway restart ends a viewerless session
(`startup_orphan_reap`), and the refusal read as the reap's. The reap is not the cause. Hermes treats it
as an accident (`_RECOVERABLE_END_REASONS`) and the next admitted turn reopens the row
(`reopen_local_session`). Run against Hermes v1.0.0's own authority, a chat minted as `gots-main` is
refused to the owner reaped or not; minted as the owner, it takes both the owner's turns and Gots's,
reaped or not.

**The decision: the mint acts as the host owner, and a chat an earlier build minted as `gots-main` is
moved aside once and the owner's own minted in its place.**

- **The mint's subject is the owner's** (`sessions._owner_subject`): `host_owner_subject`, else the
  managed worker's `owner_worker_subject` it wraps on a host from before that module. `gots-main` stays
  the transport label, which names the caller and grants nothing. A host that names no owner is not
  minted on: Main falls back as it does on a host with no creation at all.
- **A Main stamped `gots-main` is moved aside** (`sessions.reown_bot_chat`), paced like a mint. The move
  is Hermes's own step for a title a delivery can never adopt: `retitle_canonical_bot_chat`, the write
  `_displace_bot_chat` makes, under the authority's titled-create lock and off the owner loop. The chat
  keeps its id and its history, unhidden as `Bot Chat (Gots <id>)` beside the chats Hermes moves aside
  as `Bot Chat (<source> <id>)`. The owner's own is then minted, and becomes Main; the old record stays
  a side chat, as every retired Main does (ADR 0160).
- **Only Gots's own stamp is moved.** A chat the owner or another surface minted is never touched: the
  move is asked only for a row whose owner is `gots-main`, and only while it is still titled `Bot Chat`.

## What this costs, said plainly

- A bot whose Main Gots minted gets a second conversation the first time a plugin with this change
  answers its list: the old one keeps its history as a side chat, and the bot's Main starts empty.
- A host that cannot move a title (no `retitle_canonical_bot_chat`) keeps the misowned chat as Main. Gots
  can still write it, the owner's other surfaces still cannot, and the move is asked again each window.
- The move writes a title on a list read, which ADR 0160 kept read-only. It is one write per bot for
  good, through the store's own call, and a profile whose chat the owner minted never pays it.

## Alternatives considered

- **Re-stamping the old chat's owner.** The owner is part of a local session's id (`local-` plus a hash
  of the profile, the owner and the request), so re-stamping it breaks the binding Hermes validates
  every restore against.
- **Reviving the reaped chat** (clearing `ended_at` and `end_reason`). Hermes already does it on the next
  turn, and the reap was never what refused the owner.
- **A Gots-only Main beside the host's Bot Chat.** Rejected again for ADR 0160's reason: two homes for
  one bot, and the Desktop and Gots answering "the bot's chat" with different conversations.
