# A session works in the repositories it was started with

A project's repositories were a property of the project, read every time: the app derived them from
the project's folders on every render, and the plugin derived them again on every workspace call
(`_git_folders`). So a repository added to a project silently joined every session that had ever
started in it, and a repository a reader did *not* want a session to touch had no way to stay out. A
session's own set now exists: it is chosen on the start screen, it is recorded on the session, and it
is fixed from the first turn on.

**The choice is a list of folder paths.** Not repository names. The plugin names a folder by its
GitHub origin (`_repo_name`) or, when there is none, by the folder itself; the app names it by
`folder.repo`, then its label, then the folder. A name matched across that boundary misses silently —
a deselected repository simply appears in the set — while the folder path is the same string on both
sides, matched after the same `abspath`/`expanduser` normalisation the plugin already applies to
every root it works in.

**The first call narrows, and every call after it is bounded by the record.** The workspace call takes
an optional `repos`: a list of folder paths. On a session with no record, the roots are the project's
git folders narrowed to that list — every one when it is absent — and a list naming none of them, or
an empty list, is refused with a sentence rather than read as "all". On a session that already has a
record, the roots are the repositories the record holds that the project still has: a missing tree is
made again, and a repository the session did not start with is never added. `ensure`'s early return is
measured against that same set, which is the half that would otherwise recreate a deselected tree on
the next turn.

Nothing new is stored for it: `project_sessions.repos` already held exactly the worktrees a session
made. What was wrong was who filled it.

**The session's own set stops adopting a repository added later.** A reader who adds a repository to a
project and expects a live session to pick it up gets nothing until a new session is started. That is
the price of the choice being real, and it is the one behaviour a reader may notice changing.

## Considered options

- **A new `project_sessions` column for the chosen names.** The record's `repos` already holds the
  set; a second column could disagree with it, and the disagreement would be a repository that has a
  tree but is not in the set, or one in the set with no tree.
- **Repository names instead of folder paths.** Rejected above: the two sides derive a name
  differently, and the failure is silent.
- **Sending the list on every turn and letting the plugin decide.** Any rule the plugin applies to a
  later call is a rule that can put a deselected repository back; the record is the one authority, and
  the app asks only while there is no record to ask about.
- **A capability flag so a host that predates `repos` can be told apart.** The session's rows are read
  from the host's answer, so a host that ignores the field reads as the repositories it actually
  made — the truth, if not the choice. A flag would need a plugin release before the screen could say
  anything with it.

## Consequences

- `plugin/sessions.py`'s `ensure` takes `repos` beside the project, the task and the mode;
  `post_workspace` passes the body's field, and AFK, which starts sessions itself, passes none.
- The app keeps the choice on the conversation row (`startRepos`, local only) and asks for it while
  the row has no worktree; from the host's first answer on, the trees it made are the session's set.
- An older plugin ignores the field and works in every repository of the project. The session then
  shows them all, and nothing on the screen warns: the answer is the truth the screen reads.
- The repository list under a session's face is names only, one per line, all chosen — the branch a
  worktree starts from is the project's business, not a row's.
