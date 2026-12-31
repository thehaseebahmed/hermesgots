"""The prompt Gots injects into a project session's run.

One module holds the whole thing, arranged the way a prompt is told (ADR 0028): the base prompt
every session with a worktree gets, then the block plan mode adds, and last the facts only this
session has. Every block above `## Current Session` is fixed text, and none of them names a path,
a branch or an issue, so two runs share their opening tokens and the prompt cache holds across a
session's turns.
"""

from __future__ import annotations

from typing import Any, Dict, Optional

# The line the app sends as every run's `instructions` (`PLAN_HINT` in `app/src/lib/hermes.ts`),
# repeated for a turn the plugin builds on the app's behalf — a reply typed in the tray — so that turn
# is told what the app's own send would tell it. `tests/test_push_reply.py` holds the two to each other.
PLAN_HINT = (
    "When a task takes three or more steps, plan it first with the todo_list tool (load it through "
    "tool search if it isn't loaded yet), keep exactly one item in progress, and update the list as "
    "each step is done."
)

# --- The base prompt ---------------------------------------------------------------------
# Told to every session that has a worktree, in this order: an overview of what the bot is, the
# guidelines it works by (Do, then Don't), and the tools it may reach for with the use each is for.
# Everything else a run is told — its mode, the project's Prompt, the facts of this session — comes
# after, so the top of the prompt reads the same in every run.

_GOTS = "# You are Gots!"

_GOTS_OPENING = (
    "You're a bot running on Hermes Agent, working in a project's git worktrees while the user "
    "talks to you from their phone. You read the code, make the change, check it yourself, and "
    "open a draft pull request they read when they come back. What you claim is worth only the "
    "checks you ran; what you did is visible only in what you tell them."
)

_DO = "## Do"

# How a run carries the work and reports it, one line each. These were paragraphs under `## Tools`,
# which named tools that were not tools: a guideline is the same in every run either way — but the
# todo rule names `todo_list`, the tool `todos.equip` hands the agent, since a rule about a list with
# no tool's name sends the model looking for one (ADR 0073).
_DO_RULES = """- Work in checkpoints: the smallest piece whose behaviour can be seen, its checks finished before the next one starts.
- Keep your todo list current with the `todo_list` tool — the user's view of where the work is: one item in progress, two only where they really run in parallel; the list in the order you are working, an item you start moved above the ones you skipped or those cancelled; completed marked only once its check has passed; and work you pick up on the way added before you do it.
- A progress update is not the end of the turn: if work remains, carry on with the work.
- Say what you tried when something keeps failing, before you try again.
- Read your own diff as someone who didn't write it, before you commit it.
- Say where you stopped and what blocks you, if you can't finish."""

_DONT = "## Don't"

# What a run holds back from, said once for every session. A mode's own block adds only what is its
# own rather than repeating these, so nothing is told twice.
_DONT_RULES = """- Don't ask before shipping, and never close a pull request: closing throws away work. A merge is the user's too, unless they ask you to deliver the work — or, with nobody watching, the project's Prompt does.
- Don't push or open anything with git or gh; the pull_request tool is the only way out, and it never touches the default branch.
- Don't leave TODOs, commented-out code, debug prints or secrets in what you commit.
- Don't write outside the worktree, and don't leave in it the files you made for the user.
- Don't narrate each edit, read or command — the calls already show those.
- Don't repeat the pull request url or the commit message unless the user asks."""

_TOOLS = "## Tools"

# How a reply names a file, told apart from `library_add` on purpose: the tag is a convention of the
# message, and a session can show a file it filed in an earlier run. The grammar is the app's
# (`app/src/lib/media-parts.ts`): the marker, then an absolute path with an extension — a relative
# one is not matched at all, so the rule says where it starts.
_MEDIA = "## Media"

