"""``$HERMES_HOME/plugin-data/gots/gots.db``: the chat list (``chats.py``), context use (``context.py``) and
the models each chat's calls ran on (``model_changes.py``), project sessions (``sessions.py``),
projects still cloning (``clones.py``), repos being added to or removed from a project (``repos.py``),
pinned projects (``projects.py``), merged pull requests (``merges.py``), a project's AFK switch and
the tasks it holds (``afk.py``) and recent changes for the app's live stream (``events.py``), devices'
push subscriptions (``push.py``) and messages waiting for a session's run (``outbox.py``) and research
missions with their evidence ledgers (``research.py``), the dictations a bot has heard
(``dictations.py``) and the canvases it writes with their versions and the documents they keep
(``canvases.py``)."""

from __future__ import annotations

import json
import logging
import shutil
import sqlite3
import time
from pathlib import Path
from typing import Any, Dict, Iterable, Optional

# What a mission counts of its reading that no claim shows (v93): its searches, the passages
# claim_add refused and the pages it couldn't read again. research.py writes them.
READING_COUNTS = ("searched", "refused", "unreadable")

# The mode a session records when the start names none: Auto, the same default the app opens in.
DEFAULT_MODE = "auto"

logger = logging.getLogger(__name__)

# 43 is not a change of its own: it is v42's block, reached again. That block shipped as v42 on this
# branch before the ``chat_session`` index joined it, so a store already at 42 would never run it and
# would keep table-scanning the chat list — the cost that index exists to remove. Re-running the block
# is safe: every ALTER is PRAGMA-guarded and every index says IF NOT EXISTS, so a v42 store builds the
# index and a v41 store reaches 43 in one pass.
# 44 adds the dictation log and the clock a clear stamps (ADR 0060), both new tables. 45 rebuilds the
# log keyed per profile, and 46 adds the clock its reads order on, so both of those are PRAGMA-guarded
# or `IF NOT EXISTS`: a store already carrying them has to reach 47 without re-running either. 47
# replaces the log's index with the one every read asks for. 48 adds `heard`, the words as the host
# heard them beside the words that landed (ADR 0062). 49 adds what tidied a take (ADR 0074). 50 adds
# a session's close and the report it ends with (`closes.py`, ADR 0080): one new table, so nothing
# already written has to move. 51 adds the routine messages a chat holds and the one that is still
# waiting for its chat to be free (`platform_gots.py`, ADR 0081): two indexes beside one new table.
# 54 drops the composer draft an earlier build mirrored onto a chat that was never saved as one
# (`chats.py`); it is a data pass over existing rows and adds nothing. 55 to 57 once kept the apps a
# bot made and their pages; no step builds them now, since 59 drops them (ADR 0113). 58 drops the
# workflow library and the stage record (ADR 0110): two tables rebuilt without the columns only they
# read, and one table gone. 59 drops the apps tables, saved apps with them. 60 adds the canvases a
# bot writes and their versions (`canvases.py`, ADR 0113): two new tables, so nothing already
# written has to move. 61 adds the documents a canvas keeps, one row per collection and id
# (`canvases.py`'s data, ADR 0113): one new table, so nothing already written has to move, and no
# version or undo touches it. 62 adds the answers a canvas's page got for the tools its version
# declared (`canvases.py`'s grants, ADR 0114) — one new table, and a pass over the names an earlier
# build stored in `canvas_versions.tools` to drop the ones the rule refuses now.
# 65 keeps a research mission's runs one per lane (`research.py`): one new table, and a mission's old
# single run copied in as its one lane's, so a mission reading at the upgrade is still watched.
# 66 keeps a verification's read-back on its mission (`research.py`): four new columns.
# 67 keeps a verification's strictness on its mission (`research.py`): one new column.
# 68 keeps the stance, part and lane of a verification's claim, and how each lane's run ended
# (`research.py`): four new columns.
# 69 keeps what each of a verification's lanes searched (`research.py`): one new table.
# 70 keeps whether a canvas's data is copied into its host's OKF vault (`canvases.py`'s record,
# `canvas_vault.py`): one column, off for every canvas an older store holds, since a backup nobody
# asked for is not one to start.
# 71 keeps a literature review's papers (`research.py`): the review's own brief and funnel on its
# mission, a paper's metadata, screening and evidence level on its source, and the field and theme
# of a claim. New columns only, so every other mission reads as it did.
# 72 keeps the mark a pinned canvas's row draws (`canvases.py`'s record, #1065): one column — the
# icon's name or the emoji — empty for every canvas an older store holds, since a canvas nobody has
# marked draws the app's own frame.
# 73 keeps what a chat's last failed turn ended with (`failures.py`, ADR 0157): one new table, one row
# per session, replaced as each failure lands, so nothing already written has to move.
# 74 keeps an approval's buttons (`answers.py`): one row per token, hashed, single-use and expiring
# with the push that carried it. A new table alone, so nothing else reads differently.
# 75 keeps which of a phone's keys signed a link the relay carried (`device_keys.py`, ADR 0168): one
# column on the tokens, one new table.
# 76 keeps the notifications an ntfy tray may still be showing (`push.py`): one new table, one row
# per (category, id) a publish went out under, which a dismissal reads to clear them.
# 77 keeps a canvas's builds (ADR 0170, `builds.py`): one new table holding a build's session, its
# phase, the requests it took and its summary; the two columns a published version carries them in;
# and the flag saying this canvas's requests are builds rather than writes on its own session. A
# canvas an older store holds takes no flag, so it keeps the one-session path it was made with.
# 78 keeps the plan a build filed and whether it waits for the reader's Approve (ADR 0170,
# `builds.py`): two columns on the build record, so a build that predates the plan tool simply has
# none filed and waits on nothing.
# 79 keeps what a build's checks said of the version it published (ADR 0171, `builds.py`): the flag
# on the version, and on the build the checks' last flag, the rounds it has run and the draft's
# digest at that check. A build from before this has run none and checked nothing.
# 80 keeps whether a build's wait on its plan has been pushed (the canvas builds plan's step 12,
# `builds.py`): one column on the build record, so one wait is one push and a plan revised by a
# message is the same wait.
# 81 keeps where a build is and what it is doing (the canvas builds plan's step 13, `builds.py`):
# its phase, the line the lane draws under it, and the version it published.
# 82 keeps every visit a build makes to a phase (the canvas lane's steps, `builds.py`): one new
# table, one row a visit, so a build that checks, fixes and checks again keeps each stretch apart.
# 83 keeps the takes a charm's presses become (`takes.py`): one row per take, with the words the
# host's speech model heard, the instant it was spoken in the phone's own offset, and the audio's
# digest, which is what makes a take the phone posted twice the one entry. `take_days` is the day
# note's header, where step 10 of the take plan keeps two sentences about a day keyed by the newest
# change among the entries they were written from, so an unchanged day is answered without a call.
# 84 keeps what the bot made of a take (`take_reading.py`): one JSON column, the title, gist and
# the acts it did or proposed, and the `read` state an entry reaches even when the answer was no
# reading at all — so the day note draws the reading the entry holds.
# 85 keeps a day's header as one profile's (`takes.py`): one store serves every bot a multiplexed
# host runs, so `take_days` is keyed by the profile and the day rather than the day alone, and the
# index behind a day read is (profile, at), since a day is each row's own clock and not a column.
# 84's column and 85's key ride v88's fresh CREATEs rather than an upgrade block of their own.
# 86 keeps which version a restore copied forward (canvases.py `restore`): one column on the
# version and one on the build that records it, so an undo walks back past what it restored and
# the lane says what a restore brought back.
# 87 keeps whether a canvas's page was written somewhere else (`canvases.py`'s `foreign`): one
# column, off for every canvas an older store holds, since every one of those its own bot wrote.
# 88 renames the takes and their tables to the names the reader reads (`takes.py`): `take` and
# `take_days`, with the index `take_digest`. There is nothing to migrate — no store held a take
# when they were renamed — so `take` and `take_days` are created whole, with 84's `reading` column
# and 85's `(profile, day)` key in the fresh CREATEs, and the tables a store made under the old
# names are left where they are rather than moved or dropped.
# 89 brings a host that ran the build before that rename across (`takes.py`): every row of `ramble`
# is copied into `take` and of `ramble_days` — or `ramble_days_profiled`, whichever that store
# holds — into `take_days`, column by column by name, so a column an older table lacks is the new
# table's default; a row the new table already holds, by its id or its digest, is left alone; and
# the old pair and their index go. The take's audio folder moves with them: what a store left under
# `plugin-data/gots/rambles/` becomes `plugin-data/gots/takes/`, which is where a take's bytes live.
# 90 keeps where a Gallery canvas came from (`gallery.py`'s `source`) and the version an update
# wrote in the lane (`canvas_builds.updated_to`): two columns, empty for every row an older store
# holds. 91 keeps the store version each page came from (`canvas_versions.store_version`), so an
# undo puts the record's source back with the page it restores. 92 keeps a Visit a place mission's
# own brief and plan (`research_missions.visit`, JSON) and what each of its claims is about
# (`research_claims.section`, `place_id`, `place_name`, `diets`): empty for every row an older store
# holds. 93 counts what a mission's researcher did that no claim shows (`research_missions.searched`,
# `refused`, `unreadable`): its searches, the passages `claim_add` refused and the pages it couldn't
# read again, all 0 for a mission an older store holds. 94 keeps each canvas version's optional
# widget document and metadata (`canvas_versions.widget_html`, `canvas_versions.widget_meta`), and
# until 102 the host's cached pictures of it (`canvas_widget_renders`). 95 keeps the read
# status of every item on the host that owns it (`reads.py`, ADR 0254): one row per item and the
# moment it was last read on any of the account's devices, which is the map the `reads` document
# holds, moved beside the items it is about. 96 keeps which of a meeting's action items are done and
# whether its recording is kept. 97 is the shelf (`shelf.py`): the links, files and notes saved for
# the host's bots to read, their parts, a full-text index over those parts, which chats read them and
# the questions asked of the whole shelf. 100 keeps a routine's answer a busy chat refused, one row
# per delivery, until its turn ends (`routine_rows`, `routine_row.py`, ADR 0276). 101 keeps a
# provider failure's classified shape beside a chat's last failed turn (`failures.py`, Hermes's
# `on_session_end` failure fields): the closed reason, whether it can be retried, the limit reset's
# epoch and how many attempts were made, as four nullable columns on `session_failures` — empty for
# every row an older store holds and every failure a host before 1.0.5 kept. 102 drops the host's
# cached widget pictures (`canvas_widget_renders`, and the `widgets` folder in each canvas's own): a
# widget is drawn by the device that shows it (ADR 0317). 103 counts the times the stuck-build sweep
# picked a build up again (`healed` on `canvas_builds`, `builds.sweep`, ADR 0328), so a build that
# sticks once is carried on and one that sticks again ends. 104 keeps the host's automations, their runs
# with what each step returned, and the MCP servers turning one on allowed (`automations.py`).
SCHEMA_VERSION = 104


