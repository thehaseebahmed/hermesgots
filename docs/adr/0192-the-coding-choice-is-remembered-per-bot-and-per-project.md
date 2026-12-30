# The coding choice is remembered per bot and per project, in a `code` document

Starting a session is a choice of bot, project and repositories, made more than once a day by the
same reader on more than one device. It was remembered once, on one device, for the whole app:
`localStorage["gots:last-session-project"]` held a single project key, not per bot and not on the
account. **So the choice is a fact about the account now, kept in a `code` document of its own**: the
project last started on a bot (`project:<bot>`), and the repositories last chosen for a project
(`repos:<bot>/<project>`).

**Two record kinds, not one record.** The `settings` document's `appearance` record is one value with
one clock, and its comment says why that is deliberate: a build that predates a field would erase it
from the record on its next write. A coding setting is exactly the kind of thing that will be added
later — the document is named `code` rather than `last-session` for that reason — so each choice is its
own record with its own clock. A build that does not know a record cannot name it, so it neither reads
it nor drops it; the merge keeps what it cannot name.

**The document ships with the sync function.** `netlify/lib/docs.ts` serves a closed list of document
names, so `code` is a list entry in the deployment as well as in the app. A deployment that predates it
answers `Unknown document`, and that is a refusal like any other: the pass notes it and the documents
beside it in the same `Promise.all` still land, as the prompts document's pass already did. Until that
deployment lands, the choice stands on the device that made it.

**One project per bot, one repository set per project.** The project is what a reader returns to; the
repositories are per project because the projects differ. A remembered project that the bot no longer
has — deleted, archived, left without a repository — opens nothing. A remembered path the project no
longer has is dropped rather than resurrected, and a set with nothing usable left opens on every
repository the project has now.

**It is written when a session starts, not when a control is pressed.** "The last project and
repositories I started" is what a reader returns to; a choice they backed out of is not a start. The
write is fire-and-forget — the start never waits on it — and the conversation row that start makes
already moves the sync fingerprint, so the debounced pass carries the document without a pass of its
own.

## Considered options

- **Adding the fields to the appearance record.** One clock: an older build would erase them, and this
  is not a switch for how a device is read, which is what that record is for (ADR 0078).
- **One record per bot holding both answers.** Smaller, and coarser: two devices starting different
  projects on one bot would keep one project, not two, and every later coding setting would widen the
  value an older build may erase.
- **A store on the bot's plugin.** Shared by every device of that bot without the account, but the
  choice is the reader's across bots, the plugin is one bot's, and the app's sync already carries the
  rest of what the reader owns.
- **A device-local key, as `lastSessionProject` was.** The ask was the account: the choice should
  travel, and a reinstall should not forget it.
- **Naming repositories rather than folder paths.** The same silent miss ADR 0191 refuses.

## Consequences

- A new Dexie store, `codeChoices`, holds a record per choice; the `code` document is the account's
  copy, merged record by record at each record's own clock and adopted on pull.
- A record this build does not know survives a write, so the document can grow another coding setting
  without a migration and without an older build erasing it.
- The repository set is the session's once it starts (ADR 0191); this document only says where the
  next start begins.
- A deleted project's record is never cleaned up; it simply never matches again. Bounding the store is
  a later job, named in the plan's not-now list.