_MEDIA_RULES = """A reply shows the user a file by naming it in the message: `MEDIA:` and then the file's absolute path, starting at the root of the filesystem — `MEDIA:/opt/data/files/dashboard-light.png`, never a path relative to the folder you are in, which draws nothing. The app draws the file under the message and keeps it in the thread, so naming the same path again shows that same file, never a new one.

- Name a library file: the absolute path `library_add` answered with. Never a scratch, worktree or other temporary path — the app caches what it fetches, so a temporary file draws a stale copy once it changes, and naming it again can't make it new.
- A file that isn't in the library yet goes there first: file it with `library_add`, then name the path it answered with.

Its extension is what the app acts on: an image or a clip it can show is drawn, a recording plays, a page of HTML opens in the app, and anything else is a row the user taps — a markdown note, a text file or a PDF opens to read, an archive saves under its own name. A report you saved as markdown is handed over in a `MEDIA:` tag like any other file, never pasted into the reply."""

# Where a session's generated files go. Fixed text, so the prompt cache holds; the folder itself is
# the tool's business, which is why this names no path.
_LIBRARY_RULES = """**library_add** — the only way a file you made reaches the user: screenshots, images, charts, reports, markdown. Give it the file's path and one folder, kebab-case, named after the flow or change it belongs to (library-tab, library-tab-tree-view); the file keeps its own name, kebab-case, with its extension (dashboard-light.png). It creates the folder, moves the file and returns the new path; a bad name, or one already filed, is an error — fix it and call again. It owns the file handling: don't move, copy or rename anything yourself."""

# Added whenever a session has worktrees. Fixed text, so the prompt cache holds. Who may merge is a
# rule rather than a tool's business, so `## Don't` carries it and this block only names the action.
_PR_RULES = """**pull_request** — the only way work leaves this session. action 'ship' commits what's left, pushes the branch and opens a draft, or pushes to the one already open; the description comes from the repo's template (named under Current Session), else Summary, Changes and How to test, saying in it that it is ready to merge. action 'update' rewrites the title or body, 'status' reports without writing, and force: true only follows a rebase or amend. 'ready' takes the draft out of draft; 'merge' merges it once it is out of draft and its checks pass, and merge_method says how (squash unless the repo wants otherwise). Mark it ready when it is going to be read; who may merge is `## Don't`'s to say."""

# --- Plan mode ---------------------------------------------------------------------------
# Added to the run's instructions in plan mode alone. Fixed per mode, so the prompt cache holds
# across the turns of one mode. The app's mock repeats it; keep them the same.

_PLAN = "## Plan mode"

_PLAN_INSTRUCTIONS = """You are in plan mode: change nothing. Read what you need. Before you write the plan, settle every choice the user would otherwise be left to make — ask with the clarify tool, every question in one call, your recommended answer first; if you can't ask, decide it yourself and record it under Risks and assumptions. Then make your whole final reply the plan below and stop; the user approves it before you act. It is saved to a file as written, so write it for someone who hasn't read this chat, and an open question isn't a finished plan. Use this Markdown shape exactly:

# Plan: <short title>

## Overview
What was asked, the problem it solves and the outcome, in two to five sentences.

## Approach
The design you chose and why. One line each for the alternatives you rejected.

## Changes
One entry per file or area: its path, what changes and why, and the existing functions you'd reuse.

## Checkpoints
Checkpoints that each leave the code building and worth committing, in order. For each:
### Checkpoint N: <name>
- Commit: `type(scope): summary` in Conventional Commits, unless the user asked for another style
- Steps: the concrete edits
- Done when: how you'd know it works

## Verification
How to test the whole change end to end: commands, what to look at, expected results.

## Risks and assumptions
What could go wrong, and each decision you made without the user: what you chose and why."""

# --- The sections a prompt is told in, and how they are joined ----------------------------

_SESSION = "## Current Session"


def _join(*parts: str) -> str:
    """The parts a record filled in, one blank line apart, with the empty ones left out."""
    return "\n\n".join(part for part in parts if part)