def data_dir(hermes_home: Path) -> Path:
    """Hermes's own per-plugin data directory (``PluginState.data_dir``), outside the plugin's folder, so
    ``hermes plugins update`` never touches it."""
    return hermes_home / "plugin-data" / "gots"


def home_of(path: Path) -> Path:
    """The profile home a store at ``db_path(home)`` sits under."""
    return path.parents[len(data_dir(Path()).parts)]


def db_path(hermes_home: Path) -> Path:
    return data_dir(hermes_home) / "gots.db"


def current_path() -> Path:
    """This profile's store, read where its scope is visible — a thread started from it has none."""
    from hermes_constants import get_hermes_home

    return db_path(Path(get_hermes_home()))


def connect(path: Path) -> sqlite3.Connection:
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(path, timeout=5, isolation_level=None)
    if _version(conn) < SCHEMA_VERSION:
        # One transaction: a statement at a time paid a sync to disk each, and two processes opening
        # a fresh store could both read a table's columns and both add the same one.
        try:
            conn.execute("BEGIN IMMEDIATE")
            _migrate(conn, path)
            conn.execute("COMMIT")
        except BaseException:
            if conn.in_transaction:
                conn.execute("ROLLBACK")
            conn.close()
            raise
    return conn


def get_setting(path: Path, key: str) -> Optional[Any]:
    """A value kept in ``host_settings`` (JSON), or None when it isn't there."""
    if not path.exists():
        return None
    conn = connect(path)
    try:
        row = conn.execute("SELECT value FROM host_settings WHERE key = ?", (key,)).fetchone()
    finally:
        conn.close()
    try:
        return json.loads(row[0]) if row else None
    except ValueError:
        logger.debug("gots: the %s setting isn't valid JSON", key)
        return None


def get_settings(path: Path, keys: Iterable[str]) -> Dict[str, Any]:
    """Several settings in one look at the store, by key; a key that isn't there is absent.

    For a route that answers numbers a sheet reads together: one connection and one statement
    rather than one per setting, on a read that is polled.
    """
    wanted = list(keys)
    if not wanted or not path.exists():
        return {}
    conn = connect(path)
    try:
        rows = conn.execute(
            f"SELECT key, value FROM host_settings WHERE key IN ({', '.join('?' * len(wanted))})",
            wanted,
        ).fetchall()
    finally:
        conn.close()
    found: Dict[str, Any] = {}
    for key, value in rows:
        try:
            found[key] = json.loads(value)
        except ValueError:
            logger.debug("gots: the %s setting isn't valid JSON", key)
    return found


def put_setting(path: Path, key: str, value: Optional[Any]) -> None:
    """Keeps ``value`` (JSON) under ``key`` in ``host_settings``; None removes it."""
    if value is None and not path.exists():
        return
    conn = connect(path)
    try:
        if value is None:
            conn.execute("DELETE FROM host_settings WHERE key = ?", (key,))
        else:
            conn.execute(
                "INSERT OR REPLACE INTO host_settings (key, value) VALUES (?, ?)",
                (key, json.dumps(value)),
            )
    finally:
        conn.close()


def put_setting_if_absent(path: Path, key: str, value: Any) -> bool:
    """Keeps ``value`` under ``key`` only when nothing is kept there yet; True when it was written.

    Unlike ``put_setting`` an existing row is left as it is rather than replaced, and the two
    writers of one key each get a truthful answer to whether theirs landed: two turns that both
    read an absent row and both open something leave exactly the first, which is what keeps one
    chat per bot under a race.
    """
    conn = connect(path)
    try:
        cursor = conn.execute(
            "INSERT OR IGNORE INTO host_settings (key, value) VALUES (?, ?)",
            (key, json.dumps(value)),
        )
        return cursor.rowcount == 1
    finally:
        conn.close()


def update_setting(path: Path, key: str, mutate: Any) -> Any:
    """Atomically read, transform, and write ``key`` inside a ``BEGIN IMMEDIATE`` transaction.

    ``mutate(current)`` receives the decoded JSON value (or ``None`` if absent) and returns
    ``(new_value, result)``. Returning ``None`` as ``new_value`` deletes the row; raising inside
    ``mutate`` rolls back without writing.
    """
    conn = connect(path)
    conn.isolation_level = None
    try:
        conn.execute("BEGIN IMMEDIATE")
        row = conn.execute("SELECT value FROM host_settings WHERE key = ?", (key,)).fetchone()
        current: Any = None
        if row is not None:
            try:
                current = json.loads(row[0])
            except ValueError:
                logger.warning("gots: the %s setting isn't valid JSON; resetting", key)
                current = None
        new_value, result = mutate(current)
        if new_value is None:
            conn.execute("DELETE FROM host_settings WHERE key = ?", (key,))
        else:
            conn.execute(
                "INSERT OR REPLACE INTO host_settings (key, value) VALUES (?, ?)",
                (key, json.dumps(new_value)),
            )
        conn.execute("COMMIT")
        return result
    except Exception:
        try:
            conn.execute("ROLLBACK")
        except sqlite3.Error:
            pass
        raise
    finally:
        conn.close()


def open_rows(path: Path) -> sqlite3.Connection:
    """A store's connection, with rows a reader can name a column on."""
    conn = connect(path)
    conn.row_factory = sqlite3.Row
    return conn


def now_ms() -> int:
    """The host's clock, in the unit the log is stamped in."""
    return int(time.time() * 1000)


def _version(conn: sqlite3.Connection) -> int:
    return conn.execute("PRAGMA user_version").fetchone()[0]


