# An account is one per email, and a sign-in is a provider

Gots signs in with Netlify Identity, and Identity keeps **a user per provider**: somebody who first
signed in with GitHub and later with Google is two users, with two ids. Gots keys everything by that
id — the sealed documents under `<id>/<doc>` in `gots-sync`, the vault's associated data
(`gots:<id>:vault`), the bot links in the registry, the leaderboard record — so the two sign-ins
reached two different apps-worth of nothing: no shared bots, no shared vault, two places on the
board.

Identity does not link them itself. Two ways out were possible:

- **Derive the id from the address** (`sha256(email)`). No mapping to read, and a client could work
  it out offline. It was rejected: every existing id would change, and with it the associated data
  of every sealed document. The server never holds the data key, so nothing on the server could
  re-seal a vault — an existing user's documents would be unopenable by the client that wrote them,
  and each new version could open only what it wrote.
- **Map the address to the id that already owns it**, stored under a digest of the address in the
  private `gots-registry` store. Nothing stored moves; the first identity keeps its own id, so every
  document keeps the associated data it was written with.

**The decision: an account is one per proved email, and a sign-in is a provider.** `lib/accounts.ts`
resolves a sign-in to the account id it belongs to; `lib/identity.ts` resolves it inside
`requireUser`, so every function — sync, registry, share, community — answers for the account, not
for the identity, without changing its own code. The app asks once for the id
(`GET account?route=owner`), remembers it per identity, and keys its vault and documents by it
(`Account.accountId`).

## What resolves to what

- **A provider that vouches for the address** — GitHub, Google — may share an account. Any other
  sign-in (email and password) is its own, since nothing proved the address it typed.
- **The first identity to prove an address owns it**, and a claim made by an identity that keeps no
  sealed vault yet is **provisional**: it is the case that exists between the deploy and an older
  account's next sign-in.
- **An identity that already keeps a sealed vault keeps the address**, even where another identity
  claimed it first — whether that claim was provisional or was made by an identity with no vault.
  This is what makes the upgrade safe: an account that predates this ADR cannot lose its documents
  to a first Google sign-in, whichever of the two signs in after this.
- **A claim made with documents in hand is not provisional**, so a second identity with documents of
  its own joins it rather than taking it. Two identities that both keep documents are duplicate
  accounts; the one that claimed the address first stands, and the second one's documents stay
  orphaned rather than merged, since merging them would need the data keys the server never sees.
- **No address, or a provider that didn't vouch for one**, resolves to the identity itself.

## Consequences

- **Nothing is migrated.** No document moves, no id changes, and a deployed older client keeps
  writing and unsealing exactly what it wrote — its own identity is its own account.
- **Every authenticated request reads one key** (`accounts/emails/<digest>`) before its own work,
  and a second only where two identities share an address. The store is strongly consistent.
- **The address itself is never stored**, only its digest, and only in the private registry. Nothing
  about the merge reaches the public community store.
- **The merge shares documents, not keys.** A Google sign-in that reaches an existing account still
  unlocks its vault with that account's recovery code or passkey.
- **The app needs one call before it can read its documents**, on every load rather than once: an
  address can settle on another identity after a merge, so the id this device remembered is only the
  fallback for a function that can't be asked. Without an id, it signs out rather than writing under
  its identity's own, which the account that owns those documents could never read.
- **The leaderboard names the two kinds of account differently** (`docs/agents/community.md`): a
  GitHub login, which GitHub proved, or a handle Gots mints for a Google account, which the person
  may change for something no GitHub account holds. The public board carries which of the two it is,
  so it draws a picture for one and a letter for the other.
