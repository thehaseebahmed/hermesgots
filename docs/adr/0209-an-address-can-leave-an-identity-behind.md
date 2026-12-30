# An address can leave an identity behind, and its documents can only be forgotten

**Extends [ADR 0207](0207-an-account-is-one-per-email-and-a-sign-in-is-a-provider.md)**, which makes
two sign-ins with one proved address one account, and settles that account on one of the two
identities.

## Context

0207 resolves a sign-in to the id that already proved its address, so everything keyed by that id —
the vault, the documents, the bot links, the leaderboard record — is one person's. The address can
only settle on one identity, though, and by the time it does, the other may already keep **documents
of its own**: the person used Google on one device for a month and GitHub on another, and each sign-in
had turned sync on.

Those documents are sealed with a data key that exists only on the losing side's devices. The server
has never held it, so it cannot re-seal them under the account that won; a merge would need the key.
What the account does hold is the *name* the documents are under, and that name is now unreachable —
the resolver hands every device the winning id, so nothing ever asks for the loser's keys again.

Until now the app said nothing at all. The person's older documents simply stopped existing, and if
that identity had joined the leaderboard, its minted row stayed on the board with frozen counts,
attributable to nobody.

## Decision

**The resolver records the identity an address left behind, the app says so where sync lives, and the
person chooses between forgetting those documents and leaving them alone.**

- **Recorded once, and only when there is something to open.** `accountOf` (`netlify/lib/accounts.ts`)
  notes a displaced identity only where it really keeps a vault — the duplicate case where both sides
  do, and the takeover that takes an address back from a claim that has gained one since. A sign-in
  with nothing in hand never displaces anyone, so nothing is recorded for the ordinary upgrade. The
  record lives on the surviving account (`accounts/orphans/<owner>` in the private registry), holding
  the identity id and when it happened, at most five, oldest dropped.
- **Said once, beside sync.** `GET account?route=owner` answers `{ owner, orphan: { at, count } }`, the
  app carries it on the account (`orphanedAt`), and Settings > Sync draws a card: documents saved
  under the other sign-in, when, can't be opened here, and why — the key never left that device.
- **Forgetting is the only action, and it is asked for.** `POST account?route=forget` deletes the seven
  sealed documents of each recorded identity — its vault among them — takes its board row off, and
  deletes the record. It runs behind the app's one confirmation, because it cannot be undone: the
  data is unreadable here, so no copy of it can be made first.
- **Leaving them alone is a valid answer.** Nothing expires and nothing is deleted on a timer; the
  card stands until the person acts, and a device that never opens Settings costs nothing.
- **The board row goes only while the name is still that identity's.** `leaveBoard` checks the owner
  key before deleting a public row, so a name claimed since by somebody else is untouched; the
  identity's own private record is deleted either way.

## Alternatives rejected

- **Merge them on the server.** It has no key: the documents are sealed to an identity whose devices
  are the only holders, which is the point of the design (`vault.ts`).
- **Delete them automatically.** The person is not being told about data being destroyed; the whole
  case is rare enough that asking is cheap, and silent destruction is the one thing worse than silence.
- **Keep the loser as its own account.** That is what 0207 exists to prevent — two accounts for one
  person, with the bots, the vault and the board split between them.
- **Re-seal them on any device that signs in.** Only a device holding the old data key can open them,
  so the move is a device feature, not a server one, and it needs an adopt route that serves another
  identity's sealed documents to the account that now owns the address. That is the follow-up this
  ADR leaves open, and it starts from the same record.

## Consequences

- One extra write per displaced identity, and a read on the account route for an account that has
  orphans; accounts without them read the same record the route already walked.
- The card is the first surface that tells a person anything about the two sign-ins being one account,
  so its sentence has to hold up: it names what cannot be opened, not what was lost.
- Bring-over is unbuilt. When it lands it will read the record, unlock the old vault on a device that
  still holds its key, and re-seal document by document — the record is what makes it possible at all.