def _carry_hold(conn: sqlite3.Connection, row: Any) -> None:
    """Moves one project's pre-v40 held task into a row of its own, as the store's first hold.

    The task is copied verbatim — the sheet reads it as it is — and its repository and number are
    read out of it for the key. A row whose task isn't JSON, or names no repository or number, is
    nothing one can hold, so the INSERT's IGNORE drops it rather than failing the migration.
    """
    project_id, task, session_id, claimed_at, stalled, stalled_at = row
    try:
        held = json.loads(task) if isinstance(task, str) and task else None
    except ValueError:
        return
    if not isinstance(held, dict):
        return
    conn.execute(
        """INSERT OR IGNORE INTO holds
               (project_id, task, repo, number, created_at, claimed_at, session_id, stalled, stalled_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
        (
            project_id,
            task,
            held.get("repo"),
            held.get("number"),
            held.get("created_at"),
            claimed_at,
            session_id,
            stalled,
            stalled_at,
        ),
    )


# Every read of the log, off one index: a page is ordered by `(seen_at, id)` — which `(profile,
# seen_at)` could only answer by sorting the profile's whole log to hand back 50 — and the totals add
# two integers from the same rows, which fetching every row's words cost (ADR 0060).
CREATE_DICTATION_READ = """CREATE INDEX IF NOT EXISTS dictation_read
               ON dictations (profile, seen_at, id, words, ms)"""

# A finished take, as both the first create and the rebuild need it.
CREATE_DICTATIONS = """CREATE TABLE IF NOT EXISTS dictations (
                   id TEXT NOT NULL,
                   profile TEXT NOT NULL DEFAULT '',
                   text TEXT NOT NULL,
                   heard TEXT,
                   level TEXT,
                   cleaned INTEGER NOT NULL DEFAULT 0,
                   provider TEXT,
                   model TEXT,
                   words INTEGER NOT NULL DEFAULT 0,
                   ms INTEGER NOT NULL DEFAULT 0,
                   at INTEGER NOT NULL,
                   PRIMARY KEY (profile, id)
               )"""


def _migrate(conn: sqlite3.Connection, path: Path) -> None:
    # Read again under the lock: another connection may have migrated while this one waited. The
    # version is kept too, because the steps below have to know how old the store is, not only how
    # old it isn't: a step that reads a column finds the same one on a much newer store.
    version = _version(conn)
    if version < SCHEMA_VERSION:
        conn.execute(
            """CREATE TABLE IF NOT EXISTS chats (
                   id TEXT PRIMARY KEY,
                   at INTEGER NOT NULL,
                   deleted INTEGER NOT NULL DEFAULT 0,
                   value TEXT
               )"""
        )
        conn.execute(
            """CREATE TABLE IF NOT EXISTS context (
                   session_id TEXT PRIMARY KEY,
                   prompt_tokens INTEGER NOT NULL,
                   output_tokens INTEGER,
                   context_length INTEGER,
                   model TEXT,
                   provider TEXT,
                   at INTEGER NOT NULL
               )"""
        )
        conn.execute(
            f"""CREATE TABLE IF NOT EXISTS project_sessions (
                   session_id TEXT PRIMARY KEY,
                   project_id TEXT NOT NULL,
                   repo_root TEXT NOT NULL,
                   path TEXT,
                   branch TEXT,
                   mode TEXT NOT NULL DEFAULT '{DEFAULT_MODE}',
                   plan_pending INTEGER NOT NULL DEFAULT 0,
                   created_at INTEGER NOT NULL,
                   repos TEXT,
                   plan_file TEXT
               )"""
        )
        # v6: a project whose repos are still being cloned, or whose clone failed.
        conn.execute(
            """CREATE TABLE IF NOT EXISTS project_clones (
                   slug TEXT PRIMARY KEY,
                   name TEXT NOT NULL,
                   description TEXT,
                   repos TEXT NOT NULL,
                   status TEXT NOT NULL,
                   error TEXT,
                   created_at INTEGER NOT NULL,
                   updated_at INTEGER NOT NULL
               )"""
        )
        # v7: a repo being added to or removed from a ready project, and pinned projects.
        conn.execute(
            """CREATE TABLE IF NOT EXISTS project_repos (
                   project_id TEXT NOT NULL,
                   repo TEXT NOT NULL,
                   path TEXT NOT NULL,
                   action TEXT NOT NULL,
                   status TEXT NOT NULL,
                   error TEXT,
                   created_at INTEGER NOT NULL,
                   updated_at INTEGER NOT NULL,
                   PRIMARY KEY (project_id, repo)
               )"""
        )
        conn.execute(
            """CREATE TABLE IF NOT EXISTS project_pins (
                   project_id TEXT PRIMARY KEY,
                   pinned_at INTEGER NOT NULL
               )"""
        )
        # v8: merged pull requests that already resolved their session.
        conn.execute(
            """CREATE TABLE IF NOT EXISTS merged_prs (
                   session_id TEXT NOT NULL,
                   repo TEXT NOT NULL,
                   number INTEGER NOT NULL,
                   PRIMARY KEY (session_id, repo, number)
               )"""
        )
        # v9: what changed lately, for the app's live stream.
        conn.execute(
            """CREATE TABLE IF NOT EXISTS events (
                   id INTEGER PRIMARY KEY AUTOINCREMENT,
                   at INTEGER NOT NULL,
                   kind TEXT NOT NULL,
                   session_id TEXT
               )"""
        )
        # v11: a device's Web Push subscription, with the VAPID key it was made with.
        conn.execute(
            """CREATE TABLE IF NOT EXISTS push_subscriptions (
                   endpoint TEXT PRIMARY KEY,
                   device TEXT NOT NULL,
                   p256dh TEXT NOT NULL,
                   auth TEXT NOT NULL,
                   vapid_key TEXT NOT NULL,
                   subject TEXT NOT NULL,
                   created_at INTEGER NOT NULL
               )"""
        )
        # v12: messages waiting for a session's run to finish, and what each such session needs to
        # start the next one.
        conn.execute(
            """CREATE TABLE IF NOT EXISTS outbox (
                   id TEXT PRIMARY KEY,
                   session_id TEXT NOT NULL,
                   position REAL NOT NULL,
                   text TEXT NOT NULL,
                   attachments TEXT,
                   body TEXT NOT NULL,
                   created_at INTEGER NOT NULL,
                   run_id TEXT,
                   sent_at INTEGER,
                   error TEXT
               )"""
        )
        conn.execute("CREATE INDEX IF NOT EXISTS outbox_session ON outbox (session_id, position)")
        conn.execute(
            """CREATE TABLE IF NOT EXISTS outbox_sessions (
                   session_id TEXT PRIMARY KEY,
                   profile TEXT,
                   body TEXT,
                   resumed_at INTEGER NOT NULL DEFAULT 0
               )"""
        )
        # v13: what has already been pushed about a thing that can repeat. v14: the categories of push
        # a subscription wants (JSON; null is what pushed before there were more), and a bot-wide mute.
        subscription_columns = {row[1] for row in conn.execute("PRAGMA table_info(push_subscriptions)")}
        if "categories" not in subscription_columns:
            conn.execute("ALTER TABLE push_subscriptions ADD COLUMN categories TEXT")
        conn.execute(
            """CREATE TABLE IF NOT EXISTS push_prefs (
                   key TEXT PRIMARY KEY,
                   value TEXT NOT NULL
               )"""
        )
        conn.execute(
            """CREATE TABLE IF NOT EXISTS push_seen (
                   key TEXT PRIMARY KEY,
                   at INTEGER NOT NULL
               )"""
        )
        # v16: research missions, the sources and claims their researcher recorded, and what was
        # written from them.
        conn.execute(
            """CREATE TABLE IF NOT EXISTS research_missions (
                   id TEXT PRIMARY KEY,
                   profile TEXT,
                   type TEXT NOT NULL,
                   input TEXT NOT NULL,
                   title TEXT NOT NULL,
                   goal TEXT NOT NULL,
                   format TEXT NOT NULL,
                   audience TEXT NOT NULL,
                   depth TEXT NOT NULL,
                   outline TEXT NOT NULL,
                   source_kinds TEXT NOT NULL,
                   stage TEXT NOT NULL,
                   busy TEXT,
                   error TEXT,
                   run_id TEXT,
                   formats TEXT NOT NULL,
                   making TEXT,
                   written INTEGER NOT NULL DEFAULT 0,
                   created_at INTEGER NOT NULL,
                   updated_at INTEGER NOT NULL
               )"""
        )
        conn.execute(
            """CREATE TABLE IF NOT EXISTS research_sources (
                   mission_id TEXT NOT NULL,
                   id TEXT NOT NULL,
                   url TEXT NOT NULL,
                   title TEXT NOT NULL,
                   kind TEXT NOT NULL,
                   at INTEGER NOT NULL,
                   PRIMARY KEY (mission_id, id)
               )"""
        )
        conn.execute(
            """CREATE TABLE IF NOT EXISTS research_claims (
                   mission_id TEXT NOT NULL,
                   id TEXT NOT NULL,
                   source_id TEXT NOT NULL,
                   text TEXT NOT NULL,
                   snippet TEXT NOT NULL,
                   confidence TEXT NOT NULL,
                   at INTEGER NOT NULL,
                   PRIMARY KEY (mission_id, id)
               )"""
        )
        conn.execute(
            """CREATE TABLE IF NOT EXISTS research_outputs (
                   mission_id TEXT NOT NULL,
                   format TEXT NOT NULL,
                   content TEXT NOT NULL,
                   updated_at INTEGER NOT NULL,
                   PRIMARY KEY (mission_id, format)
               )"""
        )
        # v17: a mission's follow-up rounds (the questions the user said it missed) and the questions
        # the model thinks it still leaves open.
        mission_columns = {row[1] for row in conn.execute("PRAGMA table_info(research_missions)")}
        # v18: the rewrite under way (a follow-up's or another model's) and the model it writes with.
        for column in ("followups", "suggestions", "pending", "writer"):
            if column not in mission_columns:
                conn.execute(f"ALTER TABLE research_missions ADD COLUMN {column} TEXT")
        # v19: the model the main agent ran the research on, read from its session once it stopped.
        if "researcher" not in mission_columns:
            conn.execute("ALTER TABLE research_missions ADD COLUMN researcher TEXT")
        # v18: every version of what a mission delivered, and why it was written again.
        conn.execute(
            """CREATE TABLE IF NOT EXISTS research_revisions (
                   mission_id TEXT NOT NULL,
                   number INTEGER NOT NULL,
                   reason TEXT NOT NULL,
                   detail TEXT,
                   outline TEXT NOT NULL,
                   outputs TEXT NOT NULL,
                   claims INTEGER NOT NULL,
                   at INTEGER NOT NULL,
                   PRIMARY KEY (mission_id, number)
               )"""
        )
        # v4: a session has a worktree in every repo of its project. v5: its newest plan file. v10: a
        # session's Theseus settings, kept so old rows and this schema agree (nothing reads it since
        # Theseus became Auto). v15: the folder its generated files go to. v25: the task AFK
        # started it for, kept with the session so its pull request still names it after the claim.
        # v28's stage record went with the stage machine in v58, below.
        columns = {row[1] for row in conn.execute("PRAGMA table_info(project_sessions)")}
        for column in ("repos", "plan_file", "theseus", "files_dir", "task"):
            if column not in columns:
                conn.execute(f"ALTER TABLE project_sessions ADD COLUMN {column} TEXT")
        # v20: token counts per UTC day, model and mode, for the community leaderboard.
        conn.execute(
            """CREATE TABLE IF NOT EXISTS community_usage (
                   day TEXT NOT NULL,
                   model TEXT NOT NULL,
                   mode TEXT NOT NULL,
                   input INTEGER NOT NULL DEFAULT 0,
                   output INTEGER NOT NULL DEFAULT 0,
                   cache_write INTEGER NOT NULL DEFAULT 0,
                   cache_read INTEGER NOT NULL DEFAULT 0,
                   calls INTEGER NOT NULL DEFAULT 0,
                   PRIMARY KEY (day, model, mode)
               )"""
        )
        # v21: tokens per UTC day, provider and model, for the leaderboard's Top providers.
        conn.execute(
            """CREATE TABLE IF NOT EXISTS community_providers (
                   day TEXT NOT NULL,
                   provider TEXT NOT NULL,
                   model TEXT NOT NULL,
                   tokens INTEGER NOT NULL DEFAULT 0,
                   PRIMARY KEY (day, provider, model)
               )"""
        )
        # v22: the model a chat's calls ran on, so its thread can show where it changed.
        conn.execute(
            """CREATE TABLE IF NOT EXISTS model_changes (
                   session_id TEXT NOT NULL,
                   at INTEGER NOT NULL,
                   model TEXT NOT NULL,
                   provider TEXT,
                   PRIMARY KEY (session_id, at)
               )"""
        )
        # v23: a project left to work its own tasks — AFK's switch, which is the project's own
        # setting rather than the device's (afk.py).
        conn.execute(
            """CREATE TABLE IF NOT EXISTS project_afk (
                   project_id TEXT PRIMARY KEY,
                   enabled INTEGER NOT NULL,
                   at INTEGER NOT NULL
               )"""
        )
        # v24: the task AFK holds for that project, and the last refusal it met on GitHub, which the
        # app's sheet shows (afk.py). A task is one JSON row: repo, number, title, url, created_at.
        # v26: the session working that task — the one a restart adopts and the app is told about
        # when nothing is running it — and why nothing is (afk.py).
        afk_columns = {row[1] for row in conn.execute("PRAGMA table_info(project_afk)")}
        for column, kind in (
            ("task", "TEXT"),
            ("claimed_at", "INTEGER"),
            ("refusal", "TEXT"),
            ("refused_at", "INTEGER"),
            ("session_id", "TEXT"),
            ("stalled", "TEXT"),
            ("stalled_at", "INTEGER"),
            # v30: the Prompt the project's AFK work is told — how it is carried out, in the user's
            # own words, beside AFK's fixed brief. Empty is the bot's default method, so nothing has
            # to be stored for a project nobody has edited (prompt_builder.py).
            ("prompt", "TEXT"),
        ):
            if column not in afk_columns:
                conn.execute(f"ALTER TABLE project_afk ADD COLUMN {column} {kind}")
        # v29's workflow pick, v27's two skill columns and v29's library table went with the stage
        # machine in v58, below: nothing reads them, and a store upgraded from below never grows
        # them on the way there.
        # v31: a comparison's options and criteria, the model that judges it, and the option and
        # criterion each claim was read for (research.py).
        mission_columns = {row[1] for row in conn.execute("PRAGMA table_info(research_missions)")}
        for column in ("options", "criteria", "judge"):
            if column not in mission_columns:
                conn.execute(f"ALTER TABLE research_missions ADD COLUMN {column} TEXT")
        claim_columns = {row[1] for row in conn.execute("PRAGMA table_info(research_claims)")}
        for column in ("option_id", "criterion_id"):
            if column not in claim_columns:
                conn.execute(f"ALTER TABLE research_claims ADD COLUMN {column} TEXT")
        # v65: a mission's runs, one per lane (research.py). A mission had one run on its own row
        # before; that run is its one lane's, the lane named "" whose session is research-<id>.
        conn.execute(
            """CREATE TABLE IF NOT EXISTS research_runs (
                   mission_id TEXT NOT NULL,
                   lane TEXT NOT NULL,
                   run_id TEXT NOT NULL,
                   PRIMARY KEY (mission_id, lane)
               )"""
        )
        if version < 65:
            conn.execute(
                """INSERT OR IGNORE INTO research_runs (mission_id, lane, run_id)
                   SELECT id, '', run_id FROM research_missions WHERE run_id IS NOT NULL"""
            )
        # v66: a verification's read-back (research.py): the claim restated, its parts, the terms
        # taken literally, and why it can't be checked when it can't.
        mission_columns = {row[1] for row in conn.execute("PRAGMA table_info(research_missions)")}
        # v67: how strict its lanes are about their sources.
        for column in ("restatement", "parts", "terms", "uncheckable", "strictness"):
            if column not in mission_columns:
                conn.execute(f"ALTER TABLE research_missions ADD COLUMN {column} TEXT")
        # v68: a verification's claim says which way it bears on which part, and which lane read it;
        # a lane's run keeps how it ended, so Try again restarts only the lanes that didn't complete.
        claim_columns = {row[1] for row in conn.execute("PRAGMA table_info(research_claims)")}
        for column in ("stance", "part_id", "lane"):
            if column not in claim_columns:
                conn.execute(f"ALTER TABLE research_claims ADD COLUMN {column} TEXT")
        run_columns = {row[1] for row in conn.execute("PRAGMA table_info(research_runs)")}
        if "ended" not in run_columns:
            conn.execute("ALTER TABLE research_runs ADD COLUMN ended TEXT")
        # v69: the queries each of a verification's lanes searched, in the order it searched them.
        conn.execute(
            """CREATE TABLE IF NOT EXISTS research_searches (
                   mission_id TEXT NOT NULL,
                   lane TEXT NOT NULL,
                   query TEXT NOT NULL,
                   PRIMARY KEY (mission_id, lane, query)
               )"""
        )
        # v71: a literature review (research.py). `review` is what the user confirmed (the field, the
        # years, the criteria, the queries, the cap, preprints) and `funnel` what the search and the
        # screening counted. A paper is a source: its metadata is the index's, `screening` is where
        # it stands (found, include, unsure, exclude, unscreened) with the reason and what it failed,
        # `dropped` the fields its quote check threw out, and
        # `evidence_level` how much of it was read (full, abstract, metadata). `abstract` and
        # `text_urls` are working data the reading needs across a restart, cleared when it ends.
        mission_columns = {row[1] for row in conn.execute("PRAGMA table_info(research_missions)")}
        for column in ("review", "funnel"):
            if column not in mission_columns:
                conn.execute(f"ALTER TABLE research_missions ADD COLUMN {column} TEXT")
        source_columns = {row[1] for row in conn.execute("PRAGMA table_info(research_sources)")}
        for column in (
            "doi", "venue", "authors", "screening", "screen_reason", "screen_fails", "evidence_level",
            "abstract", "text_urls",
        ):
            if column not in source_columns:
                conn.execute(f"ALTER TABLE research_sources ADD COLUMN {column} TEXT")
        for column in ("year", "preprint", "dropped"):
            if column not in source_columns:
                conn.execute(f"ALTER TABLE research_sources ADD COLUMN {column} INTEGER")
        claim_columns = {row[1] for row in conn.execute("PRAGMA table_info(research_claims)")}
        for column in ("field", "theme"):
            if column not in claim_columns:
                conn.execute(f"ALTER TABLE research_claims ADD COLUMN {column} TEXT")
        # v92: a visit mission (research.py). `visit` is its confirmed brief and plan as JSON; a
        # claim carries the section it was read for, the place, venue, dish, area or hotel it is
        # about (`place_id`, numbered by kind, with the name the researcher gave it) and the diets
        # its passage was recorded as confirming, as JSON.
        if "visit" not in mission_columns:
            conn.execute("ALTER TABLE research_missions ADD COLUMN visit TEXT")
        for column in ("section", "place_id", "place_name", "diets"):
            if column not in claim_columns:
                conn.execute(f"ALTER TABLE research_claims ADD COLUMN {column} TEXT")
        # v93: what a researcher did that no claim shows — its searches, the passages claim_add
        # refused and the pages it couldn't read again — counted for the mission's diagnostics.
        for column in READING_COUNTS:
            if column not in mission_columns:
                conn.execute(f"ALTER TABLE research_missions ADD COLUMN {column} INTEGER NOT NULL DEFAULT 0")
        # v32: the messages triage sent out of a Main thread, for its Moved markers (moves.py).
        # v33: a v32 store also had a thread_session column nothing read; it is rebuilt without it.
        move_columns = {row[1] for row in conn.execute("PRAGMA table_info(main_moves)")}
        if "thread_session" in move_columns:
            conn.execute("ALTER TABLE main_moves RENAME TO main_moves_old")
            conn.execute("DROP INDEX IF EXISTS main_moves_session")
        conn.execute(
            """CREATE TABLE IF NOT EXISTS main_moves (
                   id TEXT PRIMARY KEY,
                   session_id TEXT NOT NULL,
                   text TEXT NOT NULL,
                   thread TEXT NOT NULL,
                   at INTEGER NOT NULL,
                   undone INTEGER NOT NULL DEFAULT 0
               )"""
        )
        conn.execute("CREATE INDEX IF NOT EXISTS main_moves_session ON main_moves (session_id, at)")
        if "thread_session" in move_columns:
            conn.execute(
                """INSERT INTO main_moves (id, session_id, text, thread, at, undone)
                   SELECT id, session_id, text, thread, at, undone FROM main_moves_old"""
            )
            conn.execute("DROP TABLE main_moves_old")
        # v34: settings the host keeps for the bot that aren't Hermes's own config: the triage model
        # (triage.py).
        conn.execute(
            """CREATE TABLE IF NOT EXISTS host_settings (
                   key TEXT PRIMARY KEY,
                   value TEXT NOT NULL
               )"""
        )
        # v35: what Undo needs of a move: its thread's session and queued item, whether the move
        # opened the thread, and the message as Main would have run it.
        move_columns = {row[1] for row in conn.execute("PRAGMA table_info(main_moves)")}
        for column, kind in (
            ("thread_session", "TEXT"),
            ("item", "TEXT"),
            ("new", "INTEGER NOT NULL DEFAULT 0"),
            ("main_body", "TEXT"),
            ("files", "TEXT"),
        ):
            if column not in move_columns:
                conn.execute(f"ALTER TABLE main_moves ADD COLUMN {column} {kind}")
        # v36: meetings and their audio parts, uploaded in pieces and transcribed on the host (meetings.py).
        conn.execute(
            """CREATE TABLE IF NOT EXISTS meetings (
                   id TEXT PRIMARY KEY,
                   profile TEXT,
                   title TEXT NOT NULL,
                   project_id TEXT,
                   kind TEXT NOT NULL,
                   stage TEXT NOT NULL,
                   parts INTEGER NOT NULL DEFAULT 0,
                   error TEXT,
                   transcript TEXT NOT NULL DEFAULT '[]',
                   duration INTEGER NOT NULL DEFAULT 0,
                   created_at INTEGER NOT NULL,
                   updated_at INTEGER NOT NULL
               )"""
        )
        conn.execute(
            """CREATE TABLE IF NOT EXISTS meeting_parts (
                   meeting_id TEXT NOT NULL,
                   n INTEGER NOT NULL,
                   start INTEGER NOT NULL,
                   content_type TEXT,
                   size INTEGER NOT NULL,
                   done INTEGER NOT NULL DEFAULT 0,
                   segments TEXT,
                   PRIMARY KEY (meeting_id, n)
               )"""
        )
        # v37: the notes written from a meeting's transcript, as JSON (meetings.py).
        meeting_columns = {row[1] for row in conn.execute("PRAGMA table_info(meetings)")}
        if "notes" not in meeting_columns:
            conn.execute("ALTER TABLE meetings ADD COLUMN notes TEXT")
        # v38: the questions asked about a meeting and the answers, in order (meetings.py).
        conn.execute(
            """CREATE TABLE IF NOT EXISTS meeting_chat (
                   meeting_id TEXT NOT NULL,
                   n INTEGER NOT NULL,
                   role TEXT NOT NULL,
                   text TEXT NOT NULL,
                   cites TEXT NOT NULL DEFAULT '[]',
                   at INTEGER NOT NULL,
                   PRIMARY KEY (meeting_id, n)
               )"""
        )
        # v40: a project works several tasks at once, so a hold is a row of its own instead of
        # columns on the project: one per claimed task, carrying the session working it and its own
        # stall clock (afk.py, ADR 0025). The task is the JSON the sheet already reads, and its
        # repository and number are what keep the same task from being held twice.
        conn.execute(
            """CREATE TABLE IF NOT EXISTS holds (
                   project_id TEXT NOT NULL,
                   task TEXT NOT NULL,
                   repo TEXT NOT NULL,
                   number INTEGER NOT NULL,
                   created_at TEXT,
                   claimed_at INTEGER,
                   session_id TEXT,
                   stalled TEXT,
                   stalled_at INTEGER,
                   PRIMARY KEY (project_id, repo, number)
               )"""
        )
        conn.execute("CREATE INDEX IF NOT EXISTS holds_session ON holds (session_id)")
        conn.execute("CREATE INDEX IF NOT EXISTS holds_project ON holds (project_id, created_at)")
        afk_columns = {row[1] for row in conn.execute("PRAGMA table_info(project_afk)")}
        for column, kind in (
            # How many tasks the project may hold at once, nothing being one (afk.py).
            ("pick_count", "INTEGER"),
            # The prompt library entry the project's Prompt was copied from, and nothing for a
            # Prompt nobody copied (ADR 0043).
            ("prompt_id", "TEXT"),
        ):
            if column not in afk_columns:
                conn.execute(f"ALTER TABLE project_afk ADD COLUMN {column} {kind}")
        # The one hold a project could have before this becomes its first row, with the session
        # working it and the clock it was claimed on. Only a store younger than v40 held its task in
        # columns: a newer one keeps its holds as rows, and the dead `task` column still describes
        # work it may have given back years of upgrades ago. So the column is read once, on the
        # upgrade that made holds rows, and never again — a later version's migration finds the
        # column still there and must not turn a freed task into a hold.
        if version < 40 and "task" in afk_columns:
            for row in conn.execute(
                """SELECT project_id, task, session_id, claimed_at, stalled, stalled_at
                   FROM project_afk WHERE task IS NOT NULL"""
            ).fetchall():
                _carry_hold(conn, row)
        # v39: the wake posted for a finished subagent, and the live id a card stops it by — both
        # keyed by the child's own session id, since that is all the app has (delegation.py).
        conn.execute(
            """CREATE TABLE IF NOT EXISTS subagent_wakes (
                   subagent_id TEXT PRIMARY KEY,
                   parent_id TEXT NOT NULL,
                   run_id TEXT,
                   at INTEGER NOT NULL
               )"""
        )
        conn.execute(
            """CREATE TABLE IF NOT EXISTS subagent_agents (
                   subagent_id TEXT PRIMARY KEY,
                   agent_id TEXT NOT NULL,
                   at INTEGER NOT NULL
               )"""
        )
        # v41: a wake is a batch per conversation, and it can be held, retried with a backoff or
        # dropped for a reason, so a mark carries what became of it (delegation.py). The columns
        # are additive: an older plugin reads the old ones and leaves these alone.
        wake_columns = {row[1] for row in conn.execute("PRAGMA table_info(subagent_wakes)")}
        for column, kind in (
            # NULL is a mark a v40 store wrote: a wake already posted, so it stays settled.
            ("status", "TEXT"),
            ("attempts", "INTEGER NOT NULL DEFAULT 0"),
            # Epoch ms the next attempt may go at; NULL when no backoff is pending.
            ("next_at", "INTEGER"),
            ("reason", "TEXT"),
        ):
            if column not in wake_columns:
                conn.execute(f"ALTER TABLE subagent_wakes ADD COLUMN {column} {kind}")
        # A batch's intent, written before its post so a restart mid-post re-posts the same key
        # instead of a second run. ``run_id`` stays NULL until the post answered.
        conn.execute(
            """CREATE TABLE IF NOT EXISTS subagent_wake_batches (
                   id TEXT PRIMARY KEY,
                   root TEXT NOT NULL,
                   members TEXT NOT NULL,
                   text TEXT NOT NULL,
                   created_at INTEGER NOT NULL,
                   run_id TEXT
               )"""
        )
        # v42: the batch's intent also carries the model its run is posted with (delegation.py), for
        # the same reason it carries the text: a retry has to re-post the same bytes under the
        # batch's key, and a pin read again at the post would be a changed payload core refuses.
        # Additive, and NULL on a batch written before this: its retry names no model, as every
        # wake did then.
        batch_columns = {
            row[1] for row in conn.execute("PRAGMA table_info(subagent_wake_batches)")
        }
        for column in ("provider", "model"):
            if column not in batch_columns:
                conn.execute(f"ALTER TABLE subagent_wake_batches ADD COLUMN {column} TEXT")
        # The watcher asks for a conversation's unconfirmed batch on every look; the partial
        # index keeps that a handful of rows on a store that has carried years of finished ones.
        conn.execute(
            """CREATE INDEX IF NOT EXISTS wake_batch_open
                   ON subagent_wake_batches (root, created_at) WHERE run_id IS NULL"""
        )
        # The orphan pass asks for every still-held wake on every look; the partial index keeps
        # that off the sent rows a store accumulates, one per posted wake.
        conn.execute(
            """CREATE INDEX IF NOT EXISTS held_wakes
                   ON subagent_wakes (parent_id) WHERE status = 'held'"""
        )
        # The chat list is keyed by chat id, but a run knows only its Hermes session — which an app
        # chat keeps inside its value. The delegation sweep asks for one of those per conversation
        # every 5 seconds, so the expression index answers it off the row that names the session
        # instead of decoding every chat in the store (chats.by_session). A value that isn't JSON
        # stops the index being built, and that chat list is already one `chats.read` can't read:
        # saying so is better than refusing the migration, and the store every other reader uses.
        try:
            conn.execute(
                """CREATE INDEX IF NOT EXISTS chat_session
                       ON chats (json_extract(value, '$.hermesSessionId'))"""
            )
        except sqlite3.Error:
            logger.debug("gots: the chat list carries a value that isn't JSON")
        # v44: a bot's dictations — one row per finished take, written by the app when its words
        # landed — and the clock its last clear stamped, which is how a device's mirror learns that
        # its rows above the stamp are gone without comparing ids (dictations.py, ADR 0060).
        conn.execute(CREATE_DICTATIONS)
        conn.execute(
            """CREATE TABLE IF NOT EXISTS dictation_state (
                   profile TEXT PRIMARY KEY,
                   cleared_at INTEGER NOT NULL DEFAULT 0
               )"""
        )
        # v45: the log is keyed per profile, and `device` is gone. A store that ran the build before
        # that change has `id` alone as its key, where a second profile's write of the same id is
        # dropped by INSERT OR IGNORE and then read back as a row it never stored. CREATE TABLE IF
        # NOT EXISTS cannot change a key, so the table is rebuilt with its rows carried over.
        columns = {row[1] for row in conn.execute("PRAGMA table_info(dictations)")}
        if "device" in columns:
            conn.execute("ALTER TABLE dictations RENAME TO dictations_v44")
            conn.execute(CREATE_DICTATIONS)
            # `id` was unique in the old shape, so no row can collide with another on the way in.
            conn.execute(
                """INSERT OR IGNORE INTO dictations (id, profile, text, words, ms, at)
                       SELECT id, profile, text, words, ms, at FROM dictations_v44"""
            )
            conn.execute("DROP TABLE dictations_v44")
        # v46: the log's clock is the host's (dictations.py, ADR 0060). `at` is when the words were
        # said, which a device's clock decides and a wrong one misplaces; the order, the pages and the
        # fingerprint read `seen_at`, stamped when the row landed. Rows written before this are
        # backfilled with their own `at`, which is the order they were already read in, so nothing
        # moves for a store that has been in use.
        dictation_columns = {
            row[1] for row in conn.execute("PRAGMA table_info(dictations)")
        }
        if "seen_at" not in dictation_columns:
            conn.execute("ALTER TABLE dictations ADD COLUMN seen_at INTEGER NOT NULL DEFAULT 0")
            conn.execute("UPDATE dictations SET seen_at = at")
        # The page no longer reads `at`, so its index would only cost every write.
        conn.execute("DROP INDEX IF EXISTS dictation_time")
        # v47: one index for all three reads of the log (CREATE_DICTATION_READ).
        conn.execute("DROP INDEX IF EXISTS dictation_order")
        conn.execute(CREATE_DICTATION_READ)
        if "heard" not in dictation_columns:
            conn.execute("ALTER TABLE dictations ADD COLUMN heard TEXT")
        # v49: what tidied a take, kept beside its two texts (dictations.py, ADR 0074). A row written
        # before this reads as one whose cleanup was not recorded: no level, nothing changed, and no
        # provider or model named.
        if "level" not in dictation_columns:
            conn.execute("ALTER TABLE dictations ADD COLUMN level TEXT")
        if "cleaned" not in dictation_columns:
            conn.execute("ALTER TABLE dictations ADD COLUMN cleaned INTEGER NOT NULL DEFAULT 0")
        if "provider" not in dictation_columns:
            conn.execute("ALTER TABLE dictations ADD COLUMN provider TEXT")
        if "model" not in dictation_columns:
            conn.execute("ALTER TABLE dictations ADD COLUMN model TEXT")
        # v50: a close, and the report it ended with (closes.py, ADR 0080). `repos` is the session's
        # own snapshot, because a successful removal deletes the session row this could otherwise be
        # read from.
        conn.execute(
            """CREATE TABLE IF NOT EXISTS session_closes (
                   session_id TEXT PRIMARY KEY,
                   project_id TEXT,
                   state TEXT NOT NULL,
                   started_at INTEGER NOT NULL,
                   ended_at INTEGER,
                   repos TEXT NOT NULL,
                   removed INTEGER,
                   kept TEXT,
                   results TEXT,
                   error TEXT
               )"""
        )
        # The close owed after a restart is read once at boot; the finished ones a device reads are
        # found by their time.
        conn.execute(
            """CREATE INDEX IF NOT EXISTS close_open
                   ON session_closes (started_at) WHERE state = 'closing'"""
        )
        conn.execute(
            """CREATE INDEX IF NOT EXISTS close_ended
                   ON session_closes (ended_at) WHERE ended_at IS NOT NULL"""
        )
        # v51's `routine_messages` (a routine's message waiting for its chat to be free) is gone with
        # the write path: a delivery pushes a notification now, so a new store never makes the table,
        # and a store that still has one is dropped at start (`platform_gots.drop_waiting`) rather
        # than published into a chat that no longer has a row.
        # v53: when the host wrote a move, beside the time the reader sent it. `at` is the reader's
        # clock (ADR 0089), so retention — which asks how old a row is on this host — cannot read it:
        # a device an hour behind would have its own move's body dropped the moment it landed. Rows
        # written before this column keep `at`, which is what the sweep pruned by then.
        move_columns = {row[1] for row in conn.execute("PRAGMA table_info(main_moves)")}
        if "recorded_at" not in move_columns:
            conn.execute("ALTER TABLE main_moves ADD COLUMN recorded_at INTEGER")
        # v54: a composer's text belongs to a chat the user saved as a draft; the copies older
        # builds mirrored for a live composer go. A row whose value isn't JSON is left alone rather
        # than failing the whole migration, and no row's clock moves — only `value` is touched.
        conn.execute(
            """UPDATE chats SET value = json_remove(value, '$.draftText')
               WHERE value LIKE '%"draftText"%'
                 AND json_valid(value)
                 AND json_extract(value, '$.draftAt') IS NULL"""
        )
        # v58: the stage machine and the workflow library it ran are gone (ADR 0110), so the column
        # the stage record lived in and the three the library's pick and skills lived in go with
        # them. SQLite cannot drop a column, so both tables are rebuilt and every other column is
        # carried over — the shape v45's dictations set. The column lists below are the tables as
        # this version leaves them, spelled out rather than reused from the DDL above: that one is
        # the table before every later step's columns, and a rebuild from it would drop them all.
        # The one hold a project kept in columns before v40 is a row of its own by here (above), so
        # nothing is left to carry; a store that runs this twice finds nothing left to rebuild.
        afk_columns = {row[1] for row in conn.execute("PRAGMA table_info(project_afk)")}
        if afk_columns & {"workflow_id", "build_skill", "critique_skills"}:
            conn.execute("ALTER TABLE project_afk RENAME TO project_afk_v57")
            conn.execute(
                """CREATE TABLE project_afk (
                       project_id TEXT PRIMARY KEY,
                       enabled INTEGER NOT NULL,
                       at INTEGER NOT NULL,
                       task TEXT,
                       claimed_at INTEGER,
                       refusal TEXT,
                       refused_at INTEGER,
                       session_id TEXT,
                       stalled TEXT,
                       stalled_at INTEGER,
                       prompt TEXT,
                       pick_count INTEGER,
                       prompt_id TEXT
                   )"""
            )
            conn.execute(
                """INSERT OR IGNORE INTO project_afk
                       (project_id, enabled, at, task, claimed_at, refusal, refused_at, session_id,
                        stalled, stalled_at, prompt, pick_count, prompt_id)
                   SELECT project_id, enabled, at, task, claimed_at, refusal, refused_at, session_id,
                          stalled, stalled_at, prompt, pick_count, prompt_id
                   FROM project_afk_v57"""
            )
            conn.execute("DROP TABLE project_afk_v57")
        session_columns = {row[1] for row in conn.execute("PRAGMA table_info(project_sessions)")}
        if "pipeline" in session_columns:
            conn.execute("ALTER TABLE project_sessions RENAME TO project_sessions_v57")
            conn.execute(
                f"""CREATE TABLE project_sessions (
                       session_id TEXT PRIMARY KEY,
                       project_id TEXT NOT NULL,
                       repo_root TEXT NOT NULL,
                       path TEXT,
                       branch TEXT,
                       mode TEXT NOT NULL DEFAULT '{DEFAULT_MODE}',
                       plan_pending INTEGER NOT NULL DEFAULT 0,
                       created_at INTEGER NOT NULL,
                       repos TEXT,
                       plan_file TEXT,
                       files_dir TEXT,
                       task TEXT,
                       theseus TEXT
                   )"""
            )
            conn.execute(
                """INSERT OR IGNORE INTO project_sessions
                       (session_id, project_id, repo_root, path, branch, mode, plan_pending,
                        created_at, repos, plan_file, files_dir, task, theseus)
                   SELECT session_id, project_id, repo_root, path, branch, mode, plan_pending,
                          created_at, repos, plan_file, files_dir, task, theseus
                   FROM project_sessions_v57"""
            )
            conn.execute("DROP TABLE project_sessions_v57")
        conn.execute("DROP TABLE IF EXISTS workflows")
        conn.execute("DROP TABLE IF EXISTS app_pages")
        conn.execute("DROP TABLE IF EXISTS apps")
        # v60: a canvas is its bot's record and its versions are kept beside it (ADR 0113). `at` is
        # the record's change clock, the one the app merges by, and `session_id` is the Hermes
        # session the canvas is edited in — the chat's, which a run's own session reaches through
        # the compression walk (sessions.chat_session). `version` is the version the user sees — the
        # current one, which an undo moves back a version without deleting the ones above it — and a
        # canvas with none yet is 0.
        conn.execute(
            """CREATE TABLE IF NOT EXISTS canvases (
                   id TEXT PRIMARY KEY,
                   title TEXT NOT NULL,
                   session_id TEXT NOT NULL,
                   chat_id TEXT NOT NULL,
                   version INTEGER NOT NULL DEFAULT 0,
                   pinned INTEGER NOT NULL DEFAULT 0,
                   archived INTEGER NOT NULL DEFAULT 0,
                   at INTEGER NOT NULL,
                   created_at INTEGER NOT NULL
               )"""
        )
        # v70: whether this canvas's data is copied into the host's OKF vault, the canvas's own
        # switch and no setting of the app's (canvas_vault.py). Off for every canvas an older store
        # holds, since a backup nobody asked for is not one to start.
        if version < 70:
            canvas_columns = {row[1] for row in conn.execute("PRAGMA table_info(canvases)")}
            if "vault" not in canvas_columns:
                conn.execute("ALTER TABLE canvases ADD COLUMN vault INTEGER NOT NULL DEFAULT 0")
        # v64: the picture a canvas's tile draws (canvases.py, #934). It is the canvas's, not a
        # version's, so a record written before one keeps drawing its mark until a write names one.
        if version < 64:
            canvas_columns = {row[1] for row in conn.execute("PRAGMA table_info(canvases)")}
            if "image" not in canvas_columns:
                conn.execute("ALTER TABLE canvases ADD COLUMN image TEXT")
        # v72: the mark a canvas's pinned row draws (canvases.py, #1065). `mark` is one lucide icon's
        # name or one emoji; it is the record's rather than the pin's, so every device draws the same
        # row, and it is absent until a user chooses one — a canvas nobody marked draws the app's own
        # frame.
        if version < 72:
            canvas_columns = {row[1] for row in conn.execute("PRAGMA table_info(canvases)")}
            if "mark" not in canvas_columns:
                conn.execute("ALTER TABLE canvases ADD COLUMN mark TEXT")
        # v63: the record's folded-away flag is the reader's "Archived" (canvases.py, #933). A store
        # written before the name carries the first one, and the state is the same state under it.
        if version < 63:
            canvas_columns = {row[1] for row in conn.execute("PRAGMA table_info(canvases)")}
            if "hidden" in canvas_columns and "archived" not in canvas_columns:
                conn.execute("ALTER TABLE canvases RENAME COLUMN hidden TO archived")
        # v77: whether this canvas's requests are builds on their own sessions rather than writes on
        # the canvas's own (ADR 0170, builds.py). Off for every canvas an older store holds, since a
        # canvas made before builds keeps the one-session path it was built with.
        if version < 77:
            canvas_columns = {row[1] for row in conn.execute("PRAGMA table_info(canvases)")}
            if "builds" not in canvas_columns:
                conn.execute("ALTER TABLE canvases ADD COLUMN builds INTEGER NOT NULL DEFAULT 0")
        # A version's `tools` is the consent list it declared, kept with the words it was written
        # for: a page reads what its own version declared, never a later one's.
        conn.execute(
            """CREATE TABLE IF NOT EXISTS canvas_versions (
                   canvas_id TEXT NOT NULL,
                   version INTEGER NOT NULL,
                   html TEXT NOT NULL,
                   tools TEXT,
                   at INTEGER NOT NULL,
                   PRIMARY KEY (canvas_id, version)
               )"""
        )
        # v77: what a build's publish carries on the version it writes (ADR 0170, builds.py): the
        # requests that made it and its own summary. Both are the version's, so an undo takes the
        # whole build back with it, and both are absent for a version a write made — a version
        # written by a canvas's own session carries no build's requests.
        if version < 77:
            version_columns = {row[1] for row in conn.execute("PRAGMA table_info(canvas_versions)")}
            if "requests" not in version_columns:
                conn.execute("ALTER TABLE canvas_versions ADD COLUMN requests TEXT")
            if "summary" not in version_columns:
                conn.execute("ALTER TABLE canvas_versions ADD COLUMN summary TEXT")
        # v77: a canvas's builds (ADR 0170, builds.py). One row a build — the session it runs on, the
        # phase it is in, the requests it took and the reply it ended on. A canvas has at most one
        # open build, so the phase is what a read looks for; the rows of finished builds stay, since
        # a version's summary is read back through the build that published it.
        conn.execute(
            """CREATE TABLE IF NOT EXISTS canvas_builds (
                   id TEXT PRIMARY KEY,
                   canvas_id TEXT NOT NULL,
                   session_id TEXT NOT NULL,
                   phase TEXT NOT NULL,
                   requests TEXT NOT NULL,
                   summary TEXT,
                   run_id TEXT,
                   at INTEGER NOT NULL,
                   created_at INTEGER NOT NULL
               )"""
        )
        if version < 77:
            conn.execute(
                "CREATE INDEX IF NOT EXISTS canvas_builds_canvas ON canvas_builds (canvas_id, at)"
            )
        # v78: the plan a build filed and whether it waits for the reader's Approve (ADR 0170,
        # builds.py). A build files its plan before it writes, and a plan that waits holds the
        # build open until the reader approves it — so the plan's words ride the build record the
        # lane reads, and the wait flag is what the publish path asks before it publishes.
        if version < 78:
            build_columns = {row[1] for row in conn.execute("PRAGMA table_info(canvas_builds)")}
            if "plan" not in build_columns:
                conn.execute("ALTER TABLE canvas_builds ADD COLUMN plan TEXT")
            if "wait" not in build_columns:
                conn.execute(
                    "ALTER TABLE canvas_builds ADD COLUMN wait INTEGER NOT NULL DEFAULT 0"
                )
        # v79: what a build's checks said of the version it published (ADR 0171, the canvas builds
        # plan's step 10). `flag` is on the version, and on the build the flag its last check
        # answered; `rounds` counts the checks it has run, since a build stops checking at the cap;
        # and `checked` is the draft's digest at that check, which is how a turn that changed
        # nothing is told from one that did. A build older than this has run no round and checked
        # nothing, which is exactly what the defaults say.
        if version < 79:
            version_columns = {row[1] for row in conn.execute("PRAGMA table_info(canvas_versions)")}
            if "flag" not in version_columns:
                conn.execute("ALTER TABLE canvas_versions ADD COLUMN flag TEXT")
            build_columns = {row[1] for row in conn.execute("PRAGMA table_info(canvas_builds)")}
            if "flag" not in build_columns:
                conn.execute("ALTER TABLE canvas_builds ADD COLUMN flag TEXT")
            if "rounds" not in build_columns:
                conn.execute("ALTER TABLE canvas_builds ADD COLUMN rounds INTEGER NOT NULL DEFAULT 0")
            if "checked" not in build_columns:
                conn.execute("ALTER TABLE canvas_builds ADD COLUMN checked TEXT")
        # v80: whether the canvas chat has already been told its build waits on a plan (the canvas
        # builds plan's step 12, builds.py). The push goes once for one wait, and a plan revised by
        # a message is the same wait; the marker clears when the wait does, so a wait after an
        # approval is new news. A build from before this has told nobody.
        if version < 80:
            build_columns = {row[1] for row in conn.execute("PRAGMA table_info(canvas_builds)")}
            if "waiting" not in build_columns:
                conn.execute("ALTER TABLE canvas_builds ADD COLUMN waiting INTEGER NOT NULL DEFAULT 0")
        # v81: where a build is and what it is doing (the canvas builds plan's step 13, builds.py).
        # `phase` now names the work a build is in — planning, waiting, building, checking,
        # publishing, then published, failed or stopped — rather than a bare `open`, and `activity`
        # is the one line the lane draws under it. `version` is the version the build published, so
        # a lane's row names it without reading the canvas's whole history. A build left open by an
        # older plugin is put in the phase its wait already said it was in.
        if version < 81:
            build_columns = {row[1] for row in conn.execute("PRAGMA table_info(canvas_builds)")}
            if "activity" not in build_columns:
                conn.execute("ALTER TABLE canvas_builds ADD COLUMN activity TEXT")
            if "version" not in build_columns:
                conn.execute("ALTER TABLE canvas_builds ADD COLUMN version INTEGER")
            conn.execute(
                "UPDATE canvas_builds SET phase = CASE WHEN wait = 1 THEN 'waiting' ELSE 'building' END"
                " WHERE phase = 'open'"
            )
        if version < 82:
            conn.execute(
                """CREATE TABLE IF NOT EXISTS canvas_build_steps (
                       build_id TEXT NOT NULL,
                       ordinal INTEGER NOT NULL,
                       phase TEXT NOT NULL,
                       started_at INTEGER NOT NULL,
                       ended_at INTEGER,
                       flag TEXT,
                       PRIMARY KEY (build_id, ordinal)
                   )"""
            )
        # v83: the takes a charm's presses become (`takes.py`). `at` is the instant the take was
        # spoken, in epoch seconds, and `offset` the phone's own minutes east of UTC at the drain, so
        # an entry's day is its own and never moves with a reader's zone; `stamped` says that instant
        # was stamped on arrival rather than by a charm's clock, which a charm never linked to one
        # holds as 0. The words land in `transcript` once the host's speech model has heard them, and
        # `digest` — the audio's SHA-256 — is unique, so a take the phone posted twice is the entry
        # the first post made. The bytes live under `plugin-data/gots/takes/<id>/` and are deleted
        # as the words land; the row outlives them, since the day note draws the words and never the
        # audio. `reading` is what the bot made of the take (v84, `take_reading.py`) — the title, the
        # gist and the acts it did or proposed, drawn with the entry, NULL where the answer was none.
        #
        # Both tables here are deliberately unversioned: a table that only ever arrives whole is its
        # own migration under `IF NOT EXISTS`, and a version gate would keep a store older than the
        # gate from holding a take it can already draw. Only a column added to one needs a version.
        conn.execute(
            """CREATE TABLE IF NOT EXISTS take (
                   id TEXT PRIMARY KEY,
                   profile TEXT NOT NULL DEFAULT '',
                   at INTEGER NOT NULL,
                   offset INTEGER NOT NULL DEFAULT 0,
                   ms INTEGER NOT NULL,
                   stamped INTEGER NOT NULL DEFAULT 0,
                   state TEXT NOT NULL,
                   transcript TEXT,
                   reading TEXT,
                   error TEXT,
                   digest TEXT NOT NULL,
                   created_at INTEGER NOT NULL,
                   updated_at INTEGER NOT NULL
               )"""
        )
        conn.execute("CREATE UNIQUE INDEX IF NOT EXISTS take_digest ON take (digest)")
        # The only index a take reads by besides its digest: a day is each row's own clock and
        # offset, so a day read takes the profile's rows in the order it walks them.
        conn.execute("CREATE INDEX IF NOT EXISTS take_at ON take (profile, at)")
        # `take_days` is the day note's header (the take plan's step 10): two sentences about one
        # day, keyed by the newest change among the entries they were written from, so a second ask
        # inside an unchanged day answers what is held rather than spending another call. The key is
        # (profile, day) (v85): one store serves every bot a multiplexed host runs, and a header
        # written over one profile's day is not another profile's to draw. Deliberately unversioned,
        # as `take` is above.
        conn.execute(
            """CREATE TABLE IF NOT EXISTS take_days (
                   profile TEXT NOT NULL DEFAULT '',
                   day TEXT NOT NULL,
                   header TEXT,
                   from_at INTEGER NOT NULL DEFAULT 0,
                   at INTEGER NOT NULL DEFAULT 0,
                   PRIMARY KEY (profile, day)
               )"""
        )
        # v89: the takes a store made under the word before this one, moved into the pair above
        # (`takes.py`). A host that ran the build before the rename — or one that took this build
        # first, which created the new pair empty beside the old — holds its takes and its days in
        # `ramble` and `ramble_days`, so without this pass a day the reader had already written is a
        # day the Charm would answer nothing about. Nothing is read from either table once it has
        # come across, so both go with it.
        if version < 89:
            _adopt_old_takes(conn)
            _adopt_take_audio(path)
        # v86: a restore copies an old version forward as a new one rather than moving the pointer,
        # so nothing is lost (canvases.py `restore`). `restored_from` is the version it copied, on
        # the version and on the finished build that records it in the lane; an undo reads it to
        # walk back past what was restored rather than toggling between the two.
        if version < 86:
            version_columns = {row[1] for row in conn.execute("PRAGMA table_info(canvas_versions)")}
            if "restored_from" not in version_columns:
                conn.execute("ALTER TABLE canvas_versions ADD COLUMN restored_from INTEGER")
            build_columns = {row[1] for row in conn.execute("PRAGMA table_info(canvas_builds)")}
            if "restored_from" not in build_columns:
                conn.execute("ALTER TABLE canvas_builds ADD COLUMN restored_from INTEGER")
        # v87: whether this canvas's page came from outside this host — a file someone shared, a
        # canvas from the gallery — and so is drawn under the tighter policy (canvases.py `foreign`).
        # Read by the column rather than the version alone, so a store whose own v87 was another
        # change — the takes' rename, say — still gets it.
        canvas_columns = {row[1] for row in conn.execute("PRAGMA table_info(canvases)")}
        if "foreign_page" not in canvas_columns:
            conn.execute("ALTER TABLE canvases ADD COLUMN foreign_page INTEGER NOT NULL DEFAULT 0")
        # v90: where a Gallery canvas came from — the store, its slug, version and commit as JSON —
        # so an update can be offered and applied (gallery.py). Read by the column, as v87 is.
        if "source" not in canvas_columns:
            conn.execute("ALTER TABLE canvases ADD COLUMN source TEXT")
        # v91: the store version a page came from, written with the page, so an undo of a Gallery
        # update puts `source` back with the page it restores (canvases.py `_restore`); and what a
        # lane row is, so "this version took no session" is a fact rather than an empty string.
        version_columns = {row[1] for row in conn.execute("PRAGMA table_info(canvas_versions)")}
        if "store_version" not in version_columns:
            conn.execute("ALTER TABLE canvas_versions ADD COLUMN store_version TEXT")
        # v94: optional widget HTML document and widget metadata (`sizes`, `default_size`,
        # `refresh_minutes`) versioned alongside the canvas's main page so undo and restore revert
        # both together (`canvases.py`).
        if "widget_html" not in version_columns:
            conn.execute("ALTER TABLE canvas_versions ADD COLUMN widget_html TEXT")
        if "widget_meta" not in version_columns:
            conn.execute("ALTER TABLE canvas_versions ADD COLUMN widget_meta TEXT")
        # v102: the host draws no widget pictures any more (ADR 0317).
        if version < 102:
            conn.execute("DROP TABLE IF EXISTS canvas_widget_renders")
            _drop_widget_pictures(path)
        build_columns = {row[1] for row in conn.execute("PRAGMA table_info(canvas_builds)")}
        if "updated_to" not in build_columns:
            conn.execute("ALTER TABLE canvas_builds ADD COLUMN updated_to TEXT")
        if "kind" not in build_columns:
            conn.execute(
                "ALTER TABLE canvas_builds ADD COLUMN kind TEXT NOT NULL DEFAULT 'build'"
            )
        if "healed" not in build_columns:
            conn.execute("ALTER TABLE canvas_builds ADD COLUMN healed INTEGER NOT NULL DEFAULT 0")
        # v61: the data a canvas keeps, one row per document of one collection. `value` is the
        # document as JSON and `at` is the host's clock when it was written, since the page owns the
        # data and a device's copy is only the page it was drawn from. No version or undo reads or
        # writes this table: a canvas's data outlives the page that kept it (canvases.py).
        conn.execute(
            """CREATE TABLE IF NOT EXISTS canvas_docs (
                   canvas_id TEXT NOT NULL,
                   collection TEXT NOT NULL,
                   id TEXT NOT NULL,
                   value TEXT NOT NULL,
                   at INTEGER NOT NULL,
                   PRIMARY KEY (canvas_id, collection, id)
               )"""
        )
        # v62: the user's answer for one tool a canvas's page calls, kept for the canvas rather than
        # a version or a device: a version declares a tool, and whether the page may call it is the
        # user's answer, which outlives the version that asked (canvases.py, ADR 0114). `at` is the
        # host's clock the answer was recorded at. A row that is absent is a tool never asked about,
        # which is not the same as one refused.
        conn.execute(
            """CREATE TABLE IF NOT EXISTS canvas_grants (
                   canvas_id TEXT NOT NULL,
                   tool TEXT NOT NULL,
                   allowed INTEGER NOT NULL,
                   at INTEGER NOT NULL,
                   PRIMARY KEY (canvas_id, tool)
               )"""
        )
        if version < 62:
            _drop_uncallable_tools(conn)
        # v73: what a chat's last failed turn ended with (failures.py, ADR 0157). `text` is the run's
        # own words for the failure, which the transcript's notice never carries, and `at` is when
        # that run ended, so a reason older than the turn it would explain is left alone. One row per
        # session: a chat draws its newest failure, and the one before it is history.
        conn.execute(
            """CREATE TABLE IF NOT EXISTS session_failures (
                   session_id TEXT PRIMARY KEY,
                   text TEXT NOT NULL,
                   at INTEGER NOT NULL
               )"""
        )
        # v74: an approval's buttons (`answers.py`). `token` is the SHA-256 of what the tray was
        # given — the token itself is never written — `choice` is what that button answers, `once` or
        # `deny` and nothing else a press could ask for, `target` is the run's or the room member's
        # approval it settles, as JSON, and `expires_at` is the push's own TTL. `used_at` is what makes
        # a second press answer nothing; spent and expired rows are pruned as each approval mints.
        conn.execute(
            """CREATE TABLE IF NOT EXISTS answer_tokens (
                   token TEXT PRIMARY KEY,
                   choice TEXT NOT NULL,
                   target TEXT NOT NULL,
                   expires_at INTEGER NOT NULL,
                   used_at INTEGER
               )"""
        )
        # v75: a link the relay carries is pressed only by a phone this bot knows (device_keys.py,
        # ADR 0168). `signed` marks a token whose press must carry a signature from one of the keys in
        # `device_keys`; a store from before reads every token as one a press alone redeems, which is
        # what those links were minted as.
        token_columns = {row[1] for row in conn.execute("PRAGMA table_info(answer_tokens)")}
        if "signed" not in token_columns:
            conn.execute("ALTER TABLE answer_tokens ADD COLUMN signed INTEGER NOT NULL DEFAULT 0")
        # `key` is the phone's public key as X.509 SubjectPublicKeyInfo DER, made in its Android
        # Keystore and never able to leave it; `key_id` is that DER's SHA-256, which a press names it
        # by. One row per device, so a reinstall's new key replaces the old one.
        conn.execute(
            """CREATE TABLE IF NOT EXISTS device_keys (
                   device TEXT PRIMARY KEY,
                   key_id TEXT NOT NULL UNIQUE,
                   key BLOB NOT NULL,
                   at INTEGER NOT NULL
               )"""
        )
        # v76: the notifications a phone's tray may still be showing (push.py). A publish over ntfy
        # writes the (category, id) it went out under, since ntfy clears a notification by its
        # sequence id and a dismissal names only the id; a clear reads them and forgets them. One
        # row per pair, so a newer publish of the same thing keeps its place.
        conn.execute(
            """CREATE TABLE IF NOT EXISTS push_live (
                   category TEXT NOT NULL,
                   session_id TEXT NOT NULL,
                   at INTEGER NOT NULL,
                   PRIMARY KEY (category, session_id)
               )"""
        )
        # v95: the read status of every item, kept on the host that owns it rather than in the
        # account's documents (`reads.py`, ADR 0254). One row per item, the moment it was last read
        # on any of the account's devices; the merge keeps the later moment and never the earlier,
        # so two devices reading the same item can't fight. `at` is indexed because a device asks
        # for what moved after its last look, and it is the only clock either query orders by.
        conn.execute(
            """CREATE TABLE IF NOT EXISTS reads (
                   id TEXT PRIMARY KEY,
                   at INTEGER NOT NULL
               )"""
        )
        conn.execute("CREATE INDEX IF NOT EXISTS read_at ON reads (at)")
        # v96: which of a meeting's action items are done, as a JSON list of their places in the
        # notes (meetings.py).
        meeting_columns = {row[1] for row in conn.execute("PRAGMA table_info(meetings)")}
        if "done_items" not in meeting_columns:
            conn.execute("ALTER TABLE meetings ADD COLUMN done_items TEXT NOT NULL DEFAULT '[]'")
        # v97: the shelf (shelf.py). One shelf per host, in the root profile's store, shared by the
        # host's bots: `bot` is the profile that saved an item, `scope` the profile its reading runs
        # under. `state` is reading, ready, failed or link (kept as a bare link). `points`, `tags`
        # are JSON lists. The text lives in `shelf_parts`, one row per part in reading order, and part
        # -1 is the item's own title, why, take, summary and tags, so a search finds those too.
        conn.execute(
            """CREATE TABLE IF NOT EXISTS shelf_items (
                   id TEXT PRIMARY KEY,
                   bot TEXT NOT NULL,
                   scope TEXT,
                   saved_by TEXT NOT NULL,
                   how TEXT NOT NULL,
                   kind TEXT NOT NULL,
                   url TEXT,
                   file_name TEXT,
                   title TEXT NOT NULL DEFAULT '',
                   why TEXT NOT NULL DEFAULT '',
                   take TEXT NOT NULL DEFAULT '',
                   summary TEXT NOT NULL DEFAULT '',
                   points TEXT NOT NULL DEFAULT '[]',
                   tags TEXT NOT NULL DEFAULT '[]',
                   note TEXT,
                   words INTEGER NOT NULL DEFAULT 0,
                   state TEXT NOT NULL,
                   step TEXT,
                   error TEXT,
                   done INTEGER NOT NULL DEFAULT 0,
                   later_until INTEGER,
                   read_at INTEGER,
                   session_id TEXT,
                   created_at INTEGER NOT NULL,
                   updated_at INTEGER NOT NULL
               )"""
        )
        conn.execute("CREATE INDEX IF NOT EXISTS shelf_items_created ON shelf_items (created_at)")
        conn.execute(
            """CREATE TABLE IF NOT EXISTS shelf_parts (
                   item_id TEXT NOT NULL,
                   part INTEGER NOT NULL,
                   title TEXT NOT NULL DEFAULT '',
                   text TEXT NOT NULL,
                   words INTEGER NOT NULL DEFAULT 0,
                   PRIMARY KEY (item_id, part)
               )"""
        )
        # The full-text index over the parts, where this sqlite has FTS5; without it a search reads
        # the parts with LIKE.
        try:
            conn.execute(
                """CREATE VIRTUAL TABLE IF NOT EXISTS shelf_fts USING fts5(
                       title, text, item_id UNINDEXED, part UNINDEXED, tokenize = 'porter unicode61'
                   )"""
            )
        except sqlite3.OperationalError:
            logger.info("gots: this sqlite has no FTS5, so the shelf searches without an index")
        conn.execute(
            """CREATE TABLE IF NOT EXISTS shelf_uses (
                   item_id TEXT NOT NULL,
                   session_id TEXT NOT NULL,
                   bot TEXT NOT NULL,
                   at INTEGER NOT NULL,
                   PRIMARY KEY (item_id, session_id)
               )"""
        )
        conn.execute(
            """CREATE TABLE IF NOT EXISTS shelf_asks (
                   id TEXT PRIMARY KEY,
                   bot TEXT NOT NULL,
                   scope TEXT,
                   question TEXT NOT NULL,
                   state TEXT NOT NULL,
                   answer TEXT,
                   error TEXT,
                   created_at INTEGER NOT NULL,
                   updated_at INTEGER NOT NULL
               )"""
        )
        conn.execute(
            """CREATE TABLE IF NOT EXISTS sync_docs (
                   name TEXT PRIMARY KEY,
                   data TEXT NOT NULL,
                   etag TEXT NOT NULL,
                   updated_at INTEGER NOT NULL
               )"""
        )
        conn.execute(
            """CREATE TABLE IF NOT EXISTS sync_group (
                   host_id TEXT NOT NULL,
                   group_id TEXT,
                   sync_server TEXT,
                   updated_at INTEGER NOT NULL
               )"""
        )
        conn.execute(
            """CREATE TABLE IF NOT EXISTS sync_members (
                   group_id TEXT NOT NULL,
                   host_id TEXT NOT NULL,
                   name TEXT NOT NULL,
                   address TEXT NOT NULL,
                   updated_at INTEGER NOT NULL,
                   PRIMARY KEY (group_id, host_id)
               )"""
        )
        # v100: a routine's answer a busy chat refused, kept until its turn ends (routine_row.py,
        # ADR 0276). One row per delivery, keyed by the job and the run, and dropped when written.
        conn.execute(
            """CREATE TABLE IF NOT EXISTS routine_rows (
                   key TEXT PRIMARY KEY,
                   session_id TEXT NOT NULL,
                   job_id TEXT NOT NULL,
                   run TEXT NOT NULL,
                   text TEXT NOT NULL,
                   attempts INTEGER NOT NULL DEFAULT 0,
                   at INTEGER NOT NULL
               )"""
        )
        # v101: the classifier's typed fields beside a chat's last failed turn (`failures.py`). A
        # store from before keeps its rows with the four columns empty, and a host before Hermes
        # 1.0.5 leaves them empty on every failure.
        failure_columns = {row[1] for row in conn.execute("PRAGMA table_info(session_failures)")}
        for column, kind in (
            ("failure_class", "TEXT"),
            ("failure_retryable", "INTEGER"),
            ("failure_resets_at", "REAL"),
            ("failure_attempts", "INTEGER"),
        ):
            if column not in failure_columns:
                conn.execute(f"ALTER TABLE session_failures ADD COLUMN {column} {kind}")
        conn.execute(
            """CREATE TABLE IF NOT EXISTS automations (
                   id TEXT PRIMARY KEY,
                   body TEXT NOT NULL,
                   is_on INTEGER NOT NULL DEFAULT 0,
                   next_at INTEGER,
                   created_at INTEGER NOT NULL,
                   updated_at INTEGER NOT NULL
               )"""
        )
        conn.execute(
            """CREATE TABLE IF NOT EXISTS automation_runs (
                   id TEXT PRIMARY KEY,
                   automation_id TEXT NOT NULL,
                   body TEXT NOT NULL,
                   set_off TEXT NOT NULL,
                   state TEXT NOT NULL,
                   error TEXT,
                   started_at INTEGER NOT NULL,
                   ended_at INTEGER
               )"""
        )
        conn.execute(
            "CREATE INDEX IF NOT EXISTS automation_run ON automation_runs (automation_id, started_at)"
        )
        conn.execute(
            """CREATE TABLE IF NOT EXISTS automation_steps (
                   seq INTEGER PRIMARY KEY AUTOINCREMENT,
                   run_id TEXT NOT NULL,
                   step_id TEXT NOT NULL,
                   round INTEGER NOT NULL DEFAULT 1,
                   item TEXT,
                   state TEXT NOT NULL,
                   result TEXT,
                   preview TEXT,
                   count INTEGER,
                   cut INTEGER NOT NULL DEFAULT 0,
                   error TEXT,
                   went TEXT,
                   started_at INTEGER NOT NULL,
                   ended_at INTEGER
               )"""
        )
        conn.execute("CREATE INDEX IF NOT EXISTS automation_step ON automation_steps (run_id, seq)")
        conn.execute(
            """CREATE TABLE IF NOT EXISTS automation_grants (
                   bot TEXT NOT NULL,
                   server TEXT NOT NULL,
                   PRIMARY KEY (bot, server)
               )"""
        )
        conn.execute(f"PRAGMA user_version = {SCHEMA_VERSION}")


def _columns(conn: sqlite3.Connection, table: str) -> list[str]:
    """One table's column names, in the order it holds them."""
    return [row[1] for row in conn.execute(f"PRAGMA table_info({table})")]


def _has(conn: sqlite3.Connection, name: str) -> bool:
    """Whether this store holds a table by that name."""
    return (
        conn.execute(
            "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?", (name,)
        ).fetchone()
        is not None
    )


def _adopt_old_takes(conn: sqlite3.Connection) -> None:
    """v89's pass: every take a store kept under the word before this one, in the tables it reads now.

    Both tables are copied column by column, by name, so a store older than a column simply has no
    value for it and the new table's default stands — v83's take has no `reading`, and its day's
    header has no `profile`, which is the empty one every take of that store was written as. A row
    the new table already holds is left alone: a take by its id or by its digest, since the digest is
    what makes the phone's second post the one entry, and a day by its key. The old names go with the
    copy; nothing reads them again.
    """
    if _has(conn, "ramble"):
        known = _columns(conn, "take")
        shared = [name for name in known if name in _columns(conn, "ramble")]
        for row in conn.execute(f"SELECT {', '.join(shared)} FROM ramble").fetchall():
            values = dict(zip(shared, row))
            if conn.execute(
                "SELECT 1 FROM take WHERE id = ? OR digest = ?", (values["id"], values["digest"])
            ).fetchone():
                continue
            conn.execute(
                f"INSERT INTO take ({', '.join(shared)})"
                f" VALUES ({', '.join('?' * len(shared))})",
                [values[name] for name in shared],
            )
        conn.execute("DROP INDEX IF EXISTS ramble_digest")
        conn.execute("DROP INDEX IF EXISTS ramble_at")
        conn.execute("DROP TABLE ramble")
    # The v85 store built its re-keyed header table under this name and renamed it, so one that
    # stopped between the two holds the new shape under the old name; either is the day's header.
    for old in ("ramble_days", "ramble_days_profiled"):
        if not _has(conn, old):
            continue
        shared = [name for name in _columns(conn, "take_days") if name in _columns(conn, old)]
        columns = shared if "profile" in shared else ["profile", *shared]
        for row in conn.execute(f"SELECT {', '.join(shared)} FROM {old}").fetchall():
            values = {"profile": "", **dict(zip(shared, row))}
            if conn.execute(
                "SELECT 1 FROM take_days WHERE profile = ? AND day = ?",
                (values["profile"], values["day"]),
            ).fetchone():
                continue
            conn.execute(
                f"INSERT INTO take_days ({', '.join(columns)})"
                f" VALUES ({', '.join('?' * len(columns))})",
                [values[name] for name in columns],
            )
        conn.execute(f"DROP TABLE {old}")


def _adopt_take_audio(path: Path) -> None:
    """v89's pass over the bytes: what a store left under ``rambles/`` moves into ``takes/``.

    A take's audio lives under ``plugin-data/gots/takes/<id>/``, and the build before the rename
    kept it under ``rambles/<id>/``. A heard take's bytes are deleted by design once its words land,
    so this folder is usually empty — the move is for the counted exception, a take whose hearing
    failed and whose audio is still there. A folder the new name already holds is left as it is
    rather than overwritten, and the old one goes once nothing is left in it.

    A folder that cannot be moved is said and left: the rows are the store's and the bytes are not,
    so a host whose disk refuses this one pass still opens with every take it had.
    """
    old = path.parent / "rambles"
    if not old.is_dir():
        return
    new = path.parent / "takes"
    try:
        new.mkdir(parents=True, exist_ok=True)
        for entry in old.iterdir():
            if (new / entry.name).exists():
                continue
            shutil.move(str(entry), str(new / entry.name))
        old.rmdir()
    except (OSError, shutil.Error):
        logger.warning("gots: couldn't move the takes %s holds into %s", old, new, exc_info=True)


def _drop_widget_pictures(path: Path) -> None:
    """v102's pass over the bytes: the pictures ``canvas_widget_renders`` named, kept in a
    ``widgets`` folder in each canvas's own. One that can't be removed is only a stray file."""
    for folder in (path.parent / "canvas").glob("*/widgets"):
        shutil.rmtree(folder, ignore_errors=True)


def _drop_uncallable_tools(conn: sqlite3.Connection) -> None:
    """v62's pass over the tool names an earlier build stored in ``canvas_versions.tools``.

    A declared name is an option row the sheet draws and a grant the host accepts, and the rule for
    one tightened (``canvases._tool_name``): a name kept from before it — ``todo_list``, with no
    server half — is a declaration nothing can call, so the sheet would offer a switch that can
    never be set and ``may_call`` would ask for a call that can never be made. A name the rule
    refuses is no declaration, so each row keeps only the names it accepts, in their order.
    """
    # By path, since canvases imports this module: the rule is asked where it lives rather than
    # restated here, where the two copies would drift.
    from . import canvases

    for canvas_id, number, tools in conn.execute(
        "SELECT canvas_id, version, tools FROM canvas_versions WHERE tools IS NOT NULL"
    ).fetchall():
        try:
            declared = json.loads(tools)
        except ValueError:
            declared = []
        if not isinstance(declared, list):
            declared = []
        kept = [name for name in declared if canvases.declarable(name)]
        if kept != declared:
            conn.execute(
                "UPDATE canvas_versions SET tools = ? WHERE canvas_id = ? AND version = ?",
                (json.dumps(kept), canvas_id, number),
            )
