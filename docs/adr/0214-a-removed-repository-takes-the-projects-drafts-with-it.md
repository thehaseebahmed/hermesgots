# A removed repository takes the project's drafts with it

Removing a repository from a project already leaves the sessions that worked in it read-only: the
workspace post answers 409 with the reason (`sessions._blocked`), both answers carry it as `blocked`,
and the chat draws `BlockedCard` in place of its composer. That is right for a session with work in
it — its pull request, its commits, its branch all still exist somewhere.

A session nothing was ever sent in has none of that. Its whole state is the repositories the reader
picked at its start, and a first send names them: `sessions._narrowed` refuses a folder the project
no longer has rather than quietly starting the session in what is left. So a draft left behind by a
removal is dead already — the reader just cannot see it, and its saved words sit on a session that
can never run. The app's own daily sweep would not take it either: a saved draft is spared on
purpose (`cleanup._empty_chats`), and it waits 24 hours before even looking.

## Decision

**A repository that leaves a project ends that project's draft sessions, at once, everywhere.**

- **Every draft of the project goes, not only the ones whose pick named the removed repository.** A
  draft's set is a proposal: it defaults to every repository of the project, and the app re-narrows
  it silently to what the project has now. The narrower rule needs a session's `startRepos` on the
  host, and that field is device-only by design (`Conversation.startRepos`, "Local only, never
  synced"); buying one rule with a new synced field is the worse trade.
- **A saved draft goes too.** The daily sweep spares one because its user kept it, but keeping a
  draft is not a promise about the project it was started in, and the request that made this rule
  asks for drafts to be deleted. Its words are not moved anywhere; they go with the session.
- **The host ends them, and the device that removed the repository deletes its own copies.** The
  host's sweep is what reaches every device and Hermes's own store, and it runs whether or not the
  app that asked is still open. The app's copy is what the reader sees go at the tap, and what goes
  at all on a device that never merges a chat list.
- **A "draft" is the app's own reading of one.** Two clocks level — `updatedAt` never past
  `createdAt` — and no message in Hermes for the session. Anything that cannot be checked is left
  alone, as the daily sweep leaves it. A draft whose worktree cannot be removed had work in it: it
  is kept, and the read-only rule above is what it gets instead.

## Considered options

- **One collection of drafts per removal, asked for by the app.** The app knows which folders went
  and which drafts named them, so it could ask the host to end exactly those. Rejected: it names a
  new route for a rule the host can apply to the whole project, and the removal would then depend on
  a second request landing — the case the plugin exists to cover.
- **Letting the daily sweep take them.** Rejected: it spares saved drafts, waits a day, and would
  delete them for being empty rather than because the project changed under them.
- **Hiding the drafts instead of deleting them.** Rejected: a draft is a proposal about repositories
  the project no longer has, and a hidden row that can never start is a row waiting to be found
  again by a later reader who would only be told its first send is refused.
- **Ending them on the plugin's removal thread alone, with no app-side delete.** Rejected: the sheet
  would close over rows still standing until the next chat merge, on the very screen where the
  reader removed the repository.

## Consequences

- The confirmation that removes a repository says drafts are deleted, beside what it already said
  about the sessions that used it.
- `cleanup` gains a second entry point (`end_project_drafts`) beside the daily `sweep`, sharing
  `end_session` and `_draft_chats`'s rule with it.
- `POST projects/{id}/repos/remove` now does this work before it answers, so it is slower by however
  long a handful of empty sessions take to end; a repository still being cloned takes the earlier
  path and ends nothing.
- A device that removed the repository deletes its draft rows locally, with the tombstone
  `deleteConversation` writes, so a reinstall or another signed-in device that merges afterwards
  agrees with it.