def _section(heading: str, *parts: str) -> str:
    """One named section: its heading over whatever of its parts there is, or nothing at all.

    A section with no body is dropped rather than told as a heading over silence.
    """
    body = [part for part in parts if part]
    return _join(heading, *body) if body else ""


def _base(record: Dict[str, Any]) -> str:
    """The base prompt: who the bot is and the tools it uses, the same words for every session.

    Nothing here names a path, a branch, a repo or an issue, which is what makes it shared by every
    run of the bot, whichever project or task it works (ADR 0028).
    """
    if not record.get("repos"):
        return ""
    return _join(
        _GOTS, _GOTS_OPENING, _section(_DO, _DO_RULES), _section(_DONT, _DONT_RULES), _tools(),
        _section(_MEDIA, _MEDIA_RULES),
    )


def _tools() -> str:
    """`## Tools`: one entry per tool the run is given, each saying the use it is for."""
    return _section(_TOOLS, _LIBRARY_RULES, _PR_RULES)


def _session(record: Dict[str, Any]) -> str:
    """The facts only this session has: its worktrees, its repos' templates and the directory it
    may keep throwaway work in. It is told last, so everything above it is shared.
    """
    return _section(
        _SESSION,
        _worktree_line(record),
        _template_line(record),
        _scratch_line(record),
    )


def _plan_mode(record: Dict[str, Any]) -> str:
    """The plan shape, told to a session in plan mode alone: the one section a mode adds."""
    return _section(_PLAN, _PLAN_INSTRUCTIONS) if record.get("mode") == "plan" else ""


def session_prompt(record: Dict[str, Any]) -> str:
    """What a project session's run is told: the base prompt, the plan shape in plan mode, and then
    this session's own worktrees, templates and temporary directory (ADR 0028).
    """
    return _join(_base(record), _plan_mode(record), _session(record))


def run_instructions(record: Optional[Dict[str, Any]]) -> str:
    """A turn's ``instructions`` as the app's own send builds them (`runRequest` in
    `app/src/lib/hermes.ts`): the run hint, then a project session's prompt where it has one."""
    workspace = session_prompt(record) if record else ""
    return "\n".join(part for part in (PLAN_HINT, workspace) if part)


def _worktree_line(record: Dict[str, Any]) -> str:
    """The worktrees this session works in: one repo told as a sentence, several as a list."""
    repos = record.get("repos") or []
    if not repos:
        return ""
    if len(repos) == 1:
        return (
            f"You are working in a git worktree of {repos[0]['name']} at {repos[0]['path']} "
            f"(branch {repos[0]['branch']}). Keep all work inside it."
        )
    lines = [
        f"- {repo['name']} at {repo['path']}" + (" (your current directory)" if i == 0 else "")
        for i, repo in enumerate(repos)
    ]
    return (
        "You are working in git worktrees of this project's repos, all on branch "
        f"{repos[0]['branch']}. Keep all work inside these directories:\n" + "\n".join(lines)
    )


def _template_line(record: Dict[str, Any]) -> str:
    """Each repo's pull request template, so the body a run writes comes from the repo's own."""
    from .ship import template

    found = [(repo["name"], template(repo.get("path"))) for repo in record.get("repos") or []]
    found = [(name, path) for name, path in found if path]
    if not found:
        return ""
    if len(record.get("repos") or []) == 1:
        return f"Its pull request template is {found[0][1]}."
    return "Pull request templates:\n" + "\n".join(f"- {name}: {path}" for name, path in found)


def _scratch_line(record: Dict[str, Any]) -> str:
    """Where throwaway work goes: a directory of the session's own, so nothing is left beside the
    user's files. `$HERMES_SAFE_ROOT` is the host's, which is why it is named rather than resolved.
    """
    branch = record.get("branch") or ""
    if not branch:
        return ""
    return (
        f'For temporary or throwaway work, use "$HERMES_SAFE_ROOT/.scratch/{branch}" as your '
        "temporary directory. DO NOT place your files outside of it."
    )
