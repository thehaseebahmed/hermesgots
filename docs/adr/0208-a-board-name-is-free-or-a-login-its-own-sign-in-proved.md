# A name on the board is free, or the login its own sign-in proved

**Extends [ADR 0207](0207-an-account-is-one-per-email-and-a-sign-in-is-a-provider.md)**, which made two
sign-ins with one proved address one account, and left the board showing whichever name that account
joined under.

## Context

0207 gave a Gots-minted name to a Google sign-in, because Google names nobody publicly. A person who
signs in with GitHub *as well* is then one account whose board name is still the handle Gots chose —
though the board's other kind of name, their GitHub login, is theirs and carries their picture and a
profile link.

The board could not be talked into it: `POST name` refused every name a GitHub account holds, and the
person's own login is one of them. The refusal is right in general — a login names somebody, and the
board may not show one nobody on this side proved — but the account in question has proved it. Its
GitHub sign-in resolved into the account before `join` ran, so the board never heard from GitHub, and
the proof was thrown away.

The other half of the same gap: once an account shows a GitHub login, nothing would let it go back to
a name of its own, so the first switch would have been a decision the person could not undo.

## Decision

**A name on the board is allowed when it is free, or when it is the login this account's own GitHub
sign-in proved.** The proof is kept, and the name may move between the two.

- **The login is recorded once, from the sign-in that proves it.** `GET me`, `POST join` and
  `POST name` call `learned`, which asks GitHub for the login behind the avatar id Identity vouched
  for and writes it on the private account record (`users/<userId>/community.github`) the first time
  one reaches an account without it. Nothing is asked twice: a record that has it keeps it, and a
  sign-in that isn't GitHub's never asks. GitHub not answering, or no avatar id, means the switch
  simply isn't offered — the name already shown keeps working.
- **`via` follows the name.** Showing the proved login writes `via: "github"`, so the website draws
  GitHub's picture and links to the profile; showing any other name writes `via: "google"`, so it
  draws the letter disc and links nowhere. The public record still holds a login and counts, nothing
  else.
- **Only an account Gots named may be renamed.** `minted: true` marks an account Gots has named — set
  by a Google join and by any rename — and that flag is what keeps the name the person's to change
  after it has moved to a GitHub login. An account GitHub named at sign-in has no flag and keeps its
  login, which is today's behaviour unchanged.
- **A login that isn't this account's is still refused,** whether or not it is free: the `own` branch
  is the only path that skips `claimName`, and it is reached only by the recorded login. The member
  row for that login must be free too, so the one-login-one-account rule holds.

## Alternatives rejected

- **Let a person type their GitHub login as a name.** The board would then show a login it had not
  proved — anyone could type somebody else's — which is exactly what the rule against GitHub-held
  names protects.
- **Ask GitHub at rename time whether the login is theirs.** GitHub answers "that account exists", not
  "it is you"; the only caller who can prove it is the one signed in as it, which is the sign-in the
  recording is taken from.
- **Mark the account by `via` alone.** After the switch `via` is `github`, which is indistinguishable
  from an account GitHub named at sign-in, so the way back would close on the first switch.

## Consequences

- One extra GitHub read per account, ever, and only for an account a GitHub sign-in has reached — the
  same public `GET /user/<id>` the join already makes.
- The private record gains two fields. Nothing moves in the public store, and no stored document
  changes, so this is safe to ship against accounts already on the board.
- Settings > Community offers the switch as a row of its own, "Show your GitHub name instead", only
  where a login is known and isn't the name shown; the name row still opens the edit form, whichever
  name is showing, so the move is reversible from the same screen.
