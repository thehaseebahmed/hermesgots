"""Research missions (``research/...``): a question turned into a cited guide, quiz or glossary.

A mission goes brief → scope → reading → drafting → reviewing → delivered, and runs on the host so
it carries on with the app closed:

- **Brief.** A model call (``ctx.llm``) reads the user's question back as a title, goal, format,
  audience and depth, which the user edits and confirms.
- **Scope Gate.** Another call proposes an outline; the user edits it, picks the kinds of source
  and approves. Nothing is researched before that: it is the mission's one designed pause.
- **Reading.** The researcher is an ordinary Hermes run in a session of its own
  (``research-<mission>``), started over loopback like the queue's runs (``outbox.post``). It finds
  sources with Hermes's web tools and records every fact with the ``claim_add`` tool, which
  fetches the page again and refuses a passage the page doesn't hold. Those claims are the ledger.
- **Drafting.** The writer is ``ctx.llm`` again, one call per outline point, and sees only the
  ledger. Each sentence ends with the ids of the claims behind it (``[c3]``), saved section by
  section, so the app shows the guide building.
- **Reviewing.** Plain code, not a model: a sentence without a marker, or whose markers name no
  claim, is flagged as having no source.

A Compare & decide mission reads the same way, with every claim tagged by the option and criterion
it bears on, and drafts a memo instead: an advocate per option makes its case, each answers the
others', and one judge scores every option on every criterion from the ledger. The ranking is code
(``decide``), never the judge's.

A literature review reads no page an agent found: the plugin searches a scholarly index
(``scholar.py``), screens the candidates against the user's criteria, reads what is open and extracts
the same few fields from each paper, each kept only with a quote found in the text it fetched. No
Hermes run is started for it.

Another format (a quiz, a glossary) is written later from the same ledger, without new reading.
A delivered mission is written again, whole, when the user asks the questions it missed (read for
first) or picks another model to write it; every delivery is kept as a revision with its reason.
"""

from __future__ import annotations

import calendar
import concurrent.futures
import contextlib
import html
import ipaddress
import json
import logging
import math
import re
import sqlite3
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from collections import OrderedDict
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple

from . import events, model_timeout, process, push, scholar, tools_common
from .store import READING_COUNTS, connect, home_of

logger = logging.getLogger(__name__)


# How much of a judge's reply is logged when nothing of it survives the checks.
REPLY_LOG_CHARS = 4000


_ID_AT_START = re.compile(r"^\W*([A-Za-z]+\d+)(?!\w)")


def _ref(value: Any, names: Dict[str, str]) -> Optional[str]:
    """The id a judge's reference means, or None. ``names`` is id -> name ('' for none). A judge is
    shown "- p1: <text>" and "Option o1 (<name>)" and echoes them back in several shapes: the id, the id
    with its text after it, the id in brackets, or the name alone. An id leading the reference wins, then
    a name that is exactly one entry's (any case); a name two entries share names neither."""
    if not isinstance(value, str):
        return None
    text = value.strip()
    if text in names:
        return text
    led = _ID_AT_START.match(text)
    if led and led.group(1) in names:
        return led.group(1)
    named = [key for key, name in names.items() if name and name.strip().casefold() == text.casefold()]
    return named[0] if len(named) == 1 else None


def _kept_nothing(purpose: str, answer: Dict[str, Any]) -> None:
    """A judge answered and every tag or score failed the checks: the reply is the only way to see
    which check, so it goes to the log (the host's own, cut to ``REPLY_LOG_CHARS``)."""
    logger.warning(
        "gots.research.%s kept nothing; its reply was: %s", purpose, json.dumps(answer, ensure_ascii=False)[:REPLY_LOG_CHARS]
    )

# The plugin context, kept by wire() so llm_gate can see whether the host offers ctx.llm.
ctx: Any = None

FORMATS = ("guide", "quiz", "glossary")
# A comparison delivers one thing, the memo; there are no other formats to make.
COMPARE_FORMAT = "memo"
VERIFY_FORMAT = "verdict"
LITERATURE_FORMAT = "review"
MAX_QUERIES = 6
MAX_REVIEW_CRITERIA = 6
MIN_CAP = 5
DEFAULT_CAP = 25
MAX_CAP = 40
# The screening reads at most this many candidates for every paper the cap allows.
SCREEN_FACTOR = 3
# A review of one paper is that paper; fewer than this with a quoted finding fails the reading.
MIN_PAPERS = 2
MIN_QUOTE = 12
# Quotes are kept short: enough to find the passage, never a stretch of the paper.
MAX_QUOTE = 500
MAX_FIELD = 400
# A fetched page counts as the paper's text only when it is this long; a landing page that holds
# the abstract and a link is not the paper.
FULL_TEXT_WORDS = 1500
MAX_PAPER_CHARS = 80_000
FIRST_YEAR = 1800
MIN_OPTIONS = 2
MAX_OPTIONS = 5
MIN_CRITERIA = 2
MAX_CRITERIA = 6
MAX_NAME = 60
MAX_WEIGHT = 5
MAX_SCORE = 10
# Totals this many points apart or fewer (of 100) read as a tie.
CLOSE_POINTS = 5
DEPTHS = ("overview", "deep")
SOURCE_KINDS = ("papers", "docs", "articles", "videos", "forums")
SOURCE_NAMES = {
    "papers": "research papers",
    "docs": "official documentation",
    "articles": "articles and blogs",
    "videos": "videos and talks",
    "forums": "forums",
}
VISIT_FORMAT = "visit"
VISIT_KINDS = ("official", "guides", "reviews", "forums")
VISIT_KIND_NAMES = {
    "official": "official sites (the place's, venue's or hotel's own, a government or tourist board)",
    "guides": "travel guides",
    "reviews": "reviews",
    "forums": "forums",
}
VISIT_SECTIONS = ("centre", "places", "food", "stay")
PLACE_KINDS = {"place": "v", "venue": "w", "dish": "d", "area": "a", "hotel": "h"}
PLACE_SECTIONS = {"place": "places", "venue": "food", "dish": "food", "area": "stay", "hotel": "stay"}
DIETS = ("vegan", "vegetarian", "pescatarian", "halal", "kosher", "gluten_free")
STAY_KINDS = ("hotel", "rental")
BUDGETS = ("any", "budget", "mid", "luxury")
MAX_PLAN_POINTS = 8
MAX_PLACE = 120
SESSION_PREFIX = "research-"
ONE_LANE = ""
MAX_INPUT = 2000
MAX_GOAL = 600
MAX_AUDIENCE = 160
MAX_TITLE = 120
MAX_POINTS = 6
MAX_POINT = 200
MAX_PARTS = 4
MAX_TERMS = 8
# A follow-up round adds at most this many questions, each a section of its own, and the outline
# grows to at most MAX_OUTLINE points that way.
MAX_FOLLOWUPS = 3
MAX_OUTLINE = 12
MAX_SUGGESTIONS = 3
MAX_MODEL = 200
MAX_CLAIMS = 120
# A visit covers up to four sections, each a list of named things that each take two to four claims
# (where, what, price, a diet).
VISIT_MAX_CLAIMS = 2 * MAX_CLAIMS
MAX_CLAIM = 600
MIN_SNIPPET = 20
# What a lane searched is kept for the reader, up to this many queries a lane, each cut this short.
MAX_SEARCHES = 40
MAX_QUERY = 300
MAX_SNIPPET = 1200
# Fewer than this and there is nothing worth writing from.
MIN_CLAIMS = 3
FETCH_TIMEOUT_S = 20
FETCH_MAX_BYTES = 6 * 1024 * 1024
PAGE_CACHE = 24
MONITOR_SECONDS = 2.0
ACTIVE = {"queued", "running", "waiting_for_approval", "stopping"}
INCOMPLETE_ENDS = ("failed", "cancelled", "interrupted")
VERIFY_STANCES = ("supports", "refutes", "context")
TOOL = "claim_add"

# Set by register() and _wire_api_server.
ctx: Any = None
_context = process.Kept()
adapter: Any = None


class ResearchError(Exception):
    def __init__(self, message: str, status: int = 400):
        super().__init__(message)
        self.status = status


def available() -> Optional[str]:
    """Why Research can't run on this host, or None when it can."""
    if getattr(ctx, "llm", None) is None:
        return "This Hermes can't make the model calls Research needs. Update Hermes."
    return None


def llm_gate() -> Dict[str, bool]:
    """Whether the host config lets this plugin pick the provider and model of a model call
    (``plugins.entries.gots.llm.allow_*_override``). A call on the profile's own model needs
    neither, so both flags are False until the user grants them."""
    allowed = {"model": False, "provider": False}
    if getattr(ctx, "llm", None) is None:
        return allowed
    try:
        from hermes_cli.config import load_config

        entry = ((load_config().get("plugins") or {}).get("entries") or {}).get("gots") or {}
        llm = entry.get("llm") or {}
        allowed = {
            "model": bool(llm.get("allow_model_override")),
            "provider": bool(llm.get("allow_provider_override")),
        }
    except Exception:
        logger.debug("gots: couldn't read the plugin's llm trust flags", exc_info=True)
    return allowed


# --- the database ------------------------------------------------------------------------------


def _open(path: Path):
    import sqlite3

    conn = connect(path)
    conn.row_factory = sqlite3.Row
    return conn


def _now() -> int:
    return int(time.time() * 1000)


def _loads(text: Optional[str], default: Any) -> Any:
    try:
        return json.loads(text) if text else default
    except ValueError:
        return default


def _summary(row: Any, conn: Any) -> Dict[str, Any]:
    counts = conn.execute(
        # A paper a review screened out, or never reached, is not one of its sources.
        """SELECT (SELECT COUNT(*) FROM research_sources WHERE mission_id = ?
                       AND (screening IS NULL OR screening IN ('include', 'unsure'))),
                  (SELECT COUNT(*) FROM research_claims WHERE mission_id = ?)""",
        (row["id"], row["id"]),
    ).fetchone()
    return {
        "id": row["id"],
        "type": row["type"],
        "input": row["input"],
        "title": row["title"],
        "goal": row["goal"],
        "format": row["format"],
        "audience": row["audience"],
        "depth": row["depth"],
        "outline": _loads(row["outline"], []),
        "source_kinds": _loads(row["source_kinds"], []),
        "stage": row["stage"],
        "busy": row["busy"],
        "error": row["error"],
        "formats": _loads(row["formats"], []),
        "making": row["making"],
        "written": row["written"],
        "followups": _loads(row["followups"], []),
        "suggestions": _loads(row["suggestions"], []),
        "pending": _loads(row["pending"], None),
        "writer": _loads(row["writer"], None),
        "researcher": _loads(row["researcher"], None),
        "options": _loads(row["options"], []),
        "criteria": _loads(row["criteria"], []),
        "judge": _loads(row["judge"], None),
        "restatement": row["restatement"],
        "parts": _loads(row["parts"], []),
        "terms": _loads(row["terms"], []),
        "uncheckable": row["uncheckable"],
        "strictness": row["strictness"],
        "review": _loads(row["review"], None),
        "funnel": _loads(row["funnel"], None),
        "visit": _loads(row["visit"], None),
        "found": counts[0],
        "claims": counts[1],
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
    }


def _row(conn: Any, mission_id: str) -> Any:
    return conn.execute("SELECT * FROM research_missions WHERE id = ?", (mission_id,)).fetchone()


def _update(path: Path, mission_id: str, **fields: Any) -> None:
    for key in (
        "outline", "source_kinds", "formats", "followups", "suggestions", "pending", "writer", "researcher",
        "options", "criteria", "judge", "parts", "terms", "review", "funnel", "visit",
    ):
        if key in fields and fields[key] is not None and not isinstance(fields[key], str):
            fields[key] = json.dumps(fields[key])
    fields["updated_at"] = _now()
    columns = ", ".join(f"{key} = ?" for key in fields)
    conn = _open(path)
    try:
        conn.execute(
            f"UPDATE research_missions SET {columns} WHERE id = ?", (*fields.values(), mission_id)
        )
    finally:
        conn.close()
    events.note("research", mission_id, path, True)


def missions(path: Path) -> List[Dict[str, Any]]:
    if not path.exists():
        return []
    conn = _open(path)
    try:
        rows = conn.execute("SELECT * FROM research_missions ORDER BY created_at DESC").fetchall()
        return [_summary(row, conn) for row in rows]
    finally:
        conn.close()


def mission(path: Path, mission_id: str) -> Optional[Dict[str, Any]]:
    """A mission with its ledger and what has been written from it."""
    if not path.exists():
        return None
    conn = _open(path)
    try:
        row = _row(conn, mission_id)
        if row is None:
            return None
        found = _summary(row, conn)
        found["ledger"] = _ledger(conn, mission_id)
        found["outputs"] = {
            out["format"]: _loads(out["content"], {})
            for out in conn.execute(
                "SELECT format, content FROM research_outputs WHERE mission_id = ?", (mission_id,)
            )
        }
        found.update(type_of(found).derived_fields(found))
        counted = diagnostics(found, row)
        if counted is not None:
            found["diagnostics"] = counted
        if type_of(found).keeps_searches:
            found["searches"] = _searches(conn, found)
        found["revisions"] = [
            {
                "number": rev["number"],
                "reason": rev["reason"],
                **_loads(rev["detail"], {}),
                "claims": rev["claims"],
                "at": rev["at"],
                "outline": _loads(rev["outline"], []),
                "outputs": _loads(rev["outputs"], {}),
            }
            for rev in conn.execute(
                "SELECT * FROM research_revisions WHERE mission_id = ? ORDER BY number", (mission_id,)
            )
        ]
        return found
    finally:
        conn.close()


def diagnostics(found: Dict[str, Any], row: Any) -> Optional[Dict[str, Any]]:
    """What the reading did, counted, so a thin result can be traced to its cause: the searches it
    made, the claims it kept and how many of them stand as supported, the passages refused, the
    claims kept on a page it couldn't read again, and for a visit the claims per section and the venues
    the diet rule leaves out. None for a type the plugin reads itself, where no researcher ran."""
    if type_of(found).read is not None:
        return None
    claims = found["ledger"]["claims"]
    out: Dict[str, Any] = {
        "searches": row["searched"],
        "claims": found["claims"],
        "cap": type_of(found).max_claims,
        # The diet rule's own test: a claim the researcher marked uncertain was fetched and found,
        # and still confirms nothing.
        "supported": sum(1 for claim in claims if claim["confidence"] == "supported"),
        **{column: row[column] for column in READING_COUNTS if column != "searched"},
    }
    if found["type"] == "visit":
        visit = found.get("visit") or {}
        covers = visit.get("covers") or []
        out["sections"] = dict.fromkeys(covers, 0)
        for claim in claims:
            if claim.get("section") in out["sections"]:
                out["sections"][claim["section"]] += 1
        things = visit_things(found)
        out["things"] = dict.fromkeys(PLACE_KINDS, 0)
        for thing in things.values():
            out["things"][thing["kind"]] += 1
        out["hidden"] = visit_venues(found, things)[1] if visit.get("diets") else 0
    return out


def _searches(conn: Any, found: Dict[str, Any]) -> Dict[str, List[str]]:
    """Each lane's searches, in the order it made them."""
    rows = conn.execute(
        "SELECT lane, query FROM research_searches WHERE mission_id = ? ORDER BY rowid", (found["id"],)
    ).fetchall()
    return {lane.name: [row["query"] for row in rows if row["lane"] == lane.name] for lane in lanes(found)}


def note_search(path: Path, mission_id: str, lane: str, query: Any) -> None:
    """Counts a search a researcher made and, in a type that keeps them, keeps its query once, while
    the lane has room for it."""
    if not path.exists():
        return
    conn = _open(path)
    try:
        _count(conn, mission_id, "searched")
        if not isinstance(query, str) or not query.strip():
            return
        query = query.strip()[:MAX_QUERY]
        row = _row(conn, mission_id)
        if row is None or not MISSION_TYPES[row["type"]].keeps_searches:
            return
        if lane not in {each.name for each in MISSION_TYPES[row["type"]].lanes}:
            return
        held = conn.execute(
            "SELECT COUNT(*) FROM research_searches WHERE mission_id = ? AND lane = ?", (mission_id, lane)
        ).fetchone()[0]
        if held < MAX_SEARCHES:
            conn.execute(
                "INSERT OR IGNORE INTO research_searches (mission_id, lane, query) VALUES (?, ?, ?)",
                (mission_id, lane, query),
            )
    finally:
        conn.close()


def _ledger(conn: Any, mission_id: str) -> Dict[str, List[Dict[str, Any]]]:
    sources = conn.execute(
        """SELECT id, title, url, kind, doi, year, venue, authors, preprint, screening, screen_reason,
                  screen_fails, evidence_level, dropped
           FROM research_sources WHERE mission_id = ? ORDER BY at, rowid""",
        (mission_id,),
    ).fetchall()
    claims = conn.execute(
        """SELECT id, text, source_id, snippet, confidence, option_id, criterion_id, stance, part_id,
                  lane, field, theme, section, place_id, place_name, diets, at FROM research_claims WHERE mission_id = ? ORDER BY at, rowid""",
        (mission_id,),
    ).fetchall()
    return {
        "sources": [_source(row) for row in sources],
        "claims": [
            {
                "id": row["id"],
                "text": row["text"],
                "source": row["source_id"],
                "snippet": row["snippet"],
                "confidence": row["confidence"],
                **({"option": row["option_id"], "criterion": row["criterion_id"]} if row["option_id"] or row["criterion_id"] else {}),
                **({"stance": row["stance"], "part": row["part_id"], "lane": row["lane"]} if row["stance"] else {}),
                **({"field": row["field"], "theme": row["theme"]} if row["field"] else {}),
                **(
                    {
                        "section": row["section"], "place": row["place_id"], "name": row["place_name"],
                        "diet": _loads(row["diets"], []), "at": row["at"],
                    }
                    if row["section"] else {}
                ),
            }
            for row in claims
        ],
    }


def _source(row: Any) -> Dict[str, Any]:
    """A source as a read shows it; a review's paper also carries the index's metadata, where its
    screening stands and how much of it was read."""
    source = {"id": row["id"], "title": row["title"], "url": row["url"], "kind": row["kind"]}
    if row["screening"]:
        source.update(
            doi=row["doi"] or "",
            year=row["year"],
            venue=row["venue"] or "",
            authors=_loads(row["authors"], []),
            preprint=bool(row["preprint"]),
            screening=row["screening"],
            screen_reason=row["screen_reason"] or "",
            screen_fails=row["screen_fails"] or "",
            evidence_level=row["evidence_level"],
            dropped=row["dropped"] or 0,
        )
    return source


def _text(value: Any, limit: int, name: str, required: bool = True) -> str:
    if value is None and not required:
        return ""
    if not isinstance(value, str) or (required and not value.strip()):
        raise ResearchError(f"{name} is required.")
    value = value.strip()
    if len(value) > limit:
        raise ResearchError(f"{name} is too long.")
    return value


def create(path: Path, profile: Optional[str], text: Any, kind: Any = "learn") -> Dict[str, Any]:
    """A new mission at the brief, whose read-back is still being worked out."""
    text = _text(text, MAX_INPUT, "The question")
    kind = kind or "learn"
    if kind not in MISSION_TYPES:
        raise ResearchError(
            "Only Learn & understand, Compare & decide, Verify a claim, Literature review and Visit a "
            "place missions can be started so far."
        )
    mission_id = f"r_{uuid.uuid4().hex[:16]}"
    now = _now()
    conn = _open(path)
    try:
        conn.execute(
            """INSERT INTO research_missions (id, profile, type, input, title, goal, format, audience,
                   depth, outline, source_kinds, stage, busy, formats, written, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, '', ?, '', 'overview', '[]', ?, 'brief', 'brief', '[]', 0,
                       ?, ?)""",
            (
                mission_id, profile, kind, text, _title_from(text),
                MISSION_TYPES[kind].default_format, json.dumps(list(MISSION_TYPES[kind].kinds[:3])), now, now,
            ),
        )
    finally:
        conn.close()
    events.note("research", mission_id, path, True)
    return mission(path, mission_id)  # type: ignore[return-value]


def _title_from(text: str) -> str:
    # Shown until the brief comes back.
    line = text.strip().splitlines()[0].rstrip(".?! ")
    return (line[:1].upper() + line[1:])[:MAX_TITLE]


def _need(path: Path, mission_id: str, stages: Tuple[str, ...]) -> Dict[str, Any]:
    found = mission(path, mission_id)
    if found is None:
        raise ResearchError("No such mission.", 404)
    if found["stage"] not in stages or found["busy"]:
        raise ResearchError("The mission has moved on; reload it.", 409)
    return found


def confirm_brief(path: Path, mission_id: str, body: Dict[str, Any]) -> Dict[str, Any]:
    """The user's brief: the outline is proposed next, from it."""
    found = _need(path, mission_id, ("brief",))
    return type_of(found).confirm_brief(path, mission_id, body)


def _confirm_learn_brief(path: Path, mission_id: str, body: Dict[str, Any]) -> Dict[str, Any]:
    fields = {
        "goal": _text(body.get("goal"), MAX_GOAL, "The goal"),
        "audience": _text(body.get("audience"), MAX_AUDIENCE, "The audience"),
        "format": body.get("format"),
        "depth": body.get("depth"),
    }
    if fields["format"] not in FORMATS:
        raise ResearchError("Pick a format.")
    if fields["depth"] not in DEPTHS:
        raise ResearchError("Pick a depth.")
    if body.get("title") is not None:
        fields["title"] = _text(body.get("title"), MAX_TITLE, "The title")
    _update(path, mission_id, **fields, stage="scope", busy="outline", outline=[], error=None)
    return mission(path, mission_id)  # type: ignore[return-value]


def _names(raw: Any, what: str) -> List[str]:
    if not isinstance(raw, list):
        raise ResearchError(f"The {what} are required.")
    names: List[str] = []
    for item in raw:
        name = item.get("name") if isinstance(item, dict) else item
        if isinstance(name, str) and name.strip():
            name = _text(name, MAX_NAME, f"A name in the {what}")
            if name.casefold() not in {other.casefold() for other in names}:
                names.append(name)
    return names


def compare_lists(raw_options: Any, raw_criteria: Any) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]]]:
    """A comparison's options and criteria as the user edited them, numbered o1.., k1.. in order."""
    names = _names(raw_options, "options")
    if not MIN_OPTIONS <= len(names) <= MAX_OPTIONS:
        raise ResearchError(f"Compare {MIN_OPTIONS} to {MAX_OPTIONS} options.")
    criteria: List[Dict[str, Any]] = []
    if not isinstance(raw_criteria, list):
        raise ResearchError("The criteria are required.")
    for item in raw_criteria:
        if not isinstance(item, dict) or not isinstance(item.get("name"), str) or not item["name"].strip():
            continue
        name = _text(item["name"], MAX_NAME, "A criterion")
        if name.casefold() in {c["name"].casefold() for c in criteria}:
            continue
        weight = item.get("weight")
        if not isinstance(weight, int) or isinstance(weight, bool) or not 1 <= weight <= MAX_WEIGHT:
            raise ResearchError(f"A criterion's weight is a whole number from 1 to {MAX_WEIGHT}.")
        criteria.append({"name": name, "weight": weight})
    if not MIN_CRITERIA <= len(criteria) <= MAX_CRITERIA:
        raise ResearchError(f"Judge on {MIN_CRITERIA} to {MAX_CRITERIA} criteria.")
    return (
        [{"id": f"o{i + 1}", "name": name} for i, name in enumerate(names)],
        [{"id": f"k{i + 1}", **criterion} for i, criterion in enumerate(criteria)],
    )


def _confirm_compare_brief(path: Path, mission_id: str, body: Dict[str, Any]) -> Dict[str, Any]:
    options, criteria = compare_lists(body.get("options"), body.get("criteria"))
    fields: Dict[str, Any] = {
        "goal": _text(body.get("goal"), MAX_GOAL, "The decision"),
        "audience": _text(body.get("audience"), MAX_AUDIENCE, "The audience"),
        "depth": body.get("depth"),
    }
    if fields["depth"] not in DEPTHS:
        raise ResearchError("Pick a depth.")
    if body.get("title") is not None:
        fields["title"] = _text(body.get("title"), MAX_TITLE, "The title")
    # The criteria are what gets researched, so they are the Scope Gate's outline: no model call.
    _update(
        path, mission_id, **fields, options=options, criteria=criteria, format=COMPARE_FORMAT, stage="scope",
        busy=None, outline=[criterion["name"] for criterion in criteria], error=None,
    )
    _tell(path, "research_scope", mission_id)
    return mission(path, mission_id)  # type: ignore[return-value]


def _confirm_verify_brief(path: Path, mission_id: str, body: Dict[str, Any]) -> Dict[str, Any]:
    found = mission(path, mission_id)
    if found and found["uncheckable"]:
        raise ResearchError("This claim can't be checked; start another.", 409)
    restatement = _text(body.get("restatement"), MAX_GOAL, "The restatement")
    parts = verify_parts(body.get("parts"))
    if not parts:
        raise ResearchError(f"Check 1 to {MAX_PARTS} parts.")
    terms = verify_terms(body.get("terms"))
    # The parts are what gets researched, so they are the Scope Gate's outline: no model call.
    _update(
        path, mission_id, restatement=restatement, parts=parts, terms=terms, stage="scope", busy=None,
        outline=[part["text"] for part in parts], error=None,
    )
    _tell(path, "research_scope", mission_id)
    return mission(path, mission_id)  # type: ignore[return-value]


def verify_parts(raw: Any) -> List[Dict[str, str]]:
    """A claim's parts as given, blank ones dropped, numbered p1.. in order; more than
    ``MAX_PARTS`` is refused."""
    if not isinstance(raw, list):
        raise ResearchError("The parts are required.")
    texts = []
    for item in raw:
        text = item.get("text") if isinstance(item, dict) else item
        if isinstance(text, str) and text.strip():
            texts.append(_text(text, MAX_POINT, "A part"))
    if len(texts) > MAX_PARTS:
        raise ResearchError(f"Check 1 to {MAX_PARTS} parts.")
    return [{"id": f"p{i + 1}", "text": text} for i, text in enumerate(texts)]


def verify_terms(raw: Any) -> List[str]:
    """The words a claim takes literally, as edited: trimmed, blank ones and repeats (whatever their
    case) dropped; more than ``MAX_TERMS`` is refused."""
    if raw is None:
        return []
    if not isinstance(raw, list):
        raise ResearchError("The terms are a list.")
    terms: List[str] = []
    for item in raw:
        if isinstance(item, str) and item.strip():
            term = _text(item, MAX_NAME, "A term")
            if term.casefold() not in {other.casefold() for other in terms}:
                terms.append(term)
    if len(terms) > MAX_TERMS:
        raise ResearchError(f"Take {MAX_TERMS} terms at most literally.")
    return terms


def edit_brief(path: Path, mission_id: str) -> Dict[str, Any]:
    """Back from the Scope Gate to the brief."""
    _need(path, mission_id, ("scope",))
    _update(path, mission_id, stage="brief", error=None)
    return mission(path, mission_id)  # type: ignore[return-value]


def approve_scope(path: Path, mission_id: str, body: Dict[str, Any]) -> Dict[str, Any]:
    """The Scope Gate passed: clears any earlier reading and puts the mission at reading."""
    found = _need(path, mission_id, ("scope",))
    return type_of(found).approve_scope(path, found, body)


def _source_kinds(body: Dict[str, Any], known: Tuple[str, ...] = SOURCE_KINDS) -> List[str]:
    """The Scope Gate's kinds of source, each known, repeats dropped; none is refused."""
    kinds = body.get("source_kinds")
    if not isinstance(kinds, list) or not kinds or any(kind not in known for kind in kinds):
        raise ResearchError("Pick the kinds of source.")
    return list(dict.fromkeys(kinds))


def _approve_learn_scope(path: Path, found: Dict[str, Any], body: Dict[str, Any]) -> Dict[str, Any]:
    mission_id = found["id"]
    points = body.get("outline")
    if not isinstance(points, list):
        raise ResearchError("The outline is required.")
    outline = [_text(point, MAX_POINT, "An outline point") for point in points if isinstance(point, str) and point.strip()]
    if not outline:
        raise ResearchError("The outline needs a point.")
    if len(outline) > MAX_POINTS:
        raise ResearchError(f"The outline can have {MAX_POINTS} points at most.")
    kinds = _source_kinds(body)
    _clear(path, mission_id)
    _update(
        path,
        mission_id,
        outline=outline,
        source_kinds=kinds,
        stage="reading",
        busy=None,
        error=None,
    )
    return mission(path, mission_id)  # type: ignore[return-value]


def pick_model(body: Dict[str, Any]) -> Optional[Dict[str, str]]:
    """A model the user picked (``{ provider, model }``), checked against what the host allows;
    None when they picked none, which is the profile's own."""
    if body.get("model") is None and body.get("provider") is None:
        return None
    model = _text(body.get("model"), MAX_MODEL, "The model")
    provider = _text(body.get("provider"), MAX_MODEL, "The provider", required=False)
    allowed = llm_gate()
    if not allowed["model"] or (provider and not allowed["provider"]):
        raise ResearchError(
            "This host doesn't let Gots pick the model. Allow it with `hermes plugins enable gots`.", 403
        )
    return {"provider": provider, "model": model} if provider else {"model": model}


def _approve_compare_scope(path: Path, found: Dict[str, Any], body: Dict[str, Any]) -> Dict[str, Any]:
    kinds = _source_kinds(body)
    judge = pick_model(body.get("judge") if isinstance(body.get("judge"), dict) else {})
    mission_id = found["id"]
    _clear(path, mission_id)
    _update(
        path, mission_id, source_kinds=kinds, judge=judge, stage="reading", busy=None,
        error=None,
    )
    return mission(path, mission_id)  # type: ignore[return-value]


# How strict a verification's lanes are about their sources: any source, or primary and reputable only.
STRICTNESS = ("any", "reputable")


def _approve_verify_scope(path: Path, found: Dict[str, Any], body: Dict[str, Any]) -> Dict[str, Any]:
    kinds = _source_kinds(body)
    strictness = body.get("strictness")
    if strictness not in STRICTNESS:
        raise ResearchError(f"strictness must be one of: {', '.join(STRICTNESS)}.")
    mission_id = found["id"]
    _clear(path, mission_id)
    _update(
        path, mission_id, source_kinds=kinds, strictness=strictness, stage="reading",
        busy=None, error=None,
    )
    return mission(path, mission_id)  # type: ignore[return-value]


RESEARCH_TABLES = (
    "research_sources", "research_claims", "research_outputs", "research_revisions", "research_runs",
    "research_searches",
)


def _clear(path: Path, mission_id: str) -> None:
    conn = _open(path)
    try:
        for table in RESEARCH_TABLES:
            conn.execute(f"DELETE FROM {table} WHERE mission_id = ?", (mission_id,))
    finally:
        conn.close()
    _update(
        path, mission_id, formats=[], making=None, written=0, pending=None, funnel=None,
        **dict.fromkeys(READING_COUNTS, 0),
    )


def make_format(path: Path, mission_id: str, fmt: Any) -> Dict[str, Any]:
    """Another format from the same ledger: no new reading, only writing."""
    found = _need(path, mission_id, ("delivered",))
    _refuse(type_of(found).formats_refused)
    if fmt not in FORMATS:
        raise ResearchError("Pick a format.")
    if fmt in found["formats"] or found["making"]:
        raise ResearchError("That format is already made or on its way.", 409)
    _update(path, mission_id, making=fmt, error=None)
    return mission(path, mission_id)  # type: ignore[return-value]


def followup(path: Path, mission_id: str, body: Dict[str, Any]) -> Dict[str, Any]:
    """Questions the delivered mission missed: the researcher reads for them in the same session and
    ledger, then the outline is planned again around them and everything made is written again."""
    found = _need(path, mission_id, ("delivered",))
    _refuse(type_of(found).followup_refused)
    if found["making"]:
        raise ResearchError("Wait for the format being made.", 409)
    raw = body.get("questions")
    if not isinstance(raw, list):
        raise ResearchError("Ask at least one question.")
    seen = {point.casefold() for point in found["outline"]}
    questions: List[str] = []
    for item in raw:
        if not isinstance(item, str) or not item.strip():
            continue
        question = _text(item, MAX_POINT, "A question")
        if question.casefold() not in seen:
            seen.add(question.casefold())
            questions.append(question)
    if not questions:
        raise ResearchError("Ask at least one question it hasn't covered.")
    if len(questions) > MAX_FOLLOWUPS:
        raise ResearchError(f"Ask {MAX_FOLLOWUPS} questions at most at a time.")
    if len(found["outline"]) + len(questions) > MAX_OUTLINE:
        raise ResearchError("This mission can't take more questions. Start a new one.")
    _first_revision(path, found)
    rounds = [
        *found["followups"],
        {"questions": questions, "from": len(found["outline"]), "claims": found["claims"], "at": _now()},
    ]
    _update(
        path,
        mission_id,
        followups=rounds,
        suggestions=[],
        pending={"reason": "followup", "questions": questions},
        stage="reading",
        busy=None,
        error=None,
    )
    _clear_runs(path, mission_id)
    return mission(path, mission_id)  # type: ignore[return-value]


def rewrite(path: Path, mission_id: str, body: Dict[str, Any]) -> Dict[str, Any]:
    """Writes a delivered Learn & understand mission again, whole, from the same ledger with another
    model (``{ provider, model }``; none is the profile's own). Also takes over a rewrite that failed."""
    found = mission(path, mission_id)
    if found is None:
        raise ResearchError("No such mission.", 404)
    _refuse(type_of(found).rewrite_refused)
    failed = found["error"] and (found["pending"] or {}).get("reason") == "rewrite"
    if found["stage"] != "delivered" and not failed:
        raise ResearchError("The mission isn't delivered yet.", 409)
    if found["making"]:
        raise ResearchError("Wait for the format being made.", 409)
    writer = pick_model(body)
    _first_revision(path, found)
    _update(
        path,
        mission_id,
        writer=writer,
        pending={"reason": "rewrite", "model": writer},
        suggestions=[],
        stage="drafting",
        busy=None,
        error=None,
    )
    return mission(path, mission_id)  # type: ignore[return-value]


def _revision(path: Path, found: Dict[str, Any], reason: str, detail: Optional[Dict[str, Any]] = None) -> None:
    """Keeps what the mission delivered as its next revision, with why it was written."""
    conn = _open(path)
    try:
        number = conn.execute(
            "SELECT COALESCE(MAX(number), 0) + 1 FROM research_revisions WHERE mission_id = ?",
            (found["id"],),
        ).fetchone()[0]
        conn.execute(
            """INSERT INTO research_revisions (mission_id, number, reason, detail, outline, outputs,
                   claims, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
            (
                found["id"], number, reason, json.dumps(detail or {}), json.dumps(found["outline"]),
                json.dumps(found["outputs"]), found["claims"], _now(),
            ),
        )
    finally:
        conn.close()


def _first_revision(path: Path, found: Dict[str, Any]) -> None:
    """A mission delivered before revisions were kept gets its first one before it's written again."""
    if not found.get("revisions"):
        _revision(path, found, "first")


def remove(path: Path, mission_id: str) -> Optional[Dict[str, Any]]:
    """Deletes the mission and its ledger, and answers with what it was (for its run)."""
    found = mission(path, mission_id)
    if found is None:
        return None
    runs = runs_of(path, mission_id)
    conn = _open(path)
    try:
        row = _row(conn, mission_id)
        for table in RESEARCH_TABLES:
            conn.execute(f"DELETE FROM {table} WHERE mission_id = ?", (mission_id,))
        conn.execute("DELETE FROM research_missions WHERE id = ?", (mission_id,))
    finally:
        conn.close()
    _forget(path, mission_id)
    events.note("research", mission_id, path, True)
    found["runs"] = runs
    found["profile"] = row["profile"] if row is not None else None
    return found


def set_run(
    path: Path, mission_id: str, run_id: Optional[str], error: Optional[str] = None, lane: str = ONE_LANE
) -> None:
    """Keeps the run a lane was started on, or forgets it (None), with the mission's error."""
    conn = _open(path)
    try:
        if run_id is None:
            conn.execute("DELETE FROM research_runs WHERE mission_id = ? AND lane = ?", (mission_id, lane))
        else:
            conn.execute(
                "INSERT OR REPLACE INTO research_runs (mission_id, lane, run_id, ended) VALUES (?, ?, ?, NULL)",
                (mission_id, lane, run_id),
            )
    finally:
        conn.close()
    _update(path, mission_id, error=error)


def _clear_runs(path: Path, mission_id: str) -> None:
    conn = _open(path)
    try:
        conn.execute("DELETE FROM research_runs WHERE mission_id = ?", (mission_id,))
    finally:
        conn.close()


def retry(path: Path, mission_id: str) -> Dict[str, Any]:
    """Clears a mission's error, so its step runs again. A failed reading restarts the lanes whose
    run didn't complete and isn't still going, or every lane where each completed, keeping what
    they recorded."""
    found = mission(path, mission_id)
    if found is None:
        raise ResearchError("No such mission.", 404)
    if not found["error"]:
        raise ResearchError("Nothing failed.", 409)
    if found["stage"] == "reading":
        # The runs being restarted are let go of before the error is, so the watcher never reads
        # an old run's end as the new reading's.
        # A lane whose run is still going keeps it (one that failed to start beside it left it
        # running), so no lane is ever posted twice and Delete still stops every run.
        ends = ends_of(path, mission_id)
        going = {lane for lane, run_id in runs_of(path, mission_id).items() if _run_status(run_id) in ACTIVE}
        names = [lane.name for lane in lanes(found)]
        again = [name for name in names if ends.get(name) != "completed" and name not in going]
        conn = _open(path)
        try:
            for lane in again or ([] if going else names):
                conn.execute("DELETE FROM research_runs WHERE mission_id = ? AND lane = ?", (mission_id, lane))
        finally:
            conn.close()
    if found["stage"] == "brief":
        _update(path, mission_id, busy="brief", error=None)
    elif found["stage"] == "scope" and type_of(found).outline_call:
        _update(path, mission_id, busy="outline", error=None)
    else:
        _update(path, mission_id, error=None)
    return mission(path, mission_id)  # type: ignore[return-value]


def profile_of(path: Path, mission_id: str) -> Optional[str]:
    conn = _open(path)
    try:
        row = _row(conn, mission_id)
        return row["profile"] if row is not None else None
    finally:
        conn.close()


def runs_of(path: Path, mission_id: str) -> Dict[str, str]:
    """The run each of the mission's lanes was started on, by lane; a lane still being started
    has none."""
    conn = _open(path)
    try:
        return {
            row["lane"]: row["run_id"]
            for row in conn.execute("SELECT lane, run_id FROM research_runs WHERE mission_id = ?", (mission_id,))
        }
    finally:
        conn.close()


def ends_of(path: Path, mission_id: str) -> Dict[str, Optional[str]]:
    """How each started lane's run ended, by lane: None while it hasn't, or where the watcher never
    saw its end."""
    conn = _open(path)
    try:
        return {
            row["lane"]: row["ended"]
            for row in conn.execute("SELECT lane, ended FROM research_runs WHERE mission_id = ?", (mission_id,))
        }
    finally:
        conn.close()


def _note_ends(path: Path, mission_id: str, ends: Dict[str, str]) -> None:
    if not ends:
        return
    conn = _open(path)
    try:
        for lane, ended in ends.items():
            conn.execute(
                "UPDATE research_runs SET ended = ? WHERE mission_id = ? AND lane = ? AND ended IS NULL",
                (ended, mission_id, lane),
            )
    finally:
        conn.close()


def unstarted_lanes(path: Path, found: Dict[str, Any]) -> List["Lane"]:
    """The mission's lanes that have no run: all of them at the start of a reading, and the ones a
    retry let go of."""
    runs = runs_of(path, found["id"])
    return [lane for lane in lanes(found) if lane.name not in runs]


# --- model calls --------------------------------------------------------------------------------


def _llm():
    llm = getattr(ctx, "llm", None)
    if llm is None:
        raise ResearchError(available() or "No model.", 501)
    return llm


def _structured(purpose: str, system: str, instructions: str, text: str, schema: Dict[str, Any],
                max_tokens: int = 4000, model: Optional[Dict[str, str]] = None) -> Dict[str, Any]:
    """One JSON reply, tried twice: a reply that isn't the shape asked for is asked again. ``model``
    picks another provider and model than the profile's (the mission's writer)."""
    llm = _llm()
    options = {key: value for key, value in (model or {}).items() if key in ("provider", "model") and value}
    problem = ""
    for _attempt in range(2):
        started = time.monotonic()
        try:
            result = llm.complete_structured(
                instructions=instructions,
                input=[{"type": "text", "text": text}],
                json_schema=schema,
                system_prompt=system,
                max_tokens=max_tokens,
                temperature=0.3,
                purpose=f"gots.research.{purpose}",
                timeout=model_timeout.seconds(),
                **options,
            )
        except ValueError as error:
            # Hermes validates the reply against the schema when it can.
            logger.warning("gots.research.%s failed after %.1f s: %s", purpose, time.monotonic() - started, error)
            problem = str(error)
            continue
        except Exception as error:
            logger.warning("gots.research.%s failed after %.1f s: %s", purpose, time.monotonic() - started, error)
            name = type(error).__name__
            if options and ("Trust" in name or "Override" in name or "Denied" in name):
                raise ResearchError(
                    f"{error} Allow it with `hermes plugins enable gots`, or pick Default.", 403
                ) from None
            raise ResearchError(f"The model call failed: {error}", 502) from None
        logger.info("gots.research.%s answered in %.1f s", purpose, time.monotonic() - started)
        parsed = getattr(result, "parsed", None)
        if isinstance(parsed, dict):
            return parsed
        problem = "The model didn't answer in the shape asked for."
    raise ResearchError(problem or "The model didn't answer in the shape asked for.", 502)


BRIEF_SYSTEM = (
    "You read back what someone wants to learn, so they can correct it before any research "
    "starts. Stay close to what they asked; never widen the topic."
)
BRIEF_INSTRUCTIONS = (
    "Read the request below and fill in the brief. title: what it's about in at most six words, "
    "no trailing punctuation. goal: one sentence starting with a verb such as Understand or "
    "Learn, saying what they will be able to understand or explain. format: guide, unless they "
    "ask for a quiz or a glossary. audience: who it is for, as a short phrase starting with a "
    "capital letter (A curious beginner, unless the request says otherwise). depth: overview, "
    "unless they ask for depth or detail."
)
BRIEF_SCHEMA = {
    "type": "object",
    "properties": {
        "title": {"type": "string"},
        "goal": {"type": "string"},
        "format": {"type": "string", "enum": list(FORMATS)},
        "audience": {"type": "string"},
        "depth": {"type": "string", "enum": list(DEPTHS)},
    },
    "required": ["title", "goal", "format", "audience", "depth"],
}

OUTLINE_SYSTEM = (
    "You plan the outline of a piece of writing that teaches one topic. Each point becomes one "
    "section, in the order a learner should meet them."
)
OUTLINE_SCHEMA = {
    "type": "object",
    "properties": {"outline": {"type": "array", "items": {"type": "string"}, "minItems": 3, "maxItems": MAX_POINTS}},
    "required": ["outline"],
}


COMPARE_BRIEF_SYSTEM = (
    "You read back a decision someone is weighing, so they can correct it before any research "
    "starts. Stay close to what they asked; never widen it and never pick a winner."
)
COMPARE_BRIEF_INSTRUCTIONS = (
    f"Read the request below and fill in the brief. title: what is being decided in at most six "
    f"words, no trailing punctuation. goal: one sentence starting with Decide, saying what is chosen "
    f"and for what. audience: who decides, as a short phrase starting with a capital letter. depth: "
    f"overview, unless they ask for depth or detail. options: the {MIN_OPTIONS} to {MAX_OPTIONS} "
    f"things being compared, named as the request names them; if it names none, the "
    f"{MIN_OPTIONS} or 3 most common real contenders. criteria: {MIN_CRITERIA + 1} to "
    f"{MAX_CRITERIA - 1} things the decision turns on, each a short phrase with a weight from 1 "
    f"(nice to have) to {MAX_WEIGHT} (decisive), the ones the request stresses weighted highest."
)
COMPARE_BRIEF_SCHEMA = {
    "type": "object",
    "properties": {
        "title": {"type": "string"},
        "goal": {"type": "string"},
        "audience": {"type": "string"},
        "depth": {"type": "string", "enum": list(DEPTHS)},
        "options": {"type": "array", "items": {"type": "string"}, "minItems": MIN_OPTIONS, "maxItems": MAX_OPTIONS},
        "criteria": {
            "type": "array",
            "minItems": MIN_CRITERIA,
            "maxItems": MAX_CRITERIA,
            "items": {
                "type": "object",
                "properties": {"name": {"type": "string"}, "weight": {"type": "integer"}},
                "required": ["name", "weight"],
            },
        },
    },
    "required": ["title", "goal", "audience", "depth", "options", "criteria"],
}


def _compare_brief(path: Path, row: Dict[str, Any]) -> None:
    answer = _structured(
        "brief", COMPARE_BRIEF_SYSTEM, COMPARE_BRIEF_INSTRUCTIONS, row["input"], COMPARE_BRIEF_SCHEMA, 1500
    )
    names = [name for name in (_clip(o, MAX_NAME) for o in answer.get("options") or [] if isinstance(o, str)) if name]
    names = list(dict.fromkeys(names))[:MAX_OPTIONS]
    criteria = []
    for item in answer.get("criteria") or []:
        name = _clip(item.get("name"), MAX_NAME) if isinstance(item, dict) else ""
        weight = item.get("weight") if isinstance(item, dict) else None
        if name and name.casefold() not in {c["name"].casefold() for c in criteria}:
            weight = weight if isinstance(weight, int) and 1 <= weight <= MAX_WEIGHT else 3
            criteria.append({"name": name, "weight": weight})
    criteria = criteria[:MAX_CRITERIA]
    if len(names) < MIN_OPTIONS or len(criteria) < MIN_CRITERIA:
        raise ResearchError("The model couldn't find the options and criteria in that. Try again.", 502)
    fields = {
        "title": _clip(answer.get("title"), MAX_TITLE) or row["title"],
        "goal": _clip(answer.get("goal"), MAX_GOAL),
        "audience": _clip(answer.get("audience"), MAX_AUDIENCE) or "Someone deciding",
        "depth": answer.get("depth") if answer.get("depth") in DEPTHS else "overview",
        "options": [{"id": f"o{i + 1}", "name": name} for i, name in enumerate(names)],
        "criteria": [{"id": f"k{i + 1}", **criterion} for i, criterion in enumerate(criteria)],
    }
    _update(path, row["id"], **fields, busy=None)
    _tell(path, "research_brief", row["id"], fields["title"])


VERIFY_BRIEF_SYSTEM = (
    "You read back a claim someone wants checked, so they can correct it before any research "
    "starts. Never judge whether it is true, and never carry over its tone: loaded words, "
    "exaggeration and emphasis are dropped, not repeated."
)
VERIFY_BRIEF_INSTRUCTIONS = (
    f"Read the claim below and fill in the brief. title: what the claim is about in at most six "
    f"words, neutral, no trailing punctuation. restatement: the claim in one plain, neutral "
    f"sentence that says what it asserts and no more or less, leaning neither way. parts: 1 to "
    f"{MAX_PARTS} separate assertions the claim makes, each a short statement that can be found "
    f"true or false on its own. terms: the words in it that are taken literally, as the claim uses "
    f"them (a number, a name, a word like always or every). checkable: false when the claim is an "
    f"opinion, a matter of taste, a prediction or otherwise can't be settled by evidence, with "
    f"reason saying why in one short sentence; otherwise true and reason empty."
)
VERIFY_BRIEF_SCHEMA = {
    "type": "object",
    "properties": {
        "title": {"type": "string"},
        "restatement": {"type": "string"},
        "parts": {"type": "array", "items": {"type": "string"}, "minItems": 1, "maxItems": MAX_PARTS},
        "terms": {"type": "array", "items": {"type": "string"}},
        "checkable": {"type": "boolean"},
        "reason": {"type": "string"},
    },
    "required": ["title", "restatement", "parts", "terms", "checkable", "reason"],
}
UNCHECKABLE = "It can't be settled by evidence."


def _verify_brief(path: Path, row: Dict[str, Any]) -> None:
    answer = _structured(
        "brief", VERIFY_BRIEF_SYSTEM, VERIFY_BRIEF_INSTRUCTIONS, row["input"], VERIFY_BRIEF_SCHEMA, 1500
    )
    texts = [_clip(p, MAX_POINT) for p in answer.get("parts") or [] if isinstance(p, str)]
    texts = list(dict.fromkeys(t for t in texts if t))[:MAX_PARTS]
    restatement = _clip(answer.get("restatement"), MAX_GOAL)
    checkable = answer.get("checkable") is not False
    if checkable and (not restatement or not texts):
        raise ResearchError("The model couldn't read a claim in that. Try again.", 502)
    terms = [_clip(t, MAX_NAME) for t in answer.get("terms") or [] if isinstance(t, str)]
    fields = {
        "title": _clip(answer.get("title"), MAX_TITLE) or row["title"],
        "restatement": restatement or _clip(row["input"], MAX_GOAL),
        "parts": [{"id": f"p{i + 1}", "text": text} for i, text in enumerate(texts)],
        "terms": list(dict.fromkeys(t for t in terms if t))[:MAX_TERMS],
        "uncheckable": None if checkable else (_clip(answer.get("reason"), MAX_GOAL) or UNCHECKABLE),
    }
    _update(path, row["id"], **fields, busy=None)
    _tell(path, "research_brief", row["id"], fields["title"])


def _brief(path: Path, row: Dict[str, Any]) -> None:
    type_of(row).read_brief(path, row)


def _learn_brief(path: Path, row: Dict[str, Any]) -> None:
    answer = _structured("brief", BRIEF_SYSTEM, BRIEF_INSTRUCTIONS, row["input"], BRIEF_SCHEMA, 1500)
    fields = {
        "title": _clip(answer.get("title"), MAX_TITLE) or row["title"],
        "goal": _clip(answer.get("goal"), MAX_GOAL),
        "audience": _clip(answer.get("audience"), MAX_AUDIENCE) or "A curious beginner",
        "format": answer.get("format") if answer.get("format") in FORMATS else "guide",
        "depth": answer.get("depth") if answer.get("depth") in DEPTHS else "overview",
    }
    _update(path, row["id"], **fields, busy=None)
    _tell(path, "research_brief", row["id"], fields["title"])


def _outline(path: Path, row: Dict[str, Any]) -> None:
    plan = type_of(row).plan
    if plan is not None:
        plan(path, row)
        return
    instructions = (
        f"Propose {'4 to 6' if row['depth'] == 'deep' else '3 to 5'} outline points for the brief "
        f"below. Each point is a short heading-like phrase (under 80 characters), in plain words "
        f"for the audience. No numbering."
    )
    answer = _structured("outline", OUTLINE_SYSTEM, instructions, _brief_text(row), OUTLINE_SCHEMA, 1500)
    points = [_clip(point, MAX_POINT) for point in answer.get("outline") or [] if isinstance(point, str)]
    points = [point for point in points if point][:MAX_POINTS]
    if not points:
        raise ResearchError("The model proposed no outline.", 502)
    _update(path, row["id"], outline=points, busy=None)
    _tell(path, "research_scope", row["id"], row["title"])


def _clip(value: Any, limit: int) -> str:
    return value.strip()[:limit] if isinstance(value, str) else ""


def _brief_text(row: Dict[str, Any]) -> str:
    return type_of(row).brief_text(row)


def _compare_brief_text(row: Dict[str, Any]) -> str:
    return (
        f"Request: {row['input']}\nTitle: {row['title']}\nDecision: {row['goal']}\n"
        f"Audience: {row['audience']}\n"
        + "".join(f"Option {o['id']}: {o['name']}\n" for o in row["options"])
        + "".join(f"Criterion {k['id']} (weight {k['weight']}): {k['name']}\n" for k in row["criteria"])
    )


def _learn_brief_text(row: Dict[str, Any]) -> str:
    return (
        f"Request: {row['input']}\nTitle: {row['title']}\nGoal: {row['goal']}\n"
        f"Audience: {row['audience']}\nDepth: {'in depth' if row['depth'] == 'deep' else 'overview'}"
    )


# --- the researcher ------------------------------------------------------------------------------

RESEARCHER_INSTRUCTIONS = """You are the researcher of a Gots research mission. Your output is the evidence ledger, not the write-up: someone else writes from the claims you record, and from nothing else.
- For each outline point, find sources with web_search and read the best ones in full with web_extract.
- Call claim_add once for every fact a writer would need: the claim in your own plain words, the page's URL and title, the kind of source, and the passage that says so copied word for word from the page (one to three whole sentences, no ellipses, no paraphrase). The tool fetches the page and refuses a passage it can't find there; copy it again exactly, or pick another passage.
- Cover every point, from at least two different sources where you can, preferring the kinds of source the mission names. Mark a claim uncertain when sources disagree or the source is weak.
- Never use the terminal, write files or ask the user anything. When the outline is covered, reply with one line saying how many claims you recorded."""


COMPARE_RESEARCHER_INSTRUCTIONS = """You are the researcher of a Gots comparison. Your output is the evidence ledger, not a verdict: advocates and a judge work from the claims you record, and from nothing else.
- For every option on every criterion, find sources with web_search and read the best ones in full with web_extract. Look for evidence against each option as hard as for it.
- Call claim_add once for every fact a judge would need: the claim in your own plain words, the page's URL and title, the kind of source, the option's id and the criterion's id it bears on, and the passage that says so copied word for word from the page (one to three whole sentences, no ellipses, no paraphrase). The tool fetches the page and refuses a passage it can't find there; copy it again exactly, or pick another passage.
- Prefer primary sources (the option's own documentation, benchmarks with their method, source code) over opinion. Mark a claim uncertain when sources disagree or the source is weak. If you find no evidence for an option on a criterion, record nothing for it: the judge must see the gap.
- Never use the terminal, write files or ask the user anything. When every option and criterion is covered, reply with one line saying how many claims you recorded."""


def _compare_prompt(found: Dict[str, Any]) -> str:
    per_cell = "2 to 3" if found["depth"] == "deep" else "1 to 2"
    options = "\n".join(f"- {o['id']}: {o['name']}" for o in found["options"])
    criteria = "\n".join(f"- {k['id']}: {k['name']} (weight {k['weight']} of {MAX_WEIGHT})" for k in found["criteria"])
    kinds = ", ".join(SOURCE_NAMES[kind] for kind in found["source_kinds"] if kind in SOURCE_NAMES)
    return (
        f"Comparison: {found['title']}\nDecision: {found['goal']}\nFor: {found['audience']}\n"
        f"Options:\n{options}\nCriteria:\n{criteria}\nPrefer: {kinds}\n\n"
        f"Record {per_cell} claims for each option on each criterion."
    )


_VERIFY_RULES = """
- Call claim_add once for every fact that bears on the claim: the fact in your own plain words, the page's URL and title, the kind of source, the id of the part it bears on, its stance on that part (supports, refutes or context), and the passage that says so copied word for word from the page (one to three whole sentences, no ellipses, no paraphrase). The tool fetches the page and refuses a passage it can't find there; copy it again exactly, or pick another passage.
- Record what you find whichever way it points: a source that cuts the other way is recorded with that stance, and background that settles neither way is context. Take the terms the claim names literally. Mark a claim uncertain when the source is weak or hedges.
- Never use the terminal, write files or ask the user anything. When every part is covered, reply with one line saying how many claims you recorded."""


def _lane_instructions(side: str) -> str:
    """A lane's instructions, which differ only in the side it looks for."""
    return (
        "You are the researcher of a Gots claim check. Your output is the evidence ledger, not a verdict: a judge "
        "works from the claims you record, and from nothing else.\n"
        f"- Find the strongest evidence that the claim is {side}, part by part: search with web_search for the "
        "sources that would show it, and read the best ones in full with web_extract."
        + _VERIFY_RULES
    )


VERIFY_FOR_INSTRUCTIONS = _lane_instructions("true")
VERIFY_AGAINST_INSTRUCTIONS = _lane_instructions("false")

STRICTNESS_WORDS = {
    "any": "Any source will do, but prefer the primary one where you can find it.",
    "reputable": "Use only primary and reputable sources: the study, dataset, record or statement itself, "
    "or an outlet known for checking its facts. Skip the rest.",
}


def _claim_text(found: Dict[str, Any]) -> str:
    """The claim as the user confirmed it: restated, its parts, and the terms it takes literally."""
    parts = "\n".join(f"- {p['id']}: {p['text']}" for p in found["parts"])
    terms = ", ".join(found["terms"])
    return f"Claim: {found['restatement']}\nParts:\n{parts}\n" + (f"Take literally: {terms}\n" if terms else "")


def _verify_prompt(found: Dict[str, Any]) -> str:
    # Only what the user confirmed: their own wording can steer a search as surely as a judge.
    kinds = ", ".join(SOURCE_NAMES[kind] for kind in found["source_kinds"] if kind in SOURCE_NAMES)
    return (
        _claim_text(found)
        + f"Prefer: {kinds}\n{STRICTNESS_WORDS[found['strictness'] or 'any']}\n\n"
        "Record 2 to 4 claims for each part."
    )


def researcher_prompt(found: Dict[str, Any], lane: Optional["Lane"] = None) -> str:
    """What a lane's researcher is asked; with no lane named, the type's first."""
    return (lane or lanes(found)[0]).prompt(found)


def _learn_prompt(found: Dict[str, Any]) -> str:
    per_point = "6 to 10" if found["depth"] == "deep" else "3 to 6"
    if found["followups"]:
        latest = found["followups"][-1]
        covered = "\n".join(f"- {point}" for point in found["outline"])
        asked = "\n".join(f"- {question}" for question in latest["questions"])
        return (
            f"Mission: {found['title']}\nGoal: {found['goal']}\nAudience: {found['audience']}\n"
            f"The write-up already covers:\n{covered}\n\nThe reader says it missed these "
            f"questions:\n{asked}\n\nFind sources that answer them and record {per_point} claims "
            f"per question. The ledger already holds {found['claims']} claims, so record only "
            f"facts it doesn't have yet."
        )
    points = "\n".join(f"{index + 1}. {point}" for index, point in enumerate(found["outline"]))
    kinds = ", ".join(SOURCE_NAMES[kind] for kind in found["source_kinds"] if kind in SOURCE_NAMES)
    return (
        f"Mission: {found['title']}\nGoal: {found['goal']}\nAudience: {found['audience']}\n"
        f"Outline:\n{points}\nPrefer: {kinds}\n\nRecord {per_point} claims per outline point."
    )


def run_body(found: Dict[str, Any], lane: Optional["Lane"] = None) -> Dict[str, Any]:
    """The run a lane's researcher is started with; with no lane named, the type's first."""
    lane = lane or lanes(found)[0]
    return {
        "session_id": session_of(found["id"], lane.name),
        "instructions": lane.instructions,
        "input": [{"role": "user", "content": researcher_prompt(found, lane)}],
    }


def session_of(mission_id: str, lane: str) -> str:
    """A lane's Hermes session: ``research-<mission>``, and ``-<lane>`` after it for a named lane."""
    return f"{SESSION_PREFIX}{mission_id}-{lane}" if lane else f"{SESSION_PREFIX}{mission_id}"


def lane_of_session(session_id: Optional[str]) -> Optional[Tuple[str, str]]:
    """The mission and the lane a researcher's session belongs to, or None for any other session.
    A mission's id has no hyphen, so the first one after it starts the lane's name."""
    if isinstance(session_id, str) and session_id.startswith(SESSION_PREFIX):
        mission_id, _, lane = session_id[len(SESSION_PREFIX) :].partition("-")
        if mission_id:
            return mission_id, lane
    return None


def mission_of_session(session_id: Optional[str]) -> Optional[str]:
    found = lane_of_session(session_id)
    return found[0] if found else None


_page_lock = threading.Lock()
_pages: "OrderedDict[str, Optional[str]]" = OrderedDict()


def _words(text: str) -> str:
    # Case, punctuation, quotes and spacing differ between a page and a copied passage.
    return " ".join(re.findall(r"\w+", html.unescape(text).casefold()))


def _page_text(raw: bytes, content_type: str) -> Optional[str]:
    """A page's text with its markup taken out, or None for a PDF, which nothing here reads."""
    if "pdf" in content_type or raw[:5] == b"%PDF-":
        return None
    charset = re.search(r"charset=([\w-]+)", content_type)
    try:
        text = raw.decode(charset.group(1) if charset else "utf-8", errors="replace")
    except LookupError:
        text = raw.decode("utf-8", errors="replace")
    if "html" in content_type or "<html" in text[:2000].lower():
        text = re.sub(r"(?is)<(script|style|noscript|svg)\b.*?</\1>", " ", text)
        text = re.sub(r"(?s)<!--.*?-->", " ", text)
        text = re.sub(r"<[^>]+>", " ", text)
    return text


def _page_words(raw: bytes, content_type: str) -> Optional[str]:
    text = _page_text(raw, content_type)
    return None if text is None else _words(text)


def _fetch_text(url: str) -> Optional[str]:
    """A page's text as a reader would read it, or None when it can't be read here."""
    got = _download(url)
    text = _page_text(*got) if got else None
    return None if text is None else html.unescape(" ".join(text.split()))


def _fetch_words(url: str) -> Optional[str]:
    """The page's text as words, or None when it can't be read here (unreachable, a PDF, ...)."""
    with _page_lock:
        if url in _pages:
            _pages.move_to_end(url)
            return _pages[url]
    got = _download(url)
    words = _page_words(*got) if got else None
    with _page_lock:
        _pages[url] = words
        while len(_pages) > PAGE_CACHE:
            _pages.popitem(last=False)
    return words


def _download(url: str, accept: str = "text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5",
              timeout: float = FETCH_TIMEOUT_S) -> Optional[Tuple[bytes, str]]:
    """A page's bytes and content type, or None when it can't be reached."""
    request = urllib.request.Request(
        url,
        headers={
            "User-Agent": "Mozilla/5.0 (compatible; Gots research; +https://github.com/thehaseebahmed/hermesgots)",
            "Accept": accept,
        },
    )
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            raw = response.read(FETCH_MAX_BYTES)
            return raw, (response.headers.get("Content-Type") or "").lower()
    except (urllib.error.URLError, OSError, ValueError):
        return None


def check_passage(page: Optional[str], snippet: str) -> Optional[bool]:
    """Whether the page holds the passage (True or False), or None when the page couldn't be read."""
    if page is None:
        return None
    parts = [_words(part) for part in re.split(r"\.\.\.|…", snippet)]
    parts = [part for part in parts if part]
    return bool(parts) and all(part in page for part in parts)


def _clean_url(value: Any) -> str:
    url = _text(value, 2000, "url")
    parsed = urllib.parse.urlparse(url)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        raise ResearchError("url must be the page's http(s) address.")
    return url


def _no_bearing(row: Any, args: Dict[str, Any]) -> Dict[str, Optional[str]]:
    return {}


def _compare_bearing(row: Any, args: Dict[str, Any]) -> Dict[str, Optional[str]]:
    # A claim says which option and criterion it bears on, so the advocates and the judge can
    # find it; an id the mission doesn't have is refused rather than guessed at.
    options = {o["id"] for o in _loads(row["options"], [])}
    criteria = {k["id"] for k in _loads(row["criteria"], [])}
    option_id = args.get("option") or None
    criterion_id = args.get("criterion") or None
    if option_id not in options and option_id is not None:
        raise ResearchError(f"option must be one of: {', '.join(sorted(options))}.")
    if criterion_id not in criteria and criterion_id is not None:
        raise ResearchError(f"criterion must be one of: {', '.join(sorted(criteria))}.")
    if option_id is None:
        raise ResearchError(f"Say which option the claim is about with option ({', '.join(sorted(options))}).")
    return {"option_id": option_id, "criterion_id": criterion_id}


def _verify_bearing(row: Any, args: Dict[str, Any]) -> Dict[str, Optional[str]]:
    # Either lane may record any stance: what a page says is not the lane's to choose.
    parts = [p["id"] for p in _loads(row["parts"], [])]
    stance = args.get("stance")
    part = args.get("part")
    if stance not in VERIFY_STANCES:
        raise ResearchError(f"stance must be one of: {', '.join(VERIFY_STANCES)}.")
    if part not in parts:
        raise ResearchError(f"part must be one of: {', '.join(parts)}.")
    return {"stance": stance, "part_id": part}


def record(path: Path, mission_id: str, args: Dict[str, Any],
           fetch: Optional[Callable[[str], Optional[str]]] = None, lane: str = ONE_LANE) -> Dict[str, Any]:
    """Adds a claim and its source to the ledger, once the page is seen to hold the passage, under the
    lane whose researcher recorded it."""
    conn = _open(path)
    try:
        row = _row(conn, mission_id)
        held_claims = conn.execute(
            "SELECT COUNT(*) FROM research_claims WHERE mission_id = ?", (mission_id,)
        ).fetchone()[0]
    finally:
        conn.close()
    if row is None or row["stage"] != "reading":
        raise ResearchError("This mission isn't reading sources now, so it takes no claims.")
    if lane not in {each.name for each in lanes(row)}:
        raise ResearchError("claim_add only works in this mission's researcher sessions.")
    text = _text(args.get("claim"), MAX_CLAIM, "claim")
    url = _clean_url(args.get("url"))
    snippet = _text(args.get("snippet"), MAX_SNIPPET, "snippet")
    if len(snippet) < MIN_SNIPPET:
        raise ResearchError("snippet must be the whole passage, a full sentence at least.")
    title = _clip(args.get("title"), 300) or urllib.parse.urlparse(url).netloc
    known_kinds = type_of(row).kinds
    kind = args.get("kind") or type_of(row).fallback_kind
    if kind not in known_kinds:
        # Filing it under another kind would change what it counts as: an official page read as a
        # guide loses the strongest diet level a visit has.
        raise ResearchError(f"kind must be one of: {', '.join(known_kinds)}.")
    bearing: Dict[str, Optional[str]] = {
        "option_id": None, "criterion_id": None, "stance": None, "part_id": None, "section": None,
        "place_kind": None, "place_name": None, "diets": None,
    }
    bearing.update(type_of(row).bearing(row, args))
    cap = type_of(row).max_claims
    if held_claims >= cap:
        # Before the page is fetched, so a full ledger costs no download.
        raise ResearchError(f"The ledger is full ({cap} claims). Finish with what you have.")
    held = check_passage((fetch or _fetch_words)(url), snippet)
    if held is False:
        conn = _open(path)
        try:
            _count(conn, mission_id, "refused")
        finally:
            conn.close()
        raise ResearchError(
            "That passage isn't on the page. Copy it word for word from the page, or pick another one."
        )
    # A page that couldn't be fetched again (a PDF, a blocked site) can't be checked.
    confidence = "uncertain" if held is None or args.get("confidence") == "uncertain" else "supported"
    now = _now()
    conn = _open(path)
    try:
        conn.execute("BEGIN IMMEDIATE")
        count = conn.execute(
            "SELECT COUNT(*) FROM research_claims WHERE mission_id = ?", (mission_id,)
        ).fetchone()[0]
        if count >= cap:
            conn.execute("COMMIT")
            raise ResearchError(f"The ledger is full ({cap} claims). Finish with what you have.")
        if held is None:
            _count(conn, mission_id, "unreadable")
        source = conn.execute(
            "SELECT id FROM research_sources WHERE mission_id = ? AND url = ?", (mission_id, url)
        ).fetchone()
        if source is None:
            sources = conn.execute(
                "SELECT COUNT(*) FROM research_sources WHERE mission_id = ?", (mission_id,)
            ).fetchone()[0]
            source_id = f"s{sources + 1}"
            conn.execute(
                """INSERT INTO research_sources (mission_id, id, url, title, kind, at)
                   VALUES (?, ?, ?, ?, ?, ?)""",
                (mission_id, source_id, url, title, kind, now),
            )
        else:
            source_id = source["id"]
        claim_id = f"c{count + 1}"
        place_id = _place_id(conn, mission_id, bearing["place_kind"], bearing["place_name"])
        conn.execute(
            """INSERT INTO research_claims (mission_id, id, source_id, text, snippet, confidence, at,
                   option_id, criterion_id, stance, part_id, lane, section, place_id, place_name, diets)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (
                mission_id, claim_id, source_id, text, snippet, confidence, now, bearing["option_id"],
                bearing["criterion_id"], bearing["stance"], bearing["part_id"], lane or None,
                bearing["section"], place_id, bearing["place_name"] if place_id else None,
                bearing["diets"],
            ),
        )
        conn.execute("COMMIT")
    finally:
        conn.close()
    events.note("research", mission_id, path, True)
    answer = {"id": claim_id, "source": source_id, "checked": held is True, "confidence": confidence}
    if place_id:
        answer["place"] = place_id
    if held is None and row["type"] == "visit":
        # The instructions say what an unchecked claim can't do; this is the moment it happens.
        answer["note"] = UNREADABLE_NOTE
    return answer


UNREADABLE_NOTE = (
    "That page couldn't be read again here (it blocks automated reads or needs JavaScript), so the "
    "claim is kept unchecked. An unchecked claim never confirms a venue's diet: for that, find the "
    "same fact on a page that loads without a login, such as the venue's own site or a certifier's list."
)


def _count(conn: Any, mission_id: str, column: str) -> None:
    """One more of what a mission's diagnostics count, on a connection the caller holds. It moves no
    change clock: a search or a refusal changes nothing the app draws until a claim lands, and that
    claim's own event carries the count with it."""
    if column not in READING_COUNTS:
        raise ValueError(column)
    conn.execute(f"UPDATE research_missions SET {column} = {column} + 1 WHERE id = ?", (mission_id,))


def _place_id(conn: Any, mission_id: str, kind: Optional[str], name: Optional[str]) -> Optional[str]:
    """The id a visit's named thing goes by: the one an earlier claim gave the same name of the same
    kind, else the next of that kind (v1 for a place, w1 for a venue...), so every claim about it is
    found together whatever the researcher called it after."""
    if not kind or not name:
        return None
    prefix = PLACE_KINDS[kind]
    rows = conn.execute(
        "SELECT DISTINCT place_id, place_name FROM research_claims WHERE mission_id = ? AND place_id LIKE ?",
        (mission_id, f"{prefix}%"),
    ).fetchall()
    key = _name_key(name)
    for row in rows:
        if _name_key(row["place_name"] or "") == key:
            return row["place_id"]
    return f"{prefix}{len({row['place_id'] for row in rows}) + 1}"


def _name_key(name: str) -> str:
    # "The Lighthouse" and "lighthouse," are one venue; an article or punctuation is no new place.
    words = re.findall(r"\w+", name.lower())
    return " ".join(word for word in words if word not in ("the", "a", "an")) or name.lower()


SCHEMA = {
    "name": TOOL,
    "description": (
        "Research missions only: records one claim in the mission's evidence ledger, with the "
        "passage that supports it. The tool fetches the page and refuses a passage the page "
        "doesn't hold, so copy it word for word."
    ),
    "parameters": {
        "type": "object",
        "properties": {
            "claim": {"type": "string", "description": "The fact, in your own plain words, one sentence."},
            "url": {"type": "string", "description": "The page the passage is on."},
            "title": {"type": "string", "description": "The page's title."},
            "kind": {
                "type": "string",
                "enum": list(dict.fromkeys((*SOURCE_KINDS, *VISIT_KINDS))),
                "description": (
                    "The kind of source. Visits: official, guides, reviews or forums. Every other "
                    "mission: papers, docs, articles, videos or forums."
                ),
            },
            "snippet": {
                "type": "string",
                "description": "The passage that supports the claim, copied word for word from the page: one to three whole sentences.",
            },
            "confidence": {"type": "string", "enum": ["supported", "uncertain"]},
            "option": {"type": "string", "description": "Comparisons only: the id of the option the claim is about (o1, o2, ...)."},
            "criterion": {"type": "string", "description": "Comparisons only: the id of the criterion it bears on (k1, k2, ...)."},
            "part": {"type": "string", "description": "Claim checks only: the id of the part of the claim it bears on (p1, p2, ...)."},
            "stance": {
                "type": "string",
                "enum": list(VERIFY_STANCES),
                "description": "Claim checks only: whether the passage supports or refutes that part, or is context that settles neither.",
            },
            "section": {
                "type": "string",
                "enum": list(VISIT_SECTIONS),
                "description": "Visits only: the section the claim was read for.",
            },
            "place_kind": {
                "type": "string",
                "enum": list(PLACE_KINDS),
                "description": "Visits only: what the claim is about, where it is about one named thing: a place to visit, a venue to eat at, a dish, an area to stay in or a hotel.",
            },
            "place": {"type": "string", "description": "Visits only: that thing's name, spelled the same way every time."},
            "diet": {
                "type": "array",
                "items": {"type": "string", "enum": list(DIETS)},
                "description": "Visits only, for a venue: the diets the passage says it meets, of those the visit asks for.",
            },
        },
        "required": ["claim", "url", "title", "snippet"],
    },
}


def handle(args: Any, task_id: Optional[str] = None, session_id: Optional[str] = None, **_: Any) -> str:
    """The tool: records a claim in the mission whose researcher session made the call."""
    from . import sessions

    args = args if isinstance(args, dict) else {}
    found = lane_of_session(task_id) or lane_of_session(session_id)
    if not found:
        return json.dumps({"error": "claim_add only works in a research mission."})
    mission_id, lane = found
    path, _home = sessions._paths()
    try:
        return json.dumps(record(path, mission_id, args, lane=lane))
    except ResearchError as error:
        return json.dumps({"error": str(error)})


# The researcher only reads: a command waiting on an approval, or a question for the user, would
# hold the mission until someone opened the app.
BLOCKED_TOOLS = {
    "terminal",
    "process_manage",
    "write_file",
    "patch",
    "execute_code",
    "delegate_task",
    "clarify",
    "pull_request",
    "library_add",
    "skill_manage",
    "cronjob_manage",
}


def before_tool(**kwargs: Any) -> Optional[Dict[str, str]]:
    """The ``pre_tool_call`` hook: keeps a researcher to reading and recording, and keeps what a
    lane searched where its type shows it."""
    session = kwargs.get("task_id") or kwargs.get("session_id")
    found = lane_of_session(session)
    if found and kwargs.get("tool_name") in BLOCKED_TOOLS:
        return {
            "action": "block",
            "message": "This is a research mission: search, read and record claims with claim_add only.",
        }
    if found and kwargs.get("tool_name") == "web_search":
        try:
            from . import sessions

            args = kwargs.get("args")
            note_search(sessions._paths()[0], *found, args.get("query") if isinstance(args, dict) else None)
        except Exception:
            # A trail that can't be kept must never cost the researcher its search.
            logger.debug("gots: couldn't keep a research search", exc_info=True)
    return None


def register(plugin_ctx: Any) -> bool:
    """Keeps the context for ctx.llm and registers the researcher's tool."""
    global ctx
    # The first profile's context serves every profile (process.Kept, ADR 0341).
    if _context.offer(plugin_ctx):
        ctx = plugin_ctx
    register_tool = getattr(plugin_ctx, "register_tool", None)
    if not callable(register_tool):
        return False
    try:
        return register_tool(name=TOOL, toolset="gots", schema=SCHEMA, handler=handle, emoji="📌") is not False
    except Exception:
        logger.warning("gots: couldn't register the claim_add tool", exc_info=True)
        return False


def wire(api_adapter: Any) -> bool:
    """Gives the researcher's agents the tool, and only them: every other session would carry a
    tool it can't use."""
    global adapter
    adapter = api_adapter
    return tools_common.wire_tool(
        api_adapter, TOOL, SCHEMA, "claim_add", when=lambda session: bool(mission_of_session(session))
    )


# --- writing -----------------------------------------------------------------------------------

_MARKER = re.compile(r"\s*\[\s*(c\d+(?:\s*,\s*c\d+)*)\s*\]")
_SENTENCE = re.compile(r"(?<=[.!?])\s+(?=[\"“'(A-Z0-9])")


def spans(paragraph: str, known: set) -> List[Dict[str, Any]]:
    """A paragraph as runs of text, each with the claims behind it, or flagged when no claim backs
    it: every sentence has to end with a marker naming a claim in the ledger."""
    out: List[Dict[str, Any]] = []

    def add(text: str, cites: List[str]) -> None:
        sentences = [part for part in _SENTENCE.split(text) if part.strip()]
        for index, sentence in enumerate(sentences):
            last = index == len(sentences) - 1
            prefix = " " if out else ""
            if last and cites:
                out.append({"text": prefix + sentence.strip(), "cites": cites})
            else:
                out.append({"text": prefix + sentence.strip(), "flagged": True})

    at = 0
    for match in _MARKER.finditer(paragraph):
        chunk = paragraph[at : match.start()]
        at = match.end()
        # Punctuation after a marker ("...attention [c1].") belongs to its sentence.
        trailing = re.match(r"[.!?,;:]+", paragraph[at:])
        if trailing:
            chunk += trailing.group(0)
            at += trailing.end()
        ids = [cid.strip() for cid in match.group(1).split(",")]
        cites = list(dict.fromkeys(cid for cid in ids if cid in known))
        if chunk.strip():
            add(chunk, cites)
        elif out and cites and not out[-1].get("flagged"):
            out[-1]["cites"] = list(dict.fromkeys(out[-1]["cites"] + cites))
    rest = paragraph[at:]
    if rest.strip():
        add(rest, [])
    return out


def _claim_line(claim: Dict[str, Any], source: Dict[str, Any], about: Optional[str] = None, url: bool = False) -> str:
    """One claim as a writer is told it: its id, whether it is uncertain, its words, its source and
    the passage that says so."""
    note = " (uncertain)" if claim["confidence"] == "uncertain" else ""
    where = f" ({source.get('url', '')})" if url else ""
    about = f"({about}) " if about is not None else ""
    return (
        f"[{claim['id']}]{note} {about}{claim['text']}\n    Source: {source.get('title', '')}{where}\n"
        f"    Passage: \"{claim['snippet']}\""
    )


def _ledger_text(ledger: Dict[str, List[Dict[str, Any]]]) -> str:
    sources = {source["id"]: source for source in ledger["sources"]}
    return "\n".join(_claim_line(claim, sources.get(claim["source"]) or {}) for claim in ledger["claims"])


def _writer_system(found: Dict[str, Any], what: str) -> str:
    return (
        f"You write {what} for {found['audience'].lower()}, from an evidence ledger and nothing "
        f"else. Use only facts the ledger's claims support; don't add any of your own. "
        f"Plain words, short sentences, no markdown."
    )


SECTION_SCHEMA = {
    "type": "object",
    "properties": {
        "title": {"type": "string"},
        "paragraphs": {"type": "array", "items": {"type": "string"}, "minItems": 1, "maxItems": 5},
    },
    "required": ["title", "paragraphs"],
}
QUIZ_SCHEMA = {
    "type": "object",
    "properties": {
        "questions": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "question": {"type": "string"},
                    "choices": {"type": "array", "items": {"type": "string"}, "minItems": 3, "maxItems": 5},
                    "answer": {"type": "integer"},
                    "cite": {"type": "string"},
                },
                "required": ["question", "choices", "answer", "cite"],
            },
        }
    },
    "required": ["questions"],
}
GLOSSARY_SCHEMA = {
    "type": "object",
    "properties": {
        "terms": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "term": {"type": "string"},
                    "definition": {"type": "string"},
                    "cite": {"type": "string"},
                },
                "required": ["term", "definition", "cite"],
            },
        }
    },
    "required": ["terms"],
}


def write_section(found: Dict[str, Any], index: int, done: List[str]) -> Dict[str, Any]:
    point = found["outline"][index]
    known = {claim["id"] for claim in found["ledger"]["claims"]}
    paragraphs = "2 to 4" if found["depth"] == "deep" else "1 to 3"
    instructions = (
        f"Write section {index + 1} of {len(found['outline'])} of a guide whose goal is: "
        f"{found['goal']}\nThis section covers: {point}\n"
        + (f"Sections already written: {'; '.join(done)}. Don't repeat them.\n" if done else "")
        + f"Write {paragraphs} paragraphs. End every sentence with the ids of the claims behind "
        f"it in square brackets, right after its full stop, like \"... the values. [c3]\" or "
        f"\"[c3, c7]\". Write no sentence the ledger doesn't support, and never make up an id. "
        f"title is the section's heading, in a few plain words."
    )
    answer = _structured(
        "section", _writer_system(found, "one section of a guide"), instructions,
        _ledger_text(found["ledger"]), SECTION_SCHEMA, 3000, found.get("writer"),
    )
    paragraphs_out = [
        spans(text, known) for text in answer.get("paragraphs") or [] if isinstance(text, str) and text.strip()
    ]
    paragraphs_out = [paragraph for paragraph in paragraphs_out if paragraph]
    if not paragraphs_out:
        raise ResearchError("The writer returned an empty section.", 502)
    return {"title": _clip(answer.get("title"), MAX_POINT) or point, "paragraphs": paragraphs_out}


def write_quiz(found: Dict[str, Any]) -> Dict[str, Any]:
    known = {claim["id"] for claim in found["ledger"]["claims"]}
    count = "8 to 12" if found["depth"] == "deep" else "5 to 8"
    instructions = (
        f"Write {count} multiple-choice questions that test the goal: {found['goal']}\n"
        f"Cover the outline in order: {'; '.join(found['outline'])}. Each question has 4 choices, "
        f"one right (answer is its index from 0), and cite is the id of the claim that settles it."
    )
    answer = _structured(
        "quiz", _writer_system(found, "a quiz"), instructions, _ledger_text(found["ledger"]), QUIZ_SCHEMA,
        4000, found.get("writer"),
    )
    questions = []
    for item in answer.get("questions") or []:
        choices = [c.strip() for c in item.get("choices") or [] if isinstance(c, str) and c.strip()]
        right = item.get("answer")
        if (
            isinstance(item.get("question"), str) and item["question"].strip()
            and 2 <= len(choices) <= 5 and isinstance(right, int) and 0 <= right < len(choices)
            and item.get("cite") in known
        ):
            questions.append({"question": item["question"].strip(), "choices": choices, "answer": right, "cite": item["cite"]})
    if not questions:
        raise ResearchError("The writer returned no usable questions.", 502)
    return {"questions": questions}


def write_glossary(found: Dict[str, Any]) -> Dict[str, Any]:
    known = {claim["id"] for claim in found["ledger"]["claims"]}
    instructions = (
        f"Write a glossary of the terms someone needs for: {found['goal']}\n"
        f"Each definition is one plain sentence, and cite is the id of the claim it rests on. "
        f"Leave out a term no claim supports."
    )
    answer = _structured(
        "glossary", _writer_system(found, "a glossary"), instructions,
        _ledger_text(found["ledger"]), GLOSSARY_SCHEMA, 4000, found.get("writer"),
    )
    terms = [
        {"term": item["term"].strip(), "definition": item["definition"].strip(), "cite": item["cite"]}
        for item in answer.get("terms") or []
        if isinstance(item.get("term"), str) and item["term"].strip()
        and isinstance(item.get("definition"), str) and item["definition"].strip()
        and item.get("cite") in known
    ]
    if not terms:
        raise ResearchError("The writer returned no usable terms.", 502)
    terms.sort(key=lambda term: term["term"].casefold())
    return {"terms": terms}


def _save_output(path: Path, mission_id: str, fmt: str, content: Dict[str, Any]) -> None:
    conn = _open(path)
    try:
        conn.execute(
            """INSERT INTO research_outputs (mission_id, format, content, updated_at) VALUES (?, ?, ?, ?)
               ON CONFLICT(mission_id, format) DO UPDATE SET content = excluded.content,
                   updated_at = excluded.updated_at""",
            (mission_id, fmt, json.dumps(content), _now()),
        )
    finally:
        conn.close()


def _write(path: Path, found: Dict[str, Any], fmt: str, first: bool, fresh: bool = False) -> None:
    """Writes one format; the first one moves the mission through drafting, a section at a time.
    A guide picks up after the sections already saved, unless it's ``fresh``."""
    mission_id = found["id"]
    if fmt == "guide":
        sections = [] if fresh else list((found["outputs"].get("guide") or {}).get("sections") or [])
        for index in range(len(sections), len(found["outline"])):
            sections.append(write_section(found, index, [section["title"] for section in sections]))
            _save_output(path, mission_id, "guide", {"sections": sections})
            if first:
                _update(path, mission_id, written=len(sections))
            else:
                events.note("research", mission_id, path, True)
    else:
        content = write_quiz(found) if fmt == "quiz" else write_glossary(found)
        _save_output(path, mission_id, fmt, content)
        if first:
            _update(path, mission_id, written=1)


REPLAN_SYSTEM = (
    "You revise the outline of a piece of writing that teaches one topic, so it answers questions "
    "its reader says it missed. Each point becomes one section, in the order a learner should meet them."
)
REPLAN_SCHEMA = {
    "type": "object",
    "properties": {"outline": {"type": "array", "items": {"type": "string"}, "minItems": 1, "maxItems": MAX_OUTLINE}},
    "required": ["outline"],
}


def _replan(found: Dict[str, Any], questions: List[str]) -> List[str]:
    """The outline with the reader's questions worked in where they belong, rather than tacked on at
    the end. Falls back to adding them as points of their own."""
    fallback = [*found["outline"], *questions][:MAX_OUTLINE]
    text = (
        f"{_brief_text(found)}\nOutline:\n"
        + "\n".join(f"- {point}" for point in found["outline"])
        + "\nQuestions it missed:\n"
        + "\n".join(f"- {question}" for question in questions)
    )
    instructions = (
        f"Revise the outline so the writing answers every question, each where it belongs in the "
        f"flow: fold a question into the point it fits, or add a point for it in the right place. "
        f"Keep the points that still fit. At most {MAX_OUTLINE} points, each a short heading-like "
        f"phrase under 80 characters, in plain words. No numbering."
    )
    try:
        answer = _structured("replan", REPLAN_SYSTEM, instructions, text, REPLAN_SCHEMA, 1500, found.get("writer"))
    except ResearchError:
        logger.debug("gots: couldn't plan %s again", found["id"], exc_info=True)
        return fallback
    points = [_clip(point, MAX_POINT) for point in answer.get("outline") or [] if isinstance(point, str)]
    points = list(dict.fromkeys(point for point in points if point))[:MAX_OUTLINE]
    return points or fallback


def _draft(path: Path, found: Dict[str, Any]) -> None:
    type_of(found).draft(path, found)


def _draft_learn(path: Path, found: Dict[str, Any]) -> None:
    mission_id = found["id"]
    pending = found["pending"]
    if found["stage"] == "drafting":
        if pending and not pending.get("planned"):
            # Written again from the top: a follow-up's outline is planned around its questions first.
            outline = found["outline"]
            if pending.get("reason") == "followup":
                outline = _replan(found, pending.get("questions") or [])
            conn = _open(path)
            try:
                conn.execute(
                    "DELETE FROM research_outputs WHERE mission_id = ? AND format = ?",
                    (mission_id, found["format"]),
                )
            finally:
                conn.close()
            _update(path, mission_id, outline=outline, written=0, pending={**pending, "planned": True})
            found = mission(path, mission_id) or found
        _write(path, found, found["format"], True)
        # Every span was checked against the ledger as it was written; the review is that check.
        _update(path, mission_id, stage="reviewing")
    formats = [found["format"], *(fmt for fmt in found["formats"] if fmt != found["format"])]
    if pending:
        # The other formats made before are written again too, from the same outline and ledger.
        found = mission(path, mission_id) or found
        for fmt in formats[1:]:
            _write(path, found, fmt, False, fresh=True)
    found = mission(path, mission_id) or found
    found["formats"] = formats
    if pending:
        detail = (
            {"questions": pending.get("questions") or []}
            if pending.get("reason") == "followup"
            else {"model": pending.get("model")}
        )
        _revision(path, found, pending.get("reason") or "rewrite", detail)
    elif not found["revisions"]:
        _revision(path, found, "first")
    _update(path, mission_id, stage="delivered", formats=formats, pending=None)
    _tell(path, "research_done", mission_id, found["title"])
    _suggest(path, mission_id)


SUGGEST_SYSTEM = (
    "You read what a piece of research covered and name the questions it leaves open for its "
    "reader. Stay within the topic and the goal; never widen it."
)
SUGGEST_SCHEMA = {
    "type": "object",
    "properties": {
        "questions": {"type": "array", "items": {"type": "string"}, "maxItems": MAX_SUGGESTIONS}
    },
    "required": ["questions"],
}


def _suggest(path: Path, mission_id: str) -> None:
    """Questions the delivered mission may have missed, for the user to pick as a follow-up.
    Best effort: none is shown when the call fails."""
    found = mission(path, mission_id)
    if found is None or len(found["outline"]) >= MAX_OUTLINE:
        return
    rounds = len(found["followups"])
    facts = "\n".join(f"- {claim['text']}" for claim in found["ledger"]["claims"])
    text = (
        f"{_brief_text(found)}\nOutline:\n"
        + "\n".join(f"- {point}" for point in found["outline"])
        + f"\nFacts it found:\n{facts}"
    )
    instructions = (
        f"Name up to {MAX_SUGGESTIONS} questions someone with this goal would still have after "
        f"reading it: ones the outline and facts leave unanswered, not ones they already cover. "
        f"Each a short plain question under 100 characters. Name none if nothing important is missing."
    )
    try:
        answer = _structured("suggest", SUGGEST_SYSTEM, instructions, text, SUGGEST_SCHEMA, 800)
    except ResearchError:
        logger.debug("gots: no follow-up suggestions for %s", mission_id, exc_info=True)
        return
    covered = {point.casefold() for point in found["outline"]}
    questions = [_clip(q, MAX_POINT) for q in answer.get("questions") or [] if isinstance(q, str)]
    questions = list(dict.fromkeys(q for q in questions if q and q.casefold() not in covered))
    latest = mission(path, mission_id)
    # A follow-up asked meanwhile makes these stale.
    if latest is None or latest["stage"] != "delivered" or len(latest["followups"]) != rounds:
        return
    _update(path, mission_id, suggestions=questions[:MAX_SUGGESTIONS])


# --- a comparison's memo ------------------------------------------------------------------------


def decide(options: List[Dict[str, Any]], criteria: List[Dict[str, Any]], memo: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    """The ranking, by code and never by a model: each score times its criterion's weight, as a
    share of the best possible total (0 to 100). An option the judge ruled out can't lead, and a
    cell with no claim behind it is thin."""
    memo = memo or {}
    scores = memo.get("scores") or {}
    ruled = {item.get("option") for item in memo.get("ruled_out") or []}
    weight = sum(criterion["weight"] for criterion in criteria) or 1
    rows = []
    for option in options:
        cells = scores.get(option["id"]) or {}
        got = 0.0
        thin = []
        for criterion in criteria:
            cell = cells.get(criterion["id"]) or {}
            score = cell.get("score")
            got += (score if isinstance(score, (int, float)) else 0) * criterion["weight"]
            if cell.get("flagged") or score is None:
                thin.append(criterion["id"])
        rows.append(
            {"option": option["id"], "total": round(got / (weight * MAX_SCORE) * 100), "ruled_out": option["id"] in ruled, "thin": thin}
        )
    ranking = sorted(rows, key=lambda row: (row["ruled_out"], -row["total"]))
    eligible = [row for row in ranking if not row["ruled_out"]]
    judged = bool(scores)
    margin = eligible[0]["total"] - eligible[1]["total"] if len(eligible) > 1 else None
    return {
        "ranking": ranking if judged else [],
        "leader": eligible[0]["option"] if judged and eligible else None,
        "margin": margin if judged else None,
        "close": judged and margin is not None and margin <= CLOSE_POINTS,
    }


# Second-level labels under a two-letter TLD that a site registers beneath (bbc.co.uk, not co.uk).
GENERIC_SECOND = {"co", "com", "org", "net", "gov", "ac", "edu", "gob", "mil", "nic", "ltd", "plc", "sch", "nhs"}
VERDICT_LABELS = ("supported", "partly_supported", "disputed", "not_supported", "refuted", "cant_tell", "thin")


def registrable_domain(url: str) -> str:
    """The site a page belongs to, by a rule that under-counts rather than over-counts: the last two
    labels of the host, or three under a two-letter TLD with a generic second level. An IP is its
    own site."""
    try:
        host = (urllib.parse.urlsplit(url or "").hostname or "").rstrip(".")
    except ValueError:
        host = ""
    if not host:
        return (url or "").strip().lower()
    try:
        return str(ipaddress.ip_address(host))
    except ValueError:
        pass
    if host.startswith("www."):
        host = host[4:]
    labels = host.split(".")
    keep = 3 if len(labels) >= 3 and len(labels[-1]) == 2 and labels[-2] in GENERIC_SECOND else 2
    return ".".join(labels[-keep:])


def _part_stance(s: int, r: int, bearing: bool) -> Tuple[str, Optional[str]]:
    if s and r:
        return "disputed", None
    if s >= 2:
        return "supported", None
    if r >= 2:
        return "refuted", None
    if s == 1:
        return "thin", "supports"
    if r == 1:
        return "thin", "refutes"
    return ("cant_tell", None) if bearing else ("not_supported", None)


def _label(stances: List[str]) -> str:
    if "refuted" in stances:
        return "refuted"
    if "disputed" in stances:
        return "disputed"
    if all(stance == "supported" for stance in stances):
        return "supported"
    if "supported" in stances:
        return "partly_supported"
    if "thin" in stances:
        return "thin"
    if all(stance == "not_supported" for stance in stances):
        return "not_supported"
    return "cant_tell"


def _why(label: str, parts: List[Dict[str, Any]], sites: int, unchecked: set) -> str:
    """One plain sentence of why, from the label, the parts' stances, the independent sources
    counted and the parts whose only evidence couldn't be checked, never from a model."""
    total = len(parts)

    def of(stance: str) -> str:
        count = sum(part["stance"] == stance for part in parts)
        return "it" if total == 1 else f"{count} of {total} parts"

    if label == "supported":
        return ("Two or more independent sources back it and none refute it." if total == 1
                else f"Two or more independent sources back all {total} parts and none refute them.")
    if label == "partly_supported":
        return f"Two or more independent sources back {of('supported')}, but not the rest."
    if label == "disputed":
        return f"Independent sources disagree on {of('disputed')}."
    if label == "refuted":
        return f"Two or more independent sources refute {of('refuted')}, with none backing that."
    if label == "thin":
        leans = {part["direction"] for part in parts if part["stance"] == "thin"}
        way = {frozenset({"supports"}): "toward support", frozenset({"refutes"}): "against"}.get(
            frozenset(leans), "different ways"
        )
        if sites <= 1:
            return f"Only one source bears on it, and it leans {way}."
        thin = sum(part["stance"] == "thin" for part in parts)
        return f"Only one source bears on each of {thin} parts, and they lean {way}."
    if label == "not_supported":
        return "No evidence was found for or against it."
    bearing = {part["part"] for part in parts if part["stance"] == "cant_tell"}
    if bearing and bearing <= unchecked:
        return "Evidence was found, but none of it could be checked."
    if bearing & unchecked:
        return "Evidence was found, but it takes no side or could not be checked."
    return "Evidence was found, but none of it takes a side."


def verdict(parts: List[Dict[str, Any]], ledger: Dict[str, Any], tags: List[Dict[str, Any]]) -> Dict[str, Any]:
    """A verification's verdict, by code and never by a model. A claim counts for a side on a part
    only when it is verified and both the researcher and the judge put it on that side; sides are
    counted in independent sites; each part takes a stance and the claim its label by a fixed
    precedence."""
    domains = {source["id"]: registrable_domain(source.get("url") or "") for source in ledger.get("sources") or []}
    claims = {claim["id"]: claim for claim in ledger.get("claims") or []}
    judged: Dict[Tuple[str, str], set] = {}
    for tag in tags or []:
        if tag.get("claim") in claims:
            judged.setdefault((tag["claim"], tag.get("part")), set()).add(tag.get("stance"))
    rows = []
    sites: set = set()
    unchecked: set = set()
    for part in parts:
        pid = part["id"]
        on = [claim for claim in claims.values() if claim.get("part") == pid or (claim["id"], pid) in judged]
        bearing = bool(on)
        if on and all(claim.get("confidence") == "uncertain" for claim in on):
            unchecked.add(pid)
        sides: Dict[str, List[str]] = {"supports": [], "refutes": []}
        for claim in claims.values():
            stance = claim.get("stance")
            if (
                claim.get("confidence") == "supported"
                and claim.get("part") == pid
                and stance in sides
                and judged.get((claim["id"], pid)) == {stance}
            ):
                sides[stance].append(claim["id"])
        found = {side: {domains.get(claims[cid]["source"], "") for cid in ids} for side, ids in sides.items()}
        sites |= found["supports"] | found["refutes"]
        s, r = len(found["supports"]), len(found["refutes"])
        stance, direction = _part_stance(s, r, bearing)
        rows.append(
            {"part": pid, "stance": stance, "direction": direction, "supporting": s, "refuting": r,
             "for": sides["supports"], "against": sides["refutes"]}
        )
    label = _label([row["stance"] for row in rows])
    return {
        "label": label,
        "why": _why(label, rows, len(sites), unchecked),
        "parts": rows,
        "sources": len(sites),
        "leads": sum(claim.get("confidence") == "uncertain" for claim in claims.values()),
    }


def _plain(paragraphs: List[List[Dict[str, Any]]]) -> str:
    return "\n".join("".join(span["text"] for span in paragraph) for paragraph in paragraphs)


def _compare_ledger_text(found: Dict[str, Any], only: Optional[str] = None) -> str:
    """The ledger with each claim's option and criterion, so a model can tell what it is evidence
    for. ``only`` keeps one option's claims and the ones about no option."""
    names = {o["id"]: o["name"] for o in found["options"]}
    topics = {k["id"]: k["name"] for k in found["criteria"]}
    sources = {source["id"]: source for source in found["ledger"]["sources"]}
    lines = []
    for claim in found["ledger"]["claims"]:
        if only and claim.get("option") not in (None, only):
            continue
        about = names.get(claim.get("option"), "")
        if claim.get("criterion") in topics:
            about = f"{about} / {topics[claim['criterion']]}"
        lines.append(_claim_line(claim, sources.get(claim["source"]) or {}, about))
    return "\n".join(lines)


CASE_SCHEMA = {
    "type": "object",
    "properties": {"paragraphs": {"type": "array", "items": {"type": "string"}, "minItems": 1, "maxItems": 3}},
    "required": ["paragraphs"],
}
CITE_RULE = (
    "End every sentence with the ids of the claims behind it in square brackets, right after its "
    "full stop, like \"... the values. [c3]\" or \"[c3, c7]\". Write no sentence the ledger doesn't "
    "support, and never make up an id or a name."
)


def _advocate_system(found: Dict[str, Any], option: Dict[str, Any]) -> str:
    return (
        f"You argue for {option['name']} in a decision for {found['audience'].lower()}: {found['goal']} "
        f"Make the strongest honest case you can from the evidence ledger and nothing else. Never "
        f"misstate a claim, and never hide a weakness the ledger shows: say it and say why it "
        f"matters less. Plain words, short sentences, no markdown."
    )


def write_case(found: Dict[str, Any], option: Dict[str, Any]) -> List[List[Dict[str, Any]]]:
    known = {claim["id"] for claim in found["ledger"]["claims"]}
    criteria = "; ".join(f"{k['name']} (weight {k['weight']})" for k in found["criteria"])
    instructions = (
        f"Make the case for {option['name']} on the criteria: {criteria}. Write 2 to 3 paragraphs. "
        + CITE_RULE
    )
    answer = _structured(
        "case", _advocate_system(found, option), instructions, _compare_ledger_text(found, option["id"]),
        CASE_SCHEMA, 2500, found.get("writer"),
    )
    paragraphs = [spans(text, known) for text in answer.get("paragraphs") or [] if isinstance(text, str) and text.strip()]
    paragraphs = [paragraph for paragraph in paragraphs if paragraph]
    if not paragraphs:
        raise ResearchError(f"The advocate for {option['name']} wrote nothing.", 502)
    return paragraphs


def write_rebuttal(found: Dict[str, Any], option: Dict[str, Any], cases: Dict[str, str]) -> List[List[Dict[str, Any]]]:
    known = {claim["id"] for claim in found["ledger"]["claims"]}
    rivals = "\n\n".join(
        f"The case for {o['name']}:\n{cases[o['id']]}" for o in found["options"] if o["id"] != option["id"] and o["id"] in cases
    )
    instructions = (
        f"The rival cases follow, then the evidence ledger. Answer the strongest points made against "
        f"{option['name']}, and say where a rival is stronger than {option['name']} when the "
        f"ledger shows it. Write 1 to 2 paragraphs. " + CITE_RULE
    )
    answer = _structured(
        "rebuttal", _advocate_system(found, option), instructions,
        f"{rivals}\n\nLedger:\n{_compare_ledger_text(found)}", CASE_SCHEMA, 2000, found.get("writer"),
    )
    paragraphs = [spans(text, known) for text in answer.get("paragraphs") or [] if isinstance(text, str) and text.strip()]
    return [paragraph for paragraph in paragraphs if paragraph]


JUDGE_SYSTEM = (
    "You judge a decision between options, impartially. You have the advocates' cases and rebuttals "
    "and the evidence ledger. Score from the evidence, not from how well an advocate argued: an "
    "option's score on a criterion rests on the claims in the ledger, and a score with no claim "
    "behind it is not allowed."
)
JUDGE_SCHEMA = {
    "type": "object",
    "properties": {
        "scores": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "option": {"type": "string"},
                    "criterion": {"type": "string"},
                    "score": {"type": "integer"},
                    "reason": {"type": "string"},
                    "claims": {"type": "array", "items": {"type": "string"}},
                },
                "required": ["option", "criterion", "score", "reason", "claims"],
            },
        },
        "ruled_out": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {"option": {"type": "string"}, "criterion": {"type": "string"}, "claim": {"type": "string"}},
                "required": ["option", "criterion", "claim"],
            },
        },
        "verdict": {"type": "array", "items": {"type": "string"}, "minItems": 1, "maxItems": 3},
        "flip": {"type": "array", "items": {"type": "string"}, "minItems": 1, "maxItems": 2},
    },
    "required": ["scores", "ruled_out", "verdict", "flip"],
}


def judge(found: Dict[str, Any], options: List[Dict[str, Any]]) -> Dict[str, Any]:
    """One judge reads every case and rebuttal and the ledger, then scores each option on each
    criterion (0 to 10, with the claims that settle it), rules out any option that fails a criterion
    outright, and writes the verdict and what would flip it. The ranking is not its to make."""
    known = {claim["id"] for claim in found["ledger"]["claims"]}
    claim_ids = {cid: "" for cid in known}
    ids = {o["id"]: o["name"] for o in found["options"]}
    topics = {k["id"]: k["name"] for k in found["criteria"]}
    text = "\n\n".join(
        f"Option {o['id']} ({o['name']})\nCase:\n{_plain(o['case'])}\nRebuttal:\n{_plain(o['rebuttal'])}" for o in options
    )
    criteria = "\n".join(f"- {k['id']}: {k['name']} (weight {k['weight']})" for k in found["criteria"])
    instructions = (
        f"Decision: {found['goal']}\nCriteria:\n{criteria}\n\nName each option and criterion by its id "
        f"alone (such as o1 and k1). Score every option on every criterion "
        f"from 0 (fails it) to {MAX_SCORE} (excels), with a one-sentence reason and the ids of the "
        f"claims it rests on. Put in ruled_out only an option a claim shows can't work at all on a "
        f"criterion (a hard requirement), naming the claim. Write the verdict in 1 to 3 short "
        f"paragraphs saying what the evidence favours and why, and flip in 1 or 2 sentences saying "
        f"what would change it. In verdict and flip: {CITE_RULE}"
    )
    answer = _structured(
        "judge", JUDGE_SYSTEM, instructions, f"{text}\n\nLedger:\n{_compare_ledger_text(found)}", JUDGE_SCHEMA, 6000,
        found.get("judge") or found.get("writer"),
    )
    scores: Dict[str, Dict[str, Any]] = {oid: {} for oid in ids}
    for item in answer.get("scores") or []:
        option = _ref(item.get("option"), ids) if isinstance(item, dict) else None
        criterion = _ref(item.get("criterion"), topics) if isinstance(item, dict) else None
        if option is None or criterion is None:
            continue
        score = item.get("score")
        if isinstance(score, bool) or not isinstance(score, int):
            continue
        cites = [cid for cid in dict.fromkeys(_ref(c, claim_ids) for c in item.get("claims") or []) if cid]
        reason = _clip(item.get("reason"), MAX_CLAIM)
        scores[option][criterion] = {
            "score": max(0, min(MAX_SCORE, score)),
            "reason": reason,
            "claims": cites,
            # No claim behind a score, or none said why: the app shows it as thin.
            "flagged": not cites or not reason,
        }
    ruled_out = []
    for item in answer.get("ruled_out") or []:
        if not isinstance(item, dict):
            continue
        option, criterion = _ref(item.get("option"), ids), _ref(item.get("criterion"), topics)
        claim = _ref(item.get("claim"), claim_ids)
        if option and criterion and claim:
            ruled_out.append({"option": option, "criterion": criterion, "claim": claim})
    verdict = [spans(text, known) for text in answer.get("verdict") or [] if isinstance(text, str) and text.strip()]
    flip = [spans(text, known) for text in answer.get("flip") or [] if isinstance(text, str) and text.strip()]
    if not any(scores.values()):
        _kept_nothing("judge", answer)
        raise ResearchError("The judge scored nothing.", 502)
    return {"scores": scores, "ruled_out": ruled_out, "verdict": verdict, "flip": flip}


def write_memo(path: Path, found: Dict[str, Any]) -> None:
    """Each option's advocate makes its case from the ledger, each answers the others' cases, and
    one judge scores. Saved after every step so the app shows the memo building."""
    mission_id = found["id"]
    options = [{"id": o["id"], "name": o["name"], "case": [], "rebuttal": []} for o in found["options"]]
    judged_by = found.get("judge") or found.get("writer")
    done = 0

    def save(extra: Optional[Dict[str, Any]] = None) -> None:
        nonlocal done
        done += 1
        _save_output(path, mission_id, COMPARE_FORMAT, {"options": options, "judged_by": judged_by, **(extra or {})})
        _update(path, mission_id, written=done)

    for index, option in enumerate(found["options"]):
        options[index]["case"] = write_case(found, option)
        save()
    cases = {o["id"]: _plain(o["case"]) for o in options}
    for index, option in enumerate(found["options"]):
        options[index]["rebuttal"] = write_rebuttal(found, option, cases)
        save()
    save(judge(found, options))


def _draft_compare(path: Path, found: Dict[str, Any]) -> None:
    mission_id = found["id"]
    if found["stage"] == "drafting":
        write_memo(path, found)
        _update(path, mission_id, stage="reviewing")
    found = mission(path, mission_id) or found
    found["formats"] = [COMPARE_FORMAT]
    if not found["revisions"]:
        _revision(path, found, "first")
    _update(path, mission_id, stage="delivered", formats=[COMPARE_FORMAT], pending=None)
    _tell(path, "research_done", mission_id, found["title"])


# --- a verification's verdict --------------------------------------------------------------------

VERDICT_SYSTEM = (
    "You weigh evidence about a claim, impartially. For each part of the claim you say which "
    "claims in the evidence ledger bear on it and how: one that shows the part is true supports "
    "it, one that shows it is false refutes it, and one that is only background settles neither "
    "way and is context. Judge each claim by its own words and passage, never by who found it."
)
VERDICT_SCHEMA = {
    "type": "object",
    "properties": {
        "parts": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "part": {"type": "string"},
                    "claims": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "properties": {"claim": {"type": "string"}, "stance": {"type": "string", "enum": list(VERIFY_STANCES)}},
                            "required": ["claim", "stance"],
                        },
                    },
                },
                "required": ["part", "claims"],
            },
        },
        "change": {"type": "array", "items": {"type": "string"}, "minItems": 1, "maxItems": 2},
    },
    "required": ["parts", "change"],
}


def _verify_ledger_text(found: Dict[str, Any]) -> str:
    """The claim as confirmed, with the terms it takes literally, and the ledger as evidence alone:
    each claim's words, its source and its passage, with nothing of the reading that found it."""
    sources = {source["id"]: source for source in found["ledger"]["sources"]}
    lines = []
    for claim in found["ledger"]["claims"]:
        lines.append(_claim_line(claim, sources.get(claim["source"]) or {}, url=True))
    return _claim_text(found) + "\nLedger:\n" + "\n".join(lines)


def judge_claim(found: Dict[str, Any]) -> Dict[str, Any]:
    """One judge tags the claims that bear on each part, and says what would change the answer.
    The label is not its to give."""
    known = {claim["id"] for claim in found["ledger"]["claims"]}
    parts = {p["id"]: p["text"] for p in found["parts"]}
    claim_ids = {cid: "" for cid in known}
    instructions = (
        "For every part, give its id alone (such as p1) and list the ids of the claims that bear on it, each with supports, refutes or "
        "context. Read every claim by the terms the claim takes literally, where it names any: a "
        "passage that does not meet a term's plain meaning does not support the part. Leave out a claim that has nothing to do with a part. Then write change in 1 or 2 "
        f"sentences saying what evidence would change the answer. In change: {CITE_RULE}"
    )
    answer = _structured("verdict", VERDICT_SYSTEM, instructions, _verify_ledger_text(found), VERDICT_SCHEMA, 4000)
    tags: List[Dict[str, str]] = []
    for item in answer.get("parts") or []:
        part = _ref(item.get("part"), parts) if isinstance(item, dict) else None
        if part is None:
            continue
        for tag in item.get("claims") or []:
            claim = _ref(tag.get("claim"), claim_ids) if isinstance(tag, dict) else None
            if claim is None or tag.get("stance") not in VERIFY_STANCES:
                continue
            kept = {"claim": claim, "part": part, "stance": tag["stance"]}
            if kept not in tags:
                tags.append(kept)
    if not tags:
        _kept_nothing("verdict", answer)
        raise ResearchError("The judge tagged nothing.", 502)
    change = [spans(text, known) for text in answer.get("change") or [] if isinstance(text, str) and text.strip()]
    return {"tags": tags, "change": [paragraph for paragraph in change if paragraph]}


def _draft_verify(path: Path, found: Dict[str, Any]) -> None:
    """The judge's tags, and the verdict worked out from them once, here: what a reader was shown is
    what a later read shows, whatever the rule becomes."""
    mission_id = found["id"]
    if found["stage"] == "drafting":
        judged = judge_claim(found)
        content = {
            "tags": judged["tags"],
            "verdict": verdict(found["parts"], found["ledger"], judged["tags"]),
            "change": judged["change"],
            "checked_at": _now(),
        }
        _save_output(path, mission_id, VERIFY_FORMAT, content)
        _update(path, mission_id, written=1, stage="reviewing")
    found = mission(path, mission_id) or found
    found["formats"] = [VERIFY_FORMAT]
    if not found["revisions"]:
        _revision(path, found, "first")
    _update(path, mission_id, stage="delivered", formats=[VERIFY_FORMAT], pending=None)
    _tell(path, "research_done", mission_id, found["title"])


# --- a literature review ---------------------------------------------------------------------------
#
# The fourth type reads no web page an agent found: its candidates come from a scholarly index
# (scholar.py) and the reading is a fixed loop of bounded calls, so it runs here as code that can
# count, stop and pick up where it was, with no Hermes run at all. Three things hold whatever a
# model says: a reference is the index's metadata, a field is kept only with a quote found in the
# text the host fetched, and every paper says how much of it was read.

REVIEW_FIELDS = ("question", "design", "sample", "finding", "limitation")
DESIGNS = ("trial", "cohort", "survey", "model", "theory", "review", "other")
SCREENINGS = ("include", "unsure", "exclude")
INCLUDED = ("include", "unsure")
OFF_TOPIC = "Off topic"

LITERATURE_BRIEF_SYSTEM = (
    "You read back a question someone wants the research literature reviewed on, so they can correct "
    "it before any search starts. Stay close to what they asked; never widen it and never answer it."
)
LITERATURE_BRIEF_INSTRUCTIONS = (
    f"Read the question below and fill in the brief. title: what the review is about in at most six "
    f"words, no trailing punctuation. goal: the question the review answers, as one plain question. "
    f"field: the research field it sits in, as a short phrase. from_year and to_year: the years the "
    f"question limits the search to, or 0 where it names none. criteria: 2 to {MAX_REVIEW_CRITERIA - 1} "
    f"short lines a paper must meet to be included, each one checkable from a title and an abstract "
    f"(a population, a method, a kind of study, an outcome). queries: 3 to {MAX_QUERIES} search "
    f"queries for a scholarly index, each a few plain keywords, that between them cover the question "
    f"from different angles."
)
LITERATURE_BRIEF_SCHEMA = {
    "type": "object",
    "properties": {
        "title": {"type": "string"},
        "goal": {"type": "string"},
        "field": {"type": "string"},
        "from_year": {"type": "integer"},
        "to_year": {"type": "integer"},
        "criteria": {"type": "array", "items": {"type": "string"}, "minItems": 1, "maxItems": MAX_REVIEW_CRITERIA},
        "queries": {"type": "array", "items": {"type": "string"}, "minItems": 1, "maxItems": MAX_QUERIES},
    },
    "required": ["title", "goal", "field", "from_year", "to_year", "criteria", "queries"],
}


def _lines(raw: Any, limit: int, most: int, name: str) -> List[str]:
    """Short lines as given: trimmed, blank ones and repeats (whatever their case) dropped."""
    if not isinstance(raw, list):
        raise ResearchError(f"The {name} are required.")
    lines: List[str] = []
    for item in raw:
        if isinstance(item, str) and item.strip():
            line = _text(item, limit, f"One of the {name}")
            if line.casefold() not in {other.casefold() for other in lines}:
                lines.append(line)
    if not 1 <= len(lines) <= most:
        raise ResearchError(f"Give 1 to {most} {name}.")
    return lines


def _year(value: Any, name: str) -> Optional[int]:
    """A year a search is limited to, or None for no limit (nothing, or 0)."""
    if value in (None, 0, ""):
        return None
    if isinstance(value, bool) or not isinstance(value, int) or not FIRST_YEAR <= value <= time.gmtime().tm_year + 1:
        raise ResearchError(f"{name} must be a year.")
    return value


def _years(first: Any, last: Any) -> Tuple[Optional[int], Optional[int]]:
    from_year, to_year = _year(first, "The first year"), _year(last, "The last year")
    if from_year and to_year and from_year > to_year:
        raise ResearchError("The first year is after the last.")
    return from_year, to_year


def _literature_brief(path: Path, row: Dict[str, Any]) -> None:
    answer = _structured(
        "brief", LITERATURE_BRIEF_SYSTEM, LITERATURE_BRIEF_INSTRUCTIONS, row["input"], LITERATURE_BRIEF_SCHEMA, 1500
    )

    def lines(key: str, most: int) -> List[str]:
        found = [_clip(item, MAX_POINT) for item in answer.get(key) or [] if isinstance(item, str)]
        return list(dict.fromkeys(line for line in found if line))[:most]

    criteria, queries = lines("criteria", MAX_REVIEW_CRITERIA), lines("queries", MAX_QUERIES)
    if not criteria or not queries:
        raise ResearchError("The model couldn't read a question to review in that. Try again.", 502)
    try:
        from_year, to_year = _years(answer.get("from_year"), answer.get("to_year"))
    except ResearchError:
        from_year, to_year = None, None
    fields = {
        "title": _clip(answer.get("title"), MAX_TITLE) or row["title"],
        "goal": _clip(answer.get("goal"), MAX_GOAL) or _clip(row["input"], MAX_GOAL),
        "review": {
            "field": _clip(answer.get("field"), MAX_NAME),
            "from_year": from_year,
            "to_year": to_year,
            "criteria": criteria,
            "queries": queries,
            "cap": DEFAULT_CAP,
            "preprints": True,
        },
    }
    _update(path, row["id"], **fields, busy=None)
    _tell(path, "research_brief", row["id"], fields["title"])


def _confirm_literature_brief(path: Path, mission_id: str, body: Dict[str, Any]) -> Dict[str, Any]:
    found = mission(path, mission_id) or {}
    review = dict(found.get("review") or {})
    fields: Dict[str, Any] = {"goal": _text(body.get("goal"), MAX_GOAL, "The question")}
    if body.get("title") is not None:
        fields["title"] = _text(body.get("title"), MAX_TITLE, "The title")
    from_year, to_year = _years(body.get("from_year"), body.get("to_year"))
    review.update(
        field=_text(body.get("field"), MAX_NAME, "The field", required=False),
        from_year=from_year,
        to_year=to_year,
        criteria=_lines(body.get("criteria"), MAX_POINT, MAX_REVIEW_CRITERIA, "inclusion criteria"),
    )
    queries = [query for query in review.get("queries") or [] if isinstance(query, str)]
    # The queries are what gets searched, so they are the Scope Gate's outline: no model call.
    _update(
        path, mission_id, **fields, review=review, source_kinds=["papers"], format=LITERATURE_FORMAT,
        audience="", stage="scope", busy=None, outline=queries, error=None,
    )
    _tell(path, "research_scope", mission_id)
    return mission(path, mission_id)  # type: ignore[return-value]


def _approve_literature_scope(path: Path, found: Dict[str, Any], body: Dict[str, Any]) -> Dict[str, Any]:
    queries = _lines(body.get("queries"), MAX_POINT, MAX_QUERIES, "search queries")
    cap = body.get("cap", DEFAULT_CAP)
    if isinstance(cap, bool) or not isinstance(cap, int) or not MIN_CAP <= cap <= MAX_CAP:
        raise ResearchError(f"Review {MIN_CAP} to {MAX_CAP} papers.")
    preprints = body.get("preprints", True)
    if not isinstance(preprints, bool):
        raise ResearchError("preprints is true or false.")
    mission_id = found["id"]
    review = {**(found.get("review") or {}), "queries": queries, "cap": cap, "preprints": preprints}
    _clear(path, mission_id)
    _update(path, mission_id, review=review, outline=queries, stage="reading", busy=None, error=None)
    return mission(path, mission_id)  # type: ignore[return-value]


def _literature_brief_text(row: Dict[str, Any]) -> str:
    review = row.get("review") or {}
    years = f"{review.get('from_year') or 'any year'} to {review.get('to_year') or 'now'}"
    return (
        f"Question: {row['goal']}\nField: {review.get('field') or 'not stated'}\nYears: {years}\n"
        "Inclusion criteria:\n"
        + "".join(f"{index + 1}. {line}\n" for index, line in enumerate(review.get("criteria") or []))
    )


def funnel_counts(found: int, duplicates: int, screenings: List[Tuple[Optional[str], Optional[str]]]) -> Dict[str, Any]:
    """The funnel, counted by code from where each paper stands (its screening and what it failed).
    ``found`` papers came back once repeats were folded; every one of them is either screened or
    wasn't reached, and every screened one is either included or excluded for a reason, so
    ``found == screened + unscreened`` and ``screened == included + sum(excluded)`` always hold."""
    included = sum(verdict in INCLUDED for verdict, _reason in screenings)
    excluded: Dict[str, int] = {}
    for verdict, reason in screenings:
        if verdict == "exclude":
            excluded[reason or OFF_TOPIC] = excluded.get(reason or OFF_TOPIC, 0) + 1
    screened = included + sum(excluded.values())
    return {
        "found": found,
        "duplicates": duplicates,
        "screened": screened,
        "included": included,
        "unsure": sum(verdict == "unsure" for verdict, _reason in screenings),
        "excluded": excluded,
        "unscreened": found - screened,
    }


def _papers(path: Path, mission_id: str, where: str = "") -> List[Any]:
    conn = _open(path)
    try:
        return conn.execute(
            f"SELECT * FROM research_sources WHERE mission_id = ? {where} ORDER BY at, rowid", (mission_id,)
        ).fetchall()
    finally:
        conn.close()


def _reading(path: Path, mission_id: str) -> Optional[Dict[str, Any]]:
    """The mission while it is still reading; None once it was removed, failed or moved on, which
    is what stops the loop between two papers."""
    conn = _open(path)
    try:
        row = _row(conn, mission_id)
        if row is None or row["stage"] != "reading" or row["error"]:
            return None
        return _summary(row, conn)
    finally:
        conn.close()


def _count_funnel(path: Path, mission_id: str) -> None:
    found = _reading(path, mission_id)
    if found is None:
        return
    base = found["funnel"] or {}
    rows = _papers(path, mission_id)
    counted = funnel_counts(
        base.get("found", len(rows)), base.get("duplicates", 0),
        [(row["screening"], row["screen_fails"]) for row in rows],
    )
    _update(path, mission_id, funnel={**base, **counted})


def _search_papers(path: Path, found: Dict[str, Any]) -> None:
    """Runs every query against the index, folds the repeats and keeps the candidates, each a
    source at ``found``. No model is in this step."""
    review = found["review"] or {}
    key = scholar.api_key()
    try:
        lists = [
            scholar.search(query, review.get("from_year"), review.get("to_year"), review.get("preprints", True), key)
            for query in review.get("queries") or []
        ]
    except scholar.IndexError_ as error:
        raise ResearchError(str(error), 502) from None
    merged, duplicates = scholar.merge(lists)
    if not merged:
        raise ResearchError(f"{scholar.NAME} found no papers for those queries.", 502)
    kept = merged[: (review.get("cap") or DEFAULT_CAP) * SCREEN_FACTOR]
    now = _now()
    conn = _open(path)
    try:
        conn.execute("BEGIN IMMEDIATE")
        conn.execute("DELETE FROM research_claims WHERE mission_id = ?", (found["id"],))
        conn.execute("DELETE FROM research_sources WHERE mission_id = ?", (found["id"],))
        for index, item in enumerate(kept):
            conn.execute(
                """INSERT INTO research_sources (mission_id, id, url, title, kind, at, doi, year, venue,
                       authors, preprint, screening, abstract, text_urls)
                   VALUES (?, ?, ?, ?, 'papers', ?, ?, ?, ?, ?, ?, 'found', ?, ?)""",
                (
                    found["id"], f"s{index + 1}", item["url"], item["title"], now, item["doi"], item["year"],
                    item["venue"], json.dumps(item["authors"]), int(item["preprint"]), item["abstract"],
                    json.dumps(item["text_urls"]),
                ),
            )
        conn.execute("COMMIT")
    finally:
        conn.close()
    _update(
        path, found["id"],
        funnel={
            "index": scholar.NAME, "searched_at": now, "keyed": bool(key),
            **funnel_counts(len(merged), duplicates, []),
        },
    )


SCREEN_SYSTEM = (
    "You screen one paper for a literature review, from its title and abstract alone. Judge it "
    "against the question and the inclusion criteria as written; never guess at what the full text "
    "might say."
)
SCREEN_SCHEMA = {
    "type": "object",
    "properties": {
        "verdict": {"type": "string", "enum": list(SCREENINGS)},
        "fails": {"type": "integer"},
        "reason": {"type": "string"},
    },
    "required": ["verdict", "fails", "reason"],
}


def _paper_head(row: Any) -> str:
    kind = "preprint" if row["preprint"] else "paper"
    return (
        f"Title: {row['title']}\nYear: {row['year'] or 'unknown'}\nVenue: {row['venue'] or 'unknown'} ({kind})\n"
    )


def screen(found: Dict[str, Any], row: Any) -> Tuple[str, str, str]:
    """One paper's screening: include, exclude or unsure, the criterion an excluded one fails (or
    that it is off topic) and a line of why. Unsure goes through to reading."""
    criteria = (found["review"] or {}).get("criteria") or []
    instructions = (
        f"{_literature_brief_text(found)}\nSay include when the paper bears on the question and "
        f"meets every criterion, exclude when it is off the question or plainly fails a criterion, "
        f"and unsure when the title and abstract don't settle it. fails: the number of the criterion "
        f"an excluded paper fails, or 0 when it is off the question (0 for include and unsure). "
        f"reason: one short sentence."
    )
    text = _paper_head(row) + f"Abstract: {row['abstract'] or 'The index holds no abstract for it.'}"
    answer = _structured("screen", SCREEN_SYSTEM, instructions, text, SCREEN_SCHEMA, 400)
    verdict = answer.get("verdict") if answer.get("verdict") in SCREENINGS else "unsure"
    fails = answer.get("fails")
    failed = ""
    if verdict == "exclude":
        numbered = isinstance(fails, int) and not isinstance(fails, bool) and 1 <= fails <= len(criteria)
        failed = criteria[fails - 1] if numbered else OFF_TOPIC
    return verdict, failed, _clip(answer.get("reason"), MAX_POINT)


def _screen_papers(path: Path, mission_id: str) -> None:
    """Screens the candidates in the index's order until the cap of included papers is reached;
    the ones never reached are counted as that, not as excluded."""
    while True:
        found = _reading(path, mission_id)
        if found is None:
            return
        cap = (found["review"] or {}).get("cap") or DEFAULT_CAP
        rows = _papers(path, mission_id)
        waiting = [row for row in rows if row["screening"] == "found"]
        full = sum(row["screening"] in INCLUDED for row in rows) >= cap
        conn = _open(path)
        try:
            if not waiting or full:
                conn.execute(
                    "UPDATE research_sources SET screening = 'unscreened' WHERE mission_id = ? AND screening = 'found'",
                    (mission_id,),
                )
            else:
                verdict, failed, reason = screen(found, waiting[0])
                conn.execute(
                    """UPDATE research_sources SET screening = ?, screen_fails = ?, screen_reason = ?
                       WHERE mission_id = ? AND id = ?""",
                    (verdict, failed, reason, mission_id, waiting[0]["id"]),
                )
        finally:
            conn.close()
        _count_funnel(path, mission_id)
        if not waiting or full:
            return


EXTRACT_SYSTEM = (
    "You extract the same few fields from one research paper, for a literature review. Use only "
    "the text you are given. Every value comes with a quote copied word for word from that text; "
    "the quote is checked against it by code, and a field whose quote isn't found is thrown away."
)
_QUOTED = {
    "type": "object",
    "properties": {"value": {"type": "string"}, "quote": {"type": "string"}},
    "required": ["value", "quote"],
}
EXTRACT_SCHEMA = {
    "type": "object",
    "properties": {
        "question": _QUOTED,
        "design": {
            "type": "object",
            "properties": {"value": {"type": "string", "enum": list(DESIGNS)}, "quote": {"type": "string"}},
            "required": ["value", "quote"],
        },
        "sample": _QUOTED,
        "findings": {"type": "array", "items": _QUOTED, "maxItems": 3},
        "limitations": {"type": "array", "items": _QUOTED, "maxItems": 2},
    },
    "required": ["question", "design", "sample", "findings", "limitations"],
}
LEVEL_WORDS = {"full": "its full text", "abstract": "its abstract only", "metadata": "nothing but its metadata"}


def _paper_text(row: Any, fetch: Callable[[str], Optional[str]]) -> Tuple[str, str]:
    """How much of a paper can be read here and the text read: the open copy the index names when
    it is long enough to be the paper, else the index's abstract, else nothing. A copy that can't
    be fetched or read (a PDF, a blocked site) never fails the mission."""
    abstract = row["abstract"] or ""
    for url in _loads(row["text_urls"], []):
        try:
            text = fetch(url)
        except Exception:
            logger.debug("gots: couldn't fetch %s", url, exc_info=True)
            text = None
        if text and len(text.split()) >= max(FULL_TEXT_WORDS, 3 * len(abstract.split())):
            return "full", text
    return ("abstract", abstract) if abstract.strip() else ("metadata", "")


def extract(found: Dict[str, Any], row: Any, level: str, text: str) -> Tuple[List[Tuple[str, str, str]], int]:
    """A paper's fields as ``(field, value, quote)`` and how many were dropped. A field is kept only
    when its quote is in the text the host holds: the model's word that it is there counts for
    nothing."""
    instructions = (
        f"The review asks: {found['goal']}\nYou are given {LEVEL_WORDS[level]}. Extract: question (what "
        f"the paper set out to find), design (one of {', '.join(DESIGNS)}), sample (who or what was "
        f"studied, or the data used, with its size), findings (the 1 to 3 results that bear on the "
        f"review's question) and limitations (up to 2 the authors themselves state). Each value is "
        f"one plain sentence in your own words (design is one word), and each quote is the passage "
        f"that says so, copied word for word from the text: one or two sentences, no ellipsis, no "
        f"paraphrase. Leave a value and its quote empty when the text doesn't say; never fill one "
        f"in from what you know of the paper."
    )
    answer = _structured(
        "extract", EXTRACT_SYSTEM, instructions, _paper_head(row) + f"Text:\n{text[:MAX_PAPER_CHARS]}",
        EXTRACT_SCHEMA, 2500,
    )
    page = _words(text)
    kept: List[Tuple[str, str, str]] = []
    dropped = 0

    def take(field: str, item: Any) -> None:
        nonlocal dropped
        value = _clip(item.get("value"), MAX_FIELD) if isinstance(item, dict) else ""
        quote = item.get("quote").strip() if isinstance(item, dict) and isinstance(item.get("quote"), str) else ""
        if not value:
            return
        if field == "design" and value not in DESIGNS:
            dropped += 1
        elif MIN_QUOTE <= len(quote) <= MAX_QUOTE and check_passage(page, quote):
            kept.append((field, value, quote))
        else:
            dropped += 1

    take("question", answer.get("question"))
    take("design", answer.get("design"))
    take("sample", answer.get("sample"))
    for item in (answer.get("findings") or [])[:3]:
        take("finding", item)
    for item in (answer.get("limitations") or [])[:2]:
        take("limitation", item)
    return kept, dropped


def _extract_papers(path: Path, mission_id: str, fetch: Optional[Callable[[str], Optional[str]]] = None) -> None:
    """Reads each included paper once: its fields and how much of it was read land together, so a
    restart mid-paper reads that paper again and no other."""
    while True:
        found = _reading(path, mission_id)
        if found is None:
            return
        rows = _papers(path, mission_id, "AND screening IN ('include', 'unsure') AND evidence_level IS NULL")
        if not rows:
            return
        row = rows[0]
        level, text = _paper_text(row, fetch or _fetch_text)
        fields, dropped = extract(found, row, level, text) if level != "metadata" else ([], 0)
        now = _now()
        conn = _open(path)
        try:
            conn.execute("BEGIN IMMEDIATE")
            count = conn.execute(
                "SELECT COUNT(*) FROM research_claims WHERE mission_id = ?", (mission_id,)
            ).fetchone()[0]
            for index, (field, value, quote) in enumerate(fields):
                conn.execute(
                    """INSERT INTO research_claims (mission_id, id, source_id, text, snippet, confidence, at, field)
                       VALUES (?, ?, ?, ?, ?, 'supported', ?, ?)""",
                    (mission_id, f"c{count + index + 1}", row["id"], value, quote, now, field),
                )
            conn.execute(
                "UPDATE research_sources SET evidence_level = ?, dropped = ? WHERE mission_id = ? AND id = ?",
                (level, dropped, mission_id, row["id"]),
            )
            conn.execute("COMMIT")
        finally:
            conn.close()
        events.note("research", mission_id, path, True)


def _read_literature(path: Path, found: Dict[str, Any]) -> None:
    """A review's reading, each step picking up from what the store already holds: search, screen,
    then fetch and extract paper by paper. Enough papers with a quoted finding moves it to drafting."""
    mission_id = found["id"]
    if not (found["funnel"] or {}).get("searched_at"):
        _search_papers(path, found)
    _screen_papers(path, mission_id)
    _extract_papers(path, mission_id)
    found = mission(path, mission_id)  # type: ignore[assignment]
    if found is None or found["stage"] != "reading" or found["error"]:
        return
    papers = {claim["source"] for claim in found["ledger"]["claims"] if claim.get("field") == "finding"}
    if len(papers) < MIN_PAPERS:
        included = (found["funnel"] or {}).get("included", 0)
        raise ResearchError(
            f"Too few papers to review: {included} passed screening and {len(papers)} gave a finding "
            f"with a quote that could be checked. Start another with wider queries or criteria."
        )
    conn = _open(path)
    try:
        # The abstracts and addresses were working data for the reading; only short quotes stay.
        conn.execute(
            "UPDATE research_sources SET abstract = NULL, text_urls = NULL WHERE mission_id = ?", (mission_id,)
        )
    finally:
        conn.close()
    _update(path, mission_id, stage="drafting", written=0)
    _draft(path, mission(path, mission_id) or found)


SYNTHESIS_SYSTEM = (
    "You write the synthesis of a narrative literature review from extracted findings and nothing "
    "else. Every finding you are given was quoted from a paper; you add no fact, no paper and no "
    "reference of your own. Never name a paper, an author or a year: cite claim ids only. Plain "
    "words, short sentences, no markdown."
)
SYNTHESIS_SCHEMA = {
    "type": "object",
    "properties": {
        "themes": {
            "type": "array",
            "minItems": 1,
            "maxItems": 6,
            "items": {
                "type": "object",
                "properties": {
                    "title": {"type": "string"},
                    "claims": {"type": "array", "items": {"type": "string"}},
                    "paragraphs": {"type": "array", "items": {"type": "string"}, "minItems": 1, "maxItems": 3},
                },
                "required": ["title", "claims", "paragraphs"],
            },
        },
        "disagreements": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {"a": {"type": "string"}, "b": {"type": "string"}, "about": {"type": "string"}},
                "required": ["a", "b", "about"],
            },
        },
        "gaps": {"type": "array", "items": {"type": "string"}, "maxItems": 3},
    },
    "required": ["themes", "disagreements", "gaps"],
}


def _review_ledger_text(found: Dict[str, Any]) -> str:
    """The ledger paper by paper, each with how much of it was read, so the synthesis can tell a
    finding read in full from one an abstract states."""
    claims: Dict[str, List[Dict[str, Any]]] = {}
    for claim in found["ledger"]["claims"]:
        claims.setdefault(claim["source"], []).append(claim)
    blocks = []
    for source in found["ledger"]["sources"]:
        if source["id"] not in claims:
            continue
        level = {"full": "read in full", "abstract": "abstract only"}.get(source.get("evidence_level"), "abstract only")
        lines = [f"Paper {source['id']} ({level}), {source.get('year') or 'year unknown'}:"]
        lines += [
            f"  [{claim['id']}] {claim.get('field')}: {claim['text']}\n      Quote: \"{claim['snippet']}\""
            for claim in claims[source["id"]]
        ]
        blocks.append("\n".join(lines))
    return "\n\n".join(blocks)


def synthesise(found: Dict[str, Any]) -> Dict[str, Any]:
    """The themes across the papers, where they disagree and what is unstudied, each sentence cited.
    Code keeps what it can check: a theme's claims are ones the ledger has, and a disagreement
    stands only between two findings of different papers under one theme."""
    ledger = found["ledger"]
    known = {claim["id"]: claim for claim in ledger["claims"]}
    levels = {source["id"]: source.get("evidence_level") for source in ledger["sources"]}
    instructions = (
        f"The review asks: {found['goal']}\nGroup the findings into 3 to 6 themes (fewer when there "
        f"are few papers). For each: title, a few plain words; claims, the ids of the findings under "
        f"it; and 1 to 3 paragraphs saying what the papers found on it. {CITE_RULE} A paper read at "
        f"abstract only may not be leaned on for a detail an abstract would not state. "
        f"disagreements: pairs of findings from different papers, under the same theme, that point "
        f"opposite ways, as their two claim ids with about saying in one sentence what they disagree "
        f"on; name none when none do. gaps: up to 3 paragraphs on what the papers themselves say is "
        f"unstudied or limited, cited the same way."
    )
    answer = _structured(
        "synthesis", SYNTHESIS_SYSTEM, instructions, _review_ledger_text(found), SYNTHESIS_SCHEMA, 6000,
        found.get("writer"),
    )
    themes: List[Dict[str, Any]] = []
    for item in answer.get("themes") or []:
        if not isinstance(item, dict):
            continue
        paragraphs = [
            spans(text, set(known)) for text in item.get("paragraphs") or [] if isinstance(text, str) and text.strip()
        ]
        paragraphs = [paragraph for paragraph in paragraphs if paragraph]
        cited = [cid for paragraph in paragraphs for span in paragraph for cid in span.get("cites") or []]
        listed = [cid for cid in item.get("claims") or [] if isinstance(cid, str)]
        ids = [cid for cid in dict.fromkeys([*listed, *cited]) if cid in known]
        if not paragraphs or not ids:
            continue
        sources = {known[cid]["source"] for cid in ids}
        themes.append(
            {
                "id": f"t{len(themes) + 1}",
                "title": _clip(item.get("title"), MAX_POINT) or f"Theme {len(themes) + 1}",
                "paragraphs": paragraphs,
                "claims": ids,
                # How much stands behind the theme: its papers, and how many of them were read in full.
                "papers": len(sources),
                "full": sum(levels.get(source) == "full" for source in sources),
            }
        )
    if not themes:
        raise ResearchError("The synthesis grouped nothing into a theme.", 502)
    disagreements: List[Dict[str, str]] = []
    for item in answer.get("disagreements") or []:
        a, b = (item.get("a"), item.get("b")) if isinstance(item, dict) else (None, None)
        if a not in known or b not in known or known[a]["source"] == known[b]["source"]:
            continue
        theme = next((theme["id"] for theme in themes if a in theme["claims"] and b in theme["claims"]), None)
        if theme is None or any({a, b} == {kept["a"], kept["b"]} for kept in disagreements):
            continue
        disagreements.append({"a": a, "b": b, "theme": theme, "about": _clip(item.get("about"), MAX_POINT)})
    gaps = [spans(text, set(known)) for text in answer.get("gaps") or [] if isinstance(text, str) and text.strip()]
    return {"themes": themes, "disagreements": disagreements, "gaps": [gap for gap in gaps if gap]}


def references(sources: List[Dict[str, Any]]) -> List[Dict[str, str]]:
    """The reference list: every included paper, as the index's metadata says it. A model never
    types one, so none can be invented."""
    return [
        {"source": source["id"], "text": scholar.reference(source)}
        for source in sources
        if source.get("screening") in INCLUDED
    ]


def _draft_literature(path: Path, found: Dict[str, Any]) -> None:
    mission_id = found["id"]
    if found["stage"] == "drafting":
        written = synthesise(found)
        sources = found["ledger"]["sources"]
        included = [source for source in sources if source.get("screening") in INCLUDED]
        content = {
            **written,
            "method": {**(found["review"] or {}), "index": scholar.NAME},
            "funnel": found["funnel"] or {},
            "read": {
                level: sum(source.get("evidence_level") == level for source in included)
                for level in ("full", "abstract", "metadata")
            },
            "dropped": sum(source.get("dropped") or 0 for source in included),
            "references": references(sources),
        }
        conn = _open(path)
        try:
            conn.execute("UPDATE research_claims SET theme = NULL WHERE mission_id = ?", (mission_id,))
            for theme in written["themes"]:
                for claim_id in theme["claims"]:
                    conn.execute(
                        "UPDATE research_claims SET theme = ? WHERE mission_id = ? AND id = ? AND theme IS NULL",
                        (theme["id"], mission_id, claim_id),
                    )
        finally:
            conn.close()
        _save_output(path, mission_id, LITERATURE_FORMAT, content)
        _update(path, mission_id, written=1, stage="reviewing")
    found = mission(path, mission_id) or found
    found["formats"] = [LITERATURE_FORMAT]
    if not found["revisions"]:
        _revision(path, found, "first")
    _update(path, mission_id, stage="delivered", formats=[LITERATURE_FORMAT], pending=None)
    _tell(path, "research_done", mission_id, found["title"])


# --- a visit ---------------------------------------------------------------------------------------
#
# The fifth type researches one town before a trip. Its researcher is an ordinary run like a guide's,
# but every claim says the section it was read for and, where it is about one named thing, what that
# thing is, so a place, a venue or a hotel is a set of claims rather than a model's memory. Three
# things hold whatever a model writes: a card's name is the one the researcher recorded, a venue is
# listed only where every diet asked for has a checked passage that names it, and how strong that
# evidence is (certified, stated, reported) is worked out here, from the passage and its source.

VISIT_BRIEF_SYSTEM = (
    "You read back a trip someone is planning, so they can correct it before any research starts. "
    "Stay close to what they asked; never add a place or a diet they didn't name."
)
VISIT_BRIEF_INSTRUCTIONS = (
    "Read the request below and fill in the brief. title: 'Visiting' and the place, at most six "
    "words. place: the one town or city they mean, with its region and country as plain names "
    "(empty where you can't tell). covers: the sections they want, of centre (the city centre and "
    "getting around), places (places to visit and their history), food (what to eat and where) and "
    "stay (where to stay); all four unless they ask for fewer. diets: only the diets they name. "
    "diet_note: anything else about eating they say, such as an allergy, else empty. month: the "
    "month they travel as 1 to 12, or 0 when they don't say. interests: what they say they like, "
    "in a few words, else empty. stay_kinds: hotel, rental or both, as they ask; both when they "
    "don't say. budget: any, budget, mid or luxury, any unless they say. stay_note: anything else "
    "about where to stay, else empty."
)
VISIT_BRIEF_SCHEMA = {
    "type": "object",
    "properties": {
        "title": {"type": "string"},
        "place": {
            "type": "object",
            "properties": {"name": {"type": "string"}, "region": {"type": "string"}, "country": {"type": "string"}},
            "required": ["name", "region", "country"],
        },
        "covers": {"type": "array", "items": {"type": "string", "enum": list(VISIT_SECTIONS)}},
        "diets": {"type": "array", "items": {"type": "string", "enum": list(DIETS)}},
        "diet_note": {"type": "string"},
        "month": {"type": "integer", "minimum": 0, "maximum": 12},
        "interests": {"type": "string"},
        "stay_kinds": {"type": "array", "items": {"type": "string", "enum": list(STAY_KINDS)}},
        "budget": {"type": "string", "enum": list(BUDGETS)},
        "stay_note": {"type": "string"},
    },
    "required": ["title", "place", "covers", "diets", "month", "stay_kinds", "budget"],
}
SECTION_WORDS = {
    "centre": "the city centre: its quarters, what it is like and getting around",
    "places": "places to visit in the town, and what each is and the history behind it",
    "food": "dishes to try and places to eat",
    "stay": "areas to stay in and, where asked, hotels",
}
DIET_NAMES = {
    "vegan": "vegan", "vegetarian": "vegetarian", "pescatarian": "pescatarian", "halal": "halal",
    "kosher": "kosher", "gluten_free": "gluten-free",
}
BUDGET_WORDS = {"any": "any budget", "budget": "a low budget", "mid": "a mid-range budget", "luxury": "luxury"}


def _picked(raw: Any, allowed: Tuple[str, ...]) -> List[str]:
    """The known values of a list, in the list's own order, each once."""
    if not isinstance(raw, list):
        return []
    return [value for value in allowed if value in raw]


def _visit_place(raw: Any, required: bool) -> Dict[str, str]:
    place = raw if isinstance(raw, dict) else {}
    name = _clip(place.get("name"), MAX_PLACE)
    if required and not name:
        raise ResearchError("Name the place to visit.")
    return {
        "name": name,
        "region": _clip(place.get("region"), MAX_PLACE),
        "country": _clip(place.get("country"), MAX_PLACE),
    }


def _month(value: Any) -> Optional[int]:
    """A month 1 to 12, or None for anything else (a bool is not a month)."""
    return value if isinstance(value, int) and not isinstance(value, bool) and 1 <= value <= 12 else None


def visit_brief(raw: Dict[str, Any]) -> Dict[str, Any]:
    """A visit as the user confirmed it, held to what the guide can cover: a diet is asked only where
    food is covered, a stay only where where to stay is, and month is a month or nothing."""
    covers = _picked(raw.get("covers"), VISIT_SECTIONS)
    if not covers:
        raise ResearchError("Pick at least one thing to cover.")
    food = "food" in covers
    stay = "stay" in covers
    stay_kinds = _picked(raw.get("stay_kinds"), STAY_KINDS) if stay else []
    if stay and not stay_kinds:
        raise ResearchError("Pick hotels, holiday rentals or both.")
    month = raw.get("month")
    if month is not None and _month(month) is None:
        raise ResearchError("The month must be 1 to 12, or none for any time of year.")
    budget = raw.get("budget") if raw.get("budget") in BUDGETS else "any"
    return {
        "place": _visit_place(raw.get("place"), True),
        "covers": covers,
        "diets": _picked(raw.get("diets"), DIETS) if food else [],
        "diet_note": _text(raw.get("diet_note"), MAX_GOAL, "The note on eating", False) if food else "",
        "month": month,
        "interests": _text(raw.get("interests"), MAX_GOAL, "The interests", False),
        "stay_kinds": stay_kinds,
        "budget": budget if stay else "any",
        "stay_note": _text(raw.get("stay_note"), MAX_GOAL, "The note on staying", False) if stay else "",
    }


def _visit_scope(visit: Dict[str, Any], plan: Dict[str, List[str]], day_trips: bool) -> Dict[str, Any]:
    """A confirmed visit with its plan and whether day trips count; day trips are a question about
    places, so with places not covered there is nothing to reach."""
    covers = visit.get("covers") or []
    return {
        **visit,
        "plan": {section: list(plan.get(section) or []) if section in covers else [] for section in VISIT_SECTIONS},
        "day_trips": bool(day_trips) and "places" in covers,
    }


def _visit_goal(visit: Dict[str, Any]) -> str:
    return f"Get to know {visit['place']['name']} before a visit."


def _visit_brief(path: Path, row: Dict[str, Any]) -> None:
    answer = _structured(
        "brief", VISIT_BRIEF_SYSTEM, VISIT_BRIEF_INSTRUCTIONS, row["input"], VISIT_BRIEF_SCHEMA, 1500
    )
    place = _visit_place(answer.get("place"), False)
    if not place["name"]:
        raise ResearchError("The model couldn't read a place to visit in that. Try again.", 502)
    raw = {
        **answer,
        "place": place,
        "covers": _picked(answer.get("covers"), VISIT_SECTIONS) or list(VISIT_SECTIONS),
        "stay_kinds": _picked(answer.get("stay_kinds"), STAY_KINDS) or list(STAY_KINDS),
        "month": _month(answer.get("month")),
        "diet_note": _clip(answer.get("diet_note"), MAX_GOAL),
        "interests": _clip(answer.get("interests"), MAX_GOAL),
        "stay_note": _clip(answer.get("stay_note"), MAX_GOAL),
    }
    visit = _visit_scope(visit_brief(raw), {}, True)
    title = _clip(answer.get("title"), MAX_TITLE) or f"Visiting {place['name']}"
    _update(path, row["id"], title=title, goal=_visit_goal(visit), visit=visit, busy=None)
    _tell(path, "research_brief", row["id"], title)


def _confirm_visit_brief(path: Path, mission_id: str, body: Dict[str, Any]) -> Dict[str, Any]:
    found = mission(path, mission_id) or {}
    held = found.get("visit") or {}
    visit = _visit_scope(visit_brief(body), {}, held.get("day_trips", True))
    fields: Dict[str, Any] = {"goal": _visit_goal(visit)}
    if body.get("title") is not None:
        fields["title"] = _text(body.get("title"), MAX_TITLE, "The title")
    _update(path, mission_id, **fields, visit=visit, stage="scope", busy="outline", outline=[], error=None)
    return _written(path, mission_id)


VISIT_PLAN_SYSTEM = (
    "You plan the research for a guide to one place, for someone about to visit it. Each point is "
    "one thing to find out, a short phrase under 80 characters, in plain words. No numbering."
)


def visit_brief_text(row: Dict[str, Any]) -> str:
    """The visit as the user confirmed it, which every later call is told."""
    visit = row.get("visit") or {}
    place = visit.get("place") or {}
    where = ", ".join(part for part in (place.get("name"), place.get("region"), place.get("country")) if part)
    lines = [f"Place: {where}"]
    month = visit.get("month")
    lines.append(f"When: {calendar.month_name[month]}" if month else "When: any time of year")
    if visit.get("interests"):
        lines.append(f"They like: {visit['interests']}")
    covers = visit.get("covers") or []
    lines.append("Covers: " + "; ".join(SECTION_WORDS[section] for section in covers))
    if "places" in covers:
        lines.append(
            "Places within about three hours' travel count too."
            if visit.get("day_trips") else "Only places in the town itself, no day trips."
        )
    if "food" in covers:
        diets = [DIET_NAMES[diet] for diet in visit.get("diets") or []]
        lines.append(f"Diets every place to eat must meet: {', '.join(diets)}" if diets else "Diets: none asked for")
        if visit.get("diet_note"):
            lines.append(f"About eating: {visit['diet_note']}")
    if "stay" in covers:
        kinds = " and ".join("hotels" if kind == "hotel" else "holiday rentals" for kind in visit.get("stay_kinds") or [])
        lines.append(f"Where to stay: {kinds}, on {BUDGET_WORDS.get(visit.get('budget') or 'any')}")
        if visit.get("stay_note"):
            lines.append(f"About staying: {visit['stay_note']}")
    return "\n".join(lines)


def _visit_plan(path: Path, row: Dict[str, Any]) -> None:
    visit = row["visit"] or {}
    covers = visit.get("covers") or []
    schema = {
        "type": "object",
        "properties": {
            section: {"type": "array", "items": {"type": "string"}, "minItems": 3, "maxItems": 5}
            for section in covers
        },
        "required": list(covers),
    }
    instructions = (
        "Propose 3 to 5 points for each section the visit covers, in the order a visitor would want "
        "them. For places, name the places themselves where you know them. For food, the dishes and "
        "the kinds of places to eat that meet the diets. For where to stay, the areas, and hotels "
        "only where hotels are asked for."
    )
    answer = _structured("outline", VISIT_PLAN_SYSTEM, instructions, visit_brief_text(row), schema, 1500)
    plan: Dict[str, List[str]] = {}
    for section in VISIT_SECTIONS:
        points = [_clip(point, MAX_POINT) for point in answer.get(section) or [] if isinstance(point, str)]
        plan[section] = list(dict.fromkeys(p for p in points if p))[:MAX_PLAN_POINTS] if section in covers else []
    if not any(plan.values()):
        raise ResearchError("The model proposed no plan.", 502)
    _update(
        path, row["id"], visit={**visit, "plan": plan}, outline=[p for points in plan.values() for p in points],
        busy=None,
    )
    _tell(path, "research_scope", row["id"], row["title"])


def _approve_visit_scope(path: Path, found: Dict[str, Any], body: Dict[str, Any]) -> Dict[str, Any]:
    visit = found.get("visit") or {}
    raw_plan = body.get("plan") if isinstance(body.get("plan"), dict) else {}
    plan: Dict[str, List[str]] = {}
    for section in visit.get("covers") or []:
        points = raw_plan.get(section)
        points = [
            _text(point, MAX_POINT, "A point") for point in points or [] if isinstance(point, str) and point.strip()
        ] if isinstance(points, list) else []
        if not points:
            raise ResearchError("Every section the visit covers needs a point.")
        if len(points) > MAX_PLAN_POINTS:
            raise ResearchError(f"A section can have {MAX_PLAN_POINTS} points at most.")
        plan[section] = points
    kinds = _source_kinds(body, VISIT_KINDS)
    confirmed = _visit_scope(visit, plan, body.get("day_trips") is True)
    mission_id = found["id"]
    _clear(path, mission_id)
    _update(
        path, mission_id, visit=confirmed, outline=[p for points in confirmed["plan"].values() for p in points],
        source_kinds=kinds, stage="reading", busy=None, error=None,
    )
    return _written(path, mission_id)


def _written(path: Path, mission_id: str) -> Dict[str, Any]:
    """The mission just written; gone at once only where the store itself went away."""
    found = mission(path, mission_id)
    if found is None:
        raise ResearchError("No such mission.", 404)
    return found


VISIT_RESEARCHER_INSTRUCTIONS = """You are the researcher of a Gots visit: a guide to one place for someone about to go there. Your output is the evidence ledger, not the guide: someone else writes from the claims you record, and from nothing else, so a place, venue or hotel you don't record is missing from the guide.
- Start with the place's Wikivoyage page (its See, Eat and Sleep sections name many places) and its official tourism site; read both in full with web_extract.
- For each point of the plan, search with web_search, passing limit 10, and read the best pages in full with web_extract. A list article is a good way to find names; then record each one from a page that names it, ideally its own.
- Call claim_add once for every fact a writer would need: the claim in your own plain words, the page's URL and title, the kind of source, the section it was read for, and the passage that says so copied word for word from the page (one to three whole sentences, no ellipses, no paraphrase). The tool fetches the page and refuses a passage it can't find there; copy it again exactly, or pick another passage.
- A claim about one named thing also gives place_kind (place, venue, dish, area or hotel) and place, its name, spelled the same way every time: a place to visit, where it is and how far from the town, what it is and its history; a venue, where it is, what it serves and its price; an area to stay in, who it suits; a hotel, its area, its kind and its prices.
- For a venue, give diet only for the diets the passage itself says it meets. Never infer a diet from a cuisine or a country: a venue nothing confirms is left out of the guide, which is better than a wrong one. A claim_add answer with a note means the page couldn't be read again and the claim is unchecked; an unchecked claim never confirms a diet, so find the same fact on a page that can be read: the venue's own site, a certifying body's list or a local guide. Use kind official only for a page the place, venue or hotel publishes itself, or a government, tourist board or certifying body.
- Never record a holiday rental listing: for rentals, find the areas to stay in. Mark a claim uncertain when sources disagree or the source is weak.
- Never use the terminal, write files or ask the user anything. Stop only when every section has reached its target below, or the ledger is full; then reply with one line saying how many claims you recorded."""

# How many named things each section aims for: a target the researcher works to, not a ceiling, so a
# run doesn't stop at one venue a point and call the plan covered.
VISIT_TARGETS = {
    "centre": "every point of the plan covered by at least two claims",
    "places": "at least 10 places to visit",
    "food": "at least 6 dishes and at least 12 places to eat",
    "stay": "at least 4 areas to stay in",
}
VISIT_HOTEL_TARGET = "and at least 8 hotels"


def _visit_targets(visit: Dict[str, Any]) -> str:
    lines = []
    for section in visit.get("covers") or []:
        target = VISIT_TARGETS[section]
        if section == "stay" and "hotel" in (visit.get("stay_kinds") or []):
            target = f"{target} {VISIT_HOTEL_TARGET}"
        if section == "food" and visit.get("diets"):
            target = target.replace("places to eat", "places to eat that meet every diet asked for")
        lines.append(f"- {section}: {target}")
    return "\n".join(lines)


def _visit_prompt(found: Dict[str, Any]) -> str:
    visit = found["visit"] or {}
    plan = visit.get("plan") or {}
    sections = "\n".join(
        f"{section}:\n" + "\n".join(f"- {point}" for point in plan.get(section) or [])
        for section in visit.get("covers") or []
    )
    kinds = ", ".join(VISIT_KIND_NAMES[kind] for kind in found["source_kinds"] if kind in VISIT_KIND_NAMES)
    per_point = max(1, min(12, VISIT_MAX_CLAIMS // max(1, _plan_points(visit))))
    return (
        f"Mission: {found['title']}\n{visit_brief_text(found)}\nPlan, by section:\n{sections}\n"
        f"Targets, by section:\n{_visit_targets(visit)}\nPrefer: {kinds}\n\n"
        f"Record up to {per_point} claims per point, and for each place to eat, a claim for every diet "
        f"it meets. The ledger holds {VISIT_MAX_CLAIMS} claims."
    )


def _plan_points(visit: Dict[str, Any]) -> int:
    return sum(len(points) for points in (visit.get("plan") or {}).values())


def _visit_bearing(row: Any, args: Dict[str, Any]) -> Dict[str, Optional[str]]:
    # A claim says what it is about, so the writer finds every claim about one thing together and the
    # code can tell a venue's diets; one that names something the visit doesn't cover is refused.
    visit = _loads(row["visit"], {}) or {}
    covers = visit.get("covers") or []
    section = args.get("section")
    if section not in covers:
        raise ResearchError(f"section must be one of: {', '.join(covers)}.")
    kind = args.get("place_kind") or None
    name = _clip(args.get("place"), MAX_PLACE) or None
    if kind is not None and kind not in PLACE_KINDS:
        raise ResearchError(f"place_kind must be one of: {', '.join(PLACE_KINDS)}.")
    if kind and PLACE_SECTIONS[kind] != section:
        raise ResearchError(f"A {kind} belongs to the {PLACE_SECTIONS[kind]} section.")
    if kind and not name:
        raise ResearchError(f"Name the {kind} with place.")
    if kind == "hotel" and "hotel" not in (visit.get("stay_kinds") or []):
        raise ResearchError("This visit doesn't look for hotels: record the areas to stay in.")
    diets = args.get("diet") or []
    if not isinstance(diets, list):
        raise ResearchError("diet must be a list.")
    asked = visit.get("diets") or []
    if diets and kind != "venue":
        raise ResearchError("diet is only for a venue.")
    if any(diet not in asked for diet in diets):
        raise ResearchError(
            f"diet can only name the diets this visit asks for: {', '.join(asked)}." if asked
            else "This visit asks for no diet."
        )
    return {
        "section": section,
        "place_kind": kind,
        "place_name": name if kind else None,
        "diets": json.dumps(list(dict.fromkeys(diets))) if diets else None,
    }


# What a passage has to say for a venue to count as meeting a diet: the diet's own words, not under a
# negation ("not halal", "non-halal", "no vegan options").
DIET_WORDS = {
    "vegan": r"vegan",
    "vegetarian": r"vegetarian|veggie",
    "pescatarian": r"pesc[ae]tarian",
    "halal": r"halal",
    "kosher": r"kosher",
    "gluten_free": r"gluten[\s-]*free|co?eliac",
}
_NEGATED = r"\b(?:not|no|non|isn't|aren't|wasn't|never|without)\b[\s-]+(?:\w+[\s-]+){0,2}?(?:%s)"
_CERTIFIED = re.compile(r"certif|accredit|supervis|hechsher|mashgiach", re.I)
_NOT_CERTIFIED = re.compile(r"\b(?:not|no|un|non)[\s-]*(?:\w+[\s-]+)?certif", re.I)
DIET_LEVELS = ("certified", "stated", "reported")


def passage_confirms(snippet: str, diet: str) -> bool:
    """Whether a passage says, in so many words, that a venue meets the diet."""
    words = DIET_WORDS[diet]
    if not re.search(rf"\b(?:{words})", snippet, re.I):
        return False
    return not re.search(_NEGATED % words, snippet, re.I)


def diet_level(snippet: str, kind: str) -> str:
    """How strong one checked passage is: a certification named by the venue or the body itself,
    the venue's own word, or what someone else reports."""
    if kind == "official":
        return "certified" if _CERTIFIED.search(snippet) and not _NOT_CERTIFIED.search(snippet) else "stated"
    return "reported"


def venue_diets(claims: List[Dict[str, Any]], kinds: Dict[str, str], diets: List[str]) -> Optional[List[Dict[str, str]]]:
    """Each diet asked for, with the strongest checked passage that confirms it and its level; None
    where any diet has none, which leaves the venue out."""
    found: List[Dict[str, str]] = []
    for diet in diets:
        best: Optional[Tuple[int, str]] = None
        for claim in claims:
            if claim["confidence"] != "supported" or diet not in (claim.get("diet") or []):
                continue
            if not passage_confirms(claim["snippet"], diet):
                continue
            level = diet_level(claim["snippet"], kinds.get(claim["source"], ""))
            rank = DIET_LEVELS.index(level)
            if best is None or rank < best[0]:
                best = (rank, claim["id"])
        if best is None:
            return None
        found.append({"diet": diet, "level": DIET_LEVELS[best[0]], "claim": best[1]})
    return found


KIND_OF_PREFIX = {prefix: kind for kind, prefix in PLACE_KINDS.items()}


def visit_things(found: Dict[str, Any]) -> Dict[str, Dict[str, Any]]:
    """Every named thing the researcher recorded: its kind, its name as first recorded, its claims,
    whether none of them was checked, and when it was last checked (0 where none was)."""
    things: Dict[str, Dict[str, Any]] = {}
    for claim in found["ledger"]["claims"]:
        place = claim.get("place")
        if not place:
            continue
        thing = things.setdefault(place, {
            "id": place, "kind": KIND_OF_PREFIX[place[0]], "name": claim.get("name") or "", "claims": [],
            "unconfirmed": True, "checked_at": 0,
        })
        thing["claims"].append(claim)
        if claim["confidence"] == "supported":
            thing["unconfirmed"] = False
            thing["checked_at"] = max(thing["checked_at"], claim.get("at") or 0)
    return things


def _of_kind(things: Dict[str, Dict[str, Any]], kind: str) -> List[Dict[str, Any]]:
    return [thing for thing in things.values() if thing["kind"] == kind]


def visit_venues(found: Dict[str, Any], things: Dict[str, Dict[str, Any]]) -> Tuple[Dict[str, List[Dict[str, str]]], int]:
    """The venues that can be listed, with their diets, and how many are left out. With diets asked
    for, a venue is listed only where every one of them has a checked passage; with none, every venue
    is, an unchecked one marked as such."""
    diets = (found["visit"] or {}).get("diets") or []
    kinds = {source["id"]: source.get("kind", "") for source in found["ledger"]["sources"]}
    listed: Dict[str, List[Dict[str, str]]] = {}
    hidden = 0
    for venue in _of_kind(things, "venue"):
        met = venue_diets(venue["claims"], kinds, diets)
        if met is None:
            hidden += 1
        else:
            listed[venue["id"]] = met
    return listed, hidden


def _visit_ledger_text(found: Dict[str, Any], things: Dict[str, Dict[str, Any]], listed: set,
                       section: Optional[str] = None) -> str:
    """The ledger grouped by section and by the thing each claim is about, so a writer sees every
    claim about one venue together under the name the code will print. A venue that can't be listed
    is left out for every part, so no part sends the reader to a venue the guide counts as hidden."""
    sources = {source["id"]: source for source in found["ledger"]["sources"]}
    names = {thing["id"]: thing["name"] for thing in things.values()}
    groups: Dict[Tuple[str, str], List[str]] = {}
    for claim in found["ledger"]["claims"]:
        if section and claim.get("section") != section:
            continue
        place = claim.get("place") or ""
        if place and things[place]["kind"] == "venue" and place not in listed:
            continue
        groups.setdefault((claim.get("section") or "", place), []).append(
            _claim_line(claim, sources.get(claim["source"]) or {})
        )
    blocks = []
    for (sect, place), lines in groups.items():
        head = f"## {sect}" + (f" — {place}: {names.get(place, '')}" if place else "")
        blocks.append(head + "\n" + "\n".join(lines))
    return "\n\n".join(blocks)


PARAS = {"type": "array", "items": {"type": "string"}}


def _visit_system(found: Dict[str, Any]) -> str:
    place = ((found["visit"] or {}).get("place") or {}).get("name", "the place")
    return (
        f"You write one part of a guide to {place} for someone about to visit, from an evidence "
        f"ledger and nothing else. Use only facts the ledger's claims support; don't add any of your "
        f"own. Plain words, short sentences, no markdown."
    )


# What a card carries besides its prose, for the guide's rows: a few words to scan it by, the facts a
# claim states (each held to that claim by code, as a diet is) and the area to stay in that it lies in.
VISIT_FACT_KINDS = ("hours", "entry", "duration", "best_time", "rate", "meals", "booking")
MAX_TAGS = 3
MAX_TAG = 24
MAX_FACT = 48
TAGS = {"type": "array", "items": {"type": "string"}}
FACTS = {
    "type": "array",
    "items": {
        "type": "object",
        "properties": {
            "kind": {"type": "string", "enum": list(VISIT_FACT_KINDS)},
            "value": {"type": "string"},
            "claim": {"type": "string", "description": "The id of the one claim that states it."},
        },
        "required": ["kind", "value", "claim"],
    },
}
AREA_ID = {"type": "string", "description": "The id of the area to stay in that it lies in, or empty."}


def _card(kind: str, extra: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "type": "object",
        "properties": {"id": {"type": "string", "description": f"The {kind}'s id in the ledger."}, **extra},
        "required": ["id", *extra],
    }


_VISIT_SCHEMAS: Dict[str, Dict[str, Any]] = {
    "glance": {"type": "object", "properties": {"glance": PARAS}, "required": ["glance"]},
    "centre": {
        "type": "object",
        "properties": {
            "sections": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {"title": {"type": "string"}, "paragraphs": PARAS},
                    "required": ["title", "paragraphs"],
                },
            }
        },
        "required": ["sections"],
    },
    "places": {
        "type": "object",
        "properties": {
            "history": PARAS,
            "places": {
                "type": "array",
                "items": _card("place", {
                    "kind": {"type": "string"}, "area": {"type": "string"},
                    "group": {"type": "string", "enum": ["city", "reach"]}, "travel": {"type": "string"},
                    "why": PARAS, "history": PARAS, "practical": PARAS,
                    "tags": TAGS, "facts": FACTS, "area_id": AREA_ID,
                }),
            },
        },
        "required": ["history", "places"],
    },
    "food": {
        "type": "object",
        "properties": {
            "dishes": {"type": "array", "items": _card("dish", {"line": PARAS})},
            "venues": {
                "type": "array",
                "items": _card("venue", {
                    "area": {"type": "string"}, "cuisine": {"type": "string"}, "price": {"type": "string"},
                    "why": PARAS, "tags": TAGS, "facts": FACTS, "area_id": AREA_ID,
                }),
            },
        },
        "required": ["dishes", "venues"],
    },
    "stay": {
        "type": "object",
        "properties": {
            "areas": {"type": "array", "items": _card("area", {"suits": {"type": "string"}, "why": PARAS, "tags": TAGS})},
            "hotels": {
                "type": "array",
                "items": _card("hotel", {
                    "kind": {"type": "string"}, "area": {"type": "string"}, "price": {"type": "string"},
                    "why": PARAS, "practical": PARAS, "tags": TAGS, "facts": FACTS, "area_id": AREA_ID,
                }),
            },
        },
        "required": ["areas", "hotels"],
    },
}
_VISIT_ASKS = {
    "glance": "Write the guide's opening, at a glance: one or two short paragraphs on what the place is and why people go.",
    "centre": "Write the city centre as one short subsection per point of its plan: a heading in a few plain words and one or two paragraphs each.",
    "places": (
        "Write a paragraph or two of the place's history, then a card for each place to visit the "
        "ledger has claims about, by its id: what kind of place it is in a word or two, its area, "
        "group city where it is in the town and reach where it is outside it with travel saying how "
        "far where a claim says so, why to go, its history, and hours and entry only where a claim "
        "states them."
    ),
    "food": (
        "Write a card for each dish the ledger has claims about, by its id, with one line on what it "
        "is; then a card for each venue below, by its id: its area, its cuisine in a word or two, its "
        "price as $ to $$$$ where a claim says, and why to go. Don't write about diets: those are "
        "shown from the ledger itself."
    ),
    "stay": (
        "Write a card for each area to stay in the ledger has claims about, by its id: who it suits "
        "in a few words and why to stay there. Then a card for each hotel, by its id, where the "
        "ledger has any: what kind of hotel, its area, its price as $ to $$$$ where a claim says, "
        "why to stay, and what a claim says about booking."
    ),
}


# Said after every card part's ask: what tags, facts and area_id hold, and that a fact no claim
# states is left out rather than guessed.
VISIT_STRUCTURE_ASK = (
    "On every card also give tags: up to three words or short phrases a traveller scans by (what "
    "draws people; for a hotel, what it offers, such as a private beach or breakfast included), only "
    "as the claims say. On every card but an area's, give facts: only facts a claim about that card "
    "states, each with its kind (hours, entry for a ticket or the rules to enter, duration for the "
    "time it takes, best_time, rate for a night's price, meals for what is served when, booking), a "
    "value of a few words, and the id of the one claim that states it; leave facts empty rather than "
    "guess. On every card but an area's, give area_id: the id of the area to stay in that the card "
    "lies in, from the areas listed, or an empty string."
)


_VISIT_EMPTIES: Dict[str, Dict[str, Any]] = {
    "glance": {"glance": []},
    "centre": {"centre": []},
    "places": {"history": [], "places": []},
    "food": {"dishes": [], "venues": [], "hidden": 0},
    "stay": {"areas": [], "stays": []},
}
# The guide's parts, each with the schema its writer answers in, what it is asked and what it is when
# there is nothing to write: the glance, then one part per section a visit can cover.
VISIT_PARTS: Dict[str, Dict[str, Any]] = {
    part: {"schema": _VISIT_SCHEMAS[part], "ask": _VISIT_ASKS[part], "empty": _VISIT_EMPTIES[part]}
    for part in ("glance", *VISIT_SECTIONS)
}
if set(_VISIT_SCHEMAS) != set(VISIT_PARTS) or set(_VISIT_ASKS) != set(VISIT_PARTS) or set(_VISIT_EMPTIES) != set(VISIT_PARTS):
    # A section the brief can pick has to be a part the guide can write, or a mission dies at drafting.
    raise RuntimeError("Every visit section needs a schema, an ask and an empty part.")


def _paragraphs(raw: Any, known: set) -> List[List[Dict[str, Any]]]:
    out = [spans(text, known) for text in raw or [] if isinstance(text, str) and text.strip()]
    return [paragraph for paragraph in out if paragraph]


def write_visit_part(found: Dict[str, Any], part: str, things: Dict[str, Dict[str, Any]]) -> Dict[str, Any]:
    """One part of the guide: the writer's prose, with every card's id, name and facts held to the
    ledger by code."""
    visit = found["visit"] or {}
    known = {claim["id"] for claim in found["ledger"]["claims"]}
    listed, hidden = visit_venues(found, things)
    if part != "food":
        hidden = 0
    section = None if part == "glance" else part
    ledger = _visit_ledger_text(found, things, set(listed), section)
    ask = VISIT_PARTS[part]["ask"]
    if part == "centre":
        ask += " The plan: " + "; ".join((visit.get("plan") or {}).get("centre") or [])
    if part == "food":
        ask += " Venues to write: " + (", ".join(listed) if listed else "none, so write an empty venues list.")
    if part == "places" and not visit.get("day_trips"):
        ask += " Write only places in the town itself."
    if part == "stay" and "hotel" not in (visit.get("stay_kinds") or []):
        ask += " Hotels weren't asked for, so write an empty hotels list."
    area_names = {thing["id"]: thing["name"] for thing in _of_kind(things, "area")}
    if part in ("places", "food", "stay"):
        ask += " " + VISIT_STRUCTURE_ASK
        ask += " Areas to stay in: " + (
            "; ".join(f"{id_} {name}" for id_, name in area_names.items()) if area_names else "none, so leave area_id empty."
        )
    if not ledger:
        return {**VISIT_PARTS[part]["empty"], **({"hidden": hidden} if part == "food" else {})}
    answer = _structured(
        f"visit_{part}", _visit_system(found), f"{ask}\n{CITE_RULE}\n\n{visit_brief_text(found)}",
        ledger, VISIT_PARTS[part]["schema"], 6000,
    )

    def cards(key: str, kind: str, allowed: Optional[set] = None) -> List[Tuple[Dict[str, Any], Dict[str, Any]]]:
        # A card names a thing the researcher recorded, once, in the writer's order; anything else is
        # dropped rather than printed under a name nobody checked.
        seen: set = set()
        out = []
        for raw in answer.get(key) or []:
            if not isinstance(raw, dict):
                continue
            thing = things.get(str(raw.get("id") or "").strip())
            if not thing or thing["id"] in seen or thing["kind"] != kind:
                continue
            if allowed is not None and thing["id"] not in allowed:
                continue
            seen.add(thing["id"])
            out.append((raw, thing))
        return out

    def base(raw: Dict[str, Any], thing: Dict[str, Any]) -> Dict[str, Any]:
        return {
            "id": thing["id"], "name": thing["name"], "unconfirmed": thing["unconfirmed"], "checked_at": thing["checked_at"],
            **visit_structure(raw, thing, set(area_names)),
        }

    if part == "glance":
        return {"glance": _paragraphs(answer.get("glance"), known)}
    if part == "centre":
        sections = []
        for raw in answer.get("sections") or []:
            if isinstance(raw, dict) and _paragraphs(raw.get("paragraphs"), known):
                sections.append({"title": _clip(raw.get("title"), MAX_POINT), "paragraphs": _paragraphs(raw.get("paragraphs"), known)})
        return {"centre": sections}
    if part == "places":
        places = []
        for raw, thing in cards("places", "place"):
            group = "reach" if raw.get("group") == "reach" else "city"
            if group == "reach" and not visit.get("day_trips"):
                continue
            places.append({
                **base(raw, thing), "kind": _clip(raw.get("kind"), MAX_NAME), "area": _clip(raw.get("area"), MAX_NAME),
                "group": group, "travel": _clip(raw.get("travel"), MAX_NAME) if group == "reach" else "",
                "why": _paragraphs(raw.get("why"), known), "history": _paragraphs(raw.get("history"), known),
                "practical": _paragraphs(raw.get("practical"), known),
            })
        return {"history": _paragraphs(answer.get("history"), known), "places": places}
    if part == "food":
        dishes = [
            {"name": thing["name"], "line": _paragraphs(raw.get("line"), known)} for raw, thing in cards("dishes", "dish")
        ]
        venues = [
            {
                **base(raw, thing), "area": _clip(raw.get("area"), MAX_NAME), "cuisine": _clip(raw.get("cuisine"), MAX_NAME),
                "price": _price(raw.get("price")), "why": _paragraphs(raw.get("why"), known), "diets": listed[thing["id"]],
            }
            for raw, thing in cards("venues", "venue", set(listed))
        ]
        return {"dishes": dishes, "venues": venues, "hidden": hidden}
    areas = [
        {**base(raw, thing), "suits": _clip(raw.get("suits"), MAX_NAME), "why": _paragraphs(raw.get("why"), known)}
        for raw, thing in cards("areas", "area")
    ]
    stays = [
        {
            **base(raw, thing), "kind": _clip(raw.get("kind"), MAX_NAME), "area": _clip(raw.get("area"), MAX_NAME),
            "price": _price(raw.get("price")), "why": _paragraphs(raw.get("why"), known),
            "practical": _paragraphs(raw.get("practical"), known),
        }
        for raw, thing in cards("hotels", "hotel")
    ]
    return {"areas": areas, "stays": stays}


def visit_structure(raw: Dict[str, Any], thing: Dict[str, Any], areas: set) -> Dict[str, Any]:
    """A card's tags, facts and area as the writer gave them, held by code: a fact stands only on a
    claim about this very thing, once per kind, and an area only where it names an area the ledger
    holds that isn't the card itself."""
    tags: List[str] = []
    for tag in raw.get("tags") or []:
        tag = _clip(tag, MAX_TAG)
        if tag and tag.lower() not in (t.lower() for t in tags):
            tags.append(tag)
    own = {claim["id"] for claim in thing["claims"]}
    facts: List[Dict[str, str]] = []
    for fact in raw.get("facts") or []:
        if not isinstance(fact, dict):
            continue
        kind, value, claim = fact.get("kind"), _clip(fact.get("value"), MAX_FACT), str(fact.get("claim") or "").strip()
        if kind in VISIT_FACT_KINDS and value and claim in own and all(f["kind"] != kind for f in facts):
            facts.append({"kind": kind, "value": value, "claim": claim})
    out: Dict[str, Any] = {"tags": tags[:MAX_TAGS], "facts": facts}
    area = str(raw.get("area_id") or "").strip()
    if area in areas and area != thing["id"]:
        out["area_id"] = area
    return out


def _price(value: Any) -> str:
    price = _clip(value, 8)
    return price if re.fullmatch(r"\${1,4}", price) else ""


def _empty_visit() -> Dict[str, Any]:
    content: Dict[str, Any] = {}
    for part in VISIT_PARTS.values():
        content.update(part["empty"])
    return {**content, "checked_at": 0}


# Pictures come from Wikimedia Commons, and only a file that names its author and licence is used, so
# every one the guide draws can be credited; a picture of a venue or a hotel is never looked for, since a search by
# name finds another business as readily as this one.
COMMONS_API = "https://commons.wikimedia.org/w/api.php"
# Half a page fetch's allowance: a picture is best effort, and the guide waits on it to be delivered.
PICTURE_TIMEOUT_S = 10
MAX_PICTURES = 16
PICTURE_THREADS = 4
PICTURE_MIMES = ("image/jpeg", "image/png", "image/webp")


def _plain_html(value: Any) -> str:
    text = re.sub(r"<[^>]+>", " ", value if isinstance(value, str) else "")
    return re.sub(r"\s+", " ", html.unescape(text)).strip()


def commons_picture(query: str, alt: str, fetch: Optional[Callable[[str], Optional[bytes]]] = None) -> Optional[Dict[str, str]]:
    """The first picture Commons finds for a search that names its author and licence, or None."""
    params = {
        "action": "query", "format": "json", "generator": "search", "gsrnamespace": "6", "gsrsearch": query,
        "gsrlimit": "5", "prop": "imageinfo", "iiprop": "url|mime|extmetadata", "iiurlwidth": "960",
        "iiextmetadatafilter": "Artist|LicenseShortName",
    }
    raw = (fetch or _commons_get)(f"{COMMONS_API}?{urllib.parse.urlencode(params)}")
    if not raw:
        return None
    try:
        reply = json.loads(raw)
    except ValueError:
        logger.info("gots: Commons answered something that isn't JSON")
        return None
    pages = _dict(_dict(reply).get("query")).get("pages")
    if pages is None:
        return None
    if not isinstance(pages, dict):
        logger.info("gots: Commons answered pages in a shape this plugin doesn't read")
        return None
    pages_in_order = sorted((page for page in pages.values() if isinstance(page, dict)), key=lambda p: p.get("index") or 0)
    for page in pages_in_order:
        infos = page.get("imageinfo")
        info = _dict(infos[0]) if isinstance(infos, list) and infos else {}
        meta = _dict(info.get("extmetadata"))
        url = info.get("thumburl") or info.get("url") or ""
        license_ = _plain_html(_dict(meta.get("LicenseShortName")).get("value"))
        credit = _plain_html(_dict(meta.get("Artist")).get("value"))
        # The licence holder is credited by name, so a file that names no author isn't used.
        if info.get("mime") not in PICTURE_MIMES or not isinstance(url, str) or not url.startswith("https://"):
            continue
        if not license_ or not credit:
            continue
        return {
            "url": url, "alt": _clip(alt, MAX_POINT), "credit": _clip(credit, MAX_NAME),
            "license": _clip(license_, MAX_NAME), "page": _clip(info.get("descriptionurl"), 2000),
        }
    return None


def _dict(value: Any) -> Dict[str, Any]:
    return value if isinstance(value, dict) else {}


def _commons_get(url: str) -> Optional[bytes]:
    got = _download(url, accept="application/json", timeout=PICTURE_TIMEOUT_S)
    return got[0] if got else None


def add_pictures(found: Dict[str, Any], content: Dict[str, Any],
                 fetch: Optional[Callable[[str], Optional[bytes]]] = None) -> int:
    """A cover, and a picture on each place, dish and area that Commons has one for, set on the cards
    in place; answers how many were kept. Best effort: a picture not found leaves the card as text."""
    place = (found["visit"] or {}).get("place") or {}
    town = " ".join(part for part in (place.get("name"), place.get("country")) if part)
    kinds: List[List[Tuple[Dict[str, Any], str, str, str]]] = [
        [(p, "image", f"{p['name']} {place.get('name', '')}", p["name"]) for p in content.get("places") or []],
        [(d, "image", f"{d['name']} food", d["name"]) for d in content.get("dishes") or []],
        [(a, "image", f"{a['name']} {place.get('name', '')}", a["name"]) for a in content.get("areas") or []],
    ]
    # The cover, then a place, a dish and an area in turn, so the cap leaves no kind without one.
    asks: List[Tuple[Dict[str, Any], str, str, str]] = [(content, "cover", town, place.get("name", ""))]
    for index in range(max((len(kind) for kind in kinds), default=0)):
        asks += [kind[index] for kind in kinds if index < len(kind)]
    asks = [ask for ask in asks if not ask[0].get(ask[1])][:MAX_PICTURES]
    with concurrent.futures.ThreadPoolExecutor(max_workers=PICTURE_THREADS) as pool:
        pictures = list(pool.map(lambda ask: commons_picture(ask[2], ask[3], fetch), asks))
    kept = 0
    for (target, key, _query, _alt), picture in zip(asks, pictures):
        if picture:
            target[key] = picture
            kept += 1
    return kept


# Map points come from OpenStreetMap's Nominatim (https://operations.osmfoundation.org/policies/nominatim/),
# whose policy grants lookups an end user triggers: a part's points are looked up only when the
# reader opens that part (`locate`), at one request a second, from a User-Agent that names the app,
# each answer kept on the cards and cached, so a part is looked up once. The policy also asks that
# the service can be switched off at its request without a software update: hermesgots.dev serves
# that switch (GEOCODER_SWITCH_URL). A host can point the lookup at a Nominatim of its own, or switch
# it off, with GOTS_GEOCODER ("off", or the service's https base address).
NOMINATIM_URL = "https://nominatim.openstreetmap.org"
GEOCODER_SWITCH_URL = "https://hermesgots.dev/geocoder.json"
SWITCH_TTL_S = 3600
GEOCODE_TIMEOUT_S = 8
# The public service's own rule; a host's own Nominatim answers as fast as it likes.
GEOCODE_GAP_S = 1.1
MAX_MAP_POINTS = 30
# How far from the town a point may stand before it is taken for another place of the same name: a
# town's own things within 60 km, a day trip within the three hours' travel a visit allows.
NEAR_KM = 60
REACH_KM = 300
MAX_GEOCODED = 2000
_geocoded: "OrderedDict[Tuple[str, str], Optional[Tuple[float, float]]]" = OrderedDict()
_geocoded_lock = threading.Lock()
# The public service's next free send slot, claimed under the lock and slept for outside it, so one
# slow lookup never holds another profile's guide.
_slot_lock = threading.Lock()
_next_slot = 0.0


def _geocoder() -> Optional[str]:
    """The lookup's base address, or None where the host or the project switched it off, or the host
    named one it can't use."""
    try:
        from agent.credential_pool import get_env_prefer_dotenv
    except ImportError:
        # An older Hermes with no profile helper: the host can't have set the switch.
        value = ""
    else:
        value = (get_env_prefer_dotenv("GOTS_GEOCODER") or "").strip()
    if not value:
        return NOMINATIM_URL if _public_allowed() else None
    if value.lower() in ("off", "none", "0", "false"):
        return None
    if value.startswith("https://"):
        return value.rstrip("/")
    # A host that named its own service never meant its lookups to go to someone else's.
    logger.warning("gots: GOTS_GEOCODER must be off or an https:// address, so map points are off")
    return None


_switch_lock = threading.Lock()
_switch: Dict[str, Any] = {"at": None, "on": True}


def _public_allowed(fetch: Optional[Callable[[str], Optional[bytes]]] = None) -> bool:
    """Whether the project's switch lets hosts use the public service, read at most once an hour. An
    answer that can't be read keeps the last one (on before any), so a site outage isn't an off."""
    now = time.monotonic()
    with _switch_lock:
        if _switch["at"] is not None and now - _switch["at"] < SWITCH_TTL_S:
            return bool(_switch["on"])
        _switch["at"] = now
    if fetch:
        raw = fetch(GEOCODER_SWITCH_URL)
    else:
        got = _download(GEOCODER_SWITCH_URL, accept="application/json", timeout=GEOCODE_TIMEOUT_S)
        raw = got[0] if got else None
    try:
        answer = json.loads(raw) if raw else None
    except ValueError:
        answer = None
    with _switch_lock:
        if isinstance(answer, dict) and isinstance(answer.get("nominatim"), bool):
            _switch["on"] = answer["nominatim"]
        return bool(_switch["on"])


def _nominatim_get(url: str) -> Optional[bytes]:
    global _next_slot
    if url.startswith(NOMINATIM_URL + "/"):
        with _slot_lock:
            now = time.monotonic()
            slot = max(now, _next_slot)
            _next_slot = slot + GEOCODE_GAP_S
        if slot > now:
            time.sleep(slot - now)
    got = _download(url, accept="application/json", timeout=GEOCODE_TIMEOUT_S)
    return got[0] if got else None


def geocode(query: str, base: str, fetch: Optional[Callable[[str], Optional[bytes]]] = None) -> Optional[Tuple[float, float]]:
    """The first point the service finds for a search, or None. An answer the service gave, a point
    or none, is kept per service; a failed request or a reply this plugin can't read is not, so a
    later guide asks again."""
    key = (base, query)
    with _geocoded_lock:
        if key in _geocoded:
            _geocoded.move_to_end(key)
            return _geocoded[key]
    params = {"q": query, "format": "jsonv2", "limit": "1"}
    raw = (fetch or _nominatim_get)(f"{base}/search?{urllib.parse.urlencode(params)}")
    try:
        hits = json.loads(raw) if raw else None
    except ValueError:
        hits = None
    if not isinstance(hits, list):
        if raw:
            logger.info("gots: the geocoder answered something this plugin doesn't read")
        return None
    point: Optional[Tuple[float, float]] = None
    try:
        if hits and isinstance(hits[0], dict):
            lat, lng = float(hits[0]["lat"]), float(hits[0]["lon"])
            if -90 <= lat <= 90 and -180 <= lng <= 180:
                point = (round(lat, 5), round(lng, 5))
    except (ValueError, KeyError, TypeError):
        logger.info("gots: the geocoder answered a hit this plugin doesn't read")
        return None
    with _geocoded_lock:
        _geocoded[key] = point
        while len(_geocoded) > MAX_GEOCODED:
            _geocoded.popitem(last=False)
    return point


def _km(a: Tuple[float, float], b: Tuple[float, float]) -> float:
    lat1, lng1, lat2, lng2 = map(math.radians, (*a, *b))
    h = math.sin((lat2 - lat1) / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin((lng2 - lng1) / 2) ** 2
    return 6371 * 2 * math.asin(math.sqrt(h))


# Each part of the guide a reader can open, and the cards its map draws. Areas are drawn as a strip
# of their own, never on a map, so they aren't looked up.
LOCATED_PARTS = {"places": ("places",), "food": ("venues",), "stay": ("stays",)}


def add_points(found: Dict[str, Any], content: Dict[str, Any], keys: Tuple[str, ...],
               fetch: Optional[Callable[[str], Optional[bytes]]] = None) -> Optional[int]:
    """A map point on each card under `keys` the service finds near the town, set on the cards in
    place; answers how many were kept, or None where it didn't look: the lookup is off, or the town
    can't be found. Best effort, like the pictures: a card with no point is drawn off the map."""
    base = _geocoder()
    if not base:
        return None
    place = (found["visit"] or {}).get("place") or {}
    town_words = ", ".join(part for part in (place.get("name"), place.get("region"), place.get("country")) if part)
    town = geocode(town_words, base, fetch) if town_words else None
    if not town:
        return None
    where = ", ".join(part for part in (place.get("name"), place.get("country")) if part)
    # A kind at a time in turn, so the cap leaves none of them without points.
    kinds = [[card for card in content.get(key) or [] if not card.get("point")] for key in keys]
    cards: List[Dict[str, Any]] = []
    for index in range(max((len(kind) for kind in kinds), default=0)):
        cards += [kind[index] for kind in kinds if index < len(kind)]
    kept = 0
    for card in cards[:MAX_MAP_POINTS]:
        area = card.get("area") if card.get("area") and card.get("group") != "reach" else ""
        query = ", ".join(part for part in (card.get("name"), area, where) if part)
        point = geocode(query, base, fetch)
        if point is None and area:
            point = geocode(", ".join(part for part in (card.get("name"), where) if part), base, fetch)
        if point is None or _namesake(town, point, card):
            continue
        card["point"] = {"lat": point[0], "lng": point[1]}
        kept += 1
    return kept


def _namesake(town: Tuple[float, float], point: Tuple[float, float], card: Dict[str, Any]) -> bool:
    """Whether a point is too far from the town to be this card: another place of the same name."""
    return _km(town, point) > (REACH_KM if card.get("group") == "reach" else NEAR_KM)


_locating_guard = threading.Lock()
_locating: Dict[Tuple[str, str], threading.Lock] = {}


def locate(path: Path, mission_id: str, part: Any, profile: Optional[str] = None) -> Dict[str, Any]:
    """The reader opened a part of a delivered guide: its points are looked up on a thread of their
    own, once. The mission comes back at once; the points land as a later write of the guide."""
    found = _need(path, mission_id, ("delivered",))
    if found["type"] != "visit":
        raise ResearchError("Only a visit guide has a map.")
    if part not in LOCATED_PARTS:
        raise ResearchError("Pick a part of the guide.")
    content = found["outputs"].get(VISIT_FORMAT) or {}
    if part not in (content.get("located") or []):
        threading.Thread(
            target=_locate_quietly, args=(path, mission_id, part, profile),
            name=f"gots-locate-{mission_id}", daemon=True,
        ).start()
    return found


def _locate_quietly(path: Path, mission_id: str, part: str, profile: Optional[str]) -> None:
    try:
        with _scope(profile):
            _locate(path, mission_id, part)
    except Exception:  # noqa: BLE001 - best effort: a guide with no points draws without a map
        logger.warning("gots: looking up the map of %s failed", mission_id, exc_info=True)


def _locate(path: Path, mission_id: str, part: str) -> None:
    """One part's points, read and written under the mission's own lock so two parts opened together
    don't write over each other's guide; another mission's lookup never waits on it."""
    with _locating_guard:
        lock = _locating.setdefault((str(path), mission_id), threading.Lock())
    with lock:
        found = mission(path, mission_id)
        if found is None:
            return
        content = dict(found["outputs"].get(VISIT_FORMAT) or {})
        located = list(content.get("located") or [])
        if part in located:
            return
        if add_points(found, content, LOCATED_PARTS[part]) is None:
            return
        content["located"] = [*located, part]
        _save_output(path, mission_id, VISIT_FORMAT, content)
    events.note("research", mission_id, path, True)


def _draft_visit(path: Path, found: Dict[str, Any]) -> None:
    """The guide a part at a time, picking up after the parts already saved; then its pictures."""
    mission_id = found["id"]
    content = dict(found["outputs"].get(VISIT_FORMAT) or _empty_visit())
    if found["stage"] == "drafting":
        things = visit_things(found)
        parts = ["glance", *((found["visit"] or {}).get("covers") or [])]
        for index in range(found["written"], len(parts)):
            content.update(write_visit_part(found, parts[index], things))
            content["checked_at"] = _now()
            _save_output(path, mission_id, VISIT_FORMAT, content)
            _update(path, mission_id, written=index + 1)
        _update(path, mission_id, stage="reviewing")
    # Whether the pictures were looked up is the mission's own state, never the guide's: a lookup that
    # kept nothing leaves it unset, so a later run looks again.
    if not (found.get("pending") or {}).get("pictured"):
        if add_pictures(found, content):
            _save_output(path, mission_id, VISIT_FORMAT, content)
            _update(path, mission_id, pending={"pictured": True})
    found["outputs"] = {**found["outputs"], VISIT_FORMAT: content}
    found["formats"] = [VISIT_FORMAT]
    if not found["revisions"]:
        _revision(path, found, "first")
    _update(path, mission_id, stage="delivered", formats=[VISIT_FORMAT], pending=None)
    _tell(path, "research_done", mission_id, found["title"])


@dataclass(frozen=True)
class Lane:
    """One researcher of a mission: its session (named by the lane), what it is told and what it is
    asked. Its run, and how that run ended, are kept per lane by the store and the watcher."""

    name: str
    instructions: str
    prompt: Callable[[Dict[str, Any]], str]


@dataclass(frozen=True)
class MissionType:
    """What one type of mission does at each step the shared paths take. A refusal is the
    sentence a delivered mission of the type is refused with, or None where the type allows it."""

    default_format: str
    read_brief: Callable[[Path, Dict[str, Any]], None]
    confirm_brief: Callable[[Path, str, Dict[str, Any]], Dict[str, Any]]
    brief_text: Callable[[Dict[str, Any]], str]
    approve_scope: Callable[[Path, Dict[str, Any], Dict[str, Any]], Dict[str, Any]]
    # Whether the Scope Gate's outline comes from a model call, which a retry there runs again.
    outline_call: bool
    lanes: Tuple[Lane, ...]
    # What a claim bears on (an option and criterion, or a part and stance), checked against the
    # mission, as the claim's columns.
    bearing: Callable[[Any, Dict[str, Any]], Dict[str, Optional[str]]]
    min_claims: Callable[[Dict[str, Any]], int]
    draft: Callable[[Path, Dict[str, Any]], None]
    derived_fields: Callable[[Dict[str, Any]], Dict[str, Any]]
    # Whether a lane that stopped short fails the reading whatever was recorded: a verdict read in
    # one direction is the bias the lanes are there to remove.
    every_lane_completes: bool = False
    keeps_searches: bool = False
    # A reading the plugin does itself, as code, in place of a researcher's run: a type that has
    # one has no lanes, and nothing of it is posted to Hermes.
    read: Optional[Callable[[Path, Dict[str, Any]], None]] = None
    formats_refused: Optional[str] = None
    followup_refused: Optional[str] = None
    rewrite_refused: Optional[str] = None
    # The kinds of source its Scope Gate offers, and the one a claim naming none is filed under.
    kinds: Tuple[str, ...] = SOURCE_KINDS
    fallback_kind: str = "articles"
    # The Scope Gate's proposal, where it is the type's own rather than a guide's outline.
    plan: Optional[Callable[[Path, Dict[str, Any]], None]] = None
    # How many claims its ledger holds.
    max_claims: int = MAX_CLAIMS


# What a delivered mission of a type other than Learn & understand is refused.
FOLLOWUP_LEARN_ONLY = "Questions can only be added to a Learn & understand mission so far."
REWRITE_LEARN_ONLY = "Only a Learn & understand mission can be rewritten with another model."

MISSION_TYPES: Dict[str, MissionType] = {
    "learn": MissionType(
        default_format="guide",
        read_brief=_learn_brief,
        confirm_brief=_confirm_learn_brief,
        brief_text=_learn_brief_text,
        approve_scope=_approve_learn_scope,
        outline_call=True,
        lanes=(Lane(ONE_LANE, RESEARCHER_INSTRUCTIONS, _learn_prompt),),
        bearing=_no_bearing,
        min_claims=lambda found: MIN_CLAIMS,
        draft=_draft_learn,
        derived_fields=lambda found: {},
    ),
    "compare": MissionType(
        default_format=COMPARE_FORMAT,
        read_brief=_compare_brief,
        confirm_brief=_confirm_compare_brief,
        brief_text=_compare_brief_text,
        approve_scope=_approve_compare_scope,
        outline_call=False,
        lanes=(Lane(ONE_LANE, COMPARE_RESEARCHER_INSTRUCTIONS, _compare_prompt),),
        bearing=_compare_bearing,
        min_claims=lambda found: max(MIN_CLAIMS, 2 * len(found["options"])),
        draft=_draft_compare,
        derived_fields=lambda found: {
            "decision": decide(found["options"], found["criteria"], found["outputs"].get(COMPARE_FORMAT))
        },
        formats_refused="A comparison has one format, the memo.",
        followup_refused=FOLLOWUP_LEARN_ONLY,
        rewrite_refused=REWRITE_LEARN_ONLY,
    ),
    "verify": MissionType(
        default_format=VERIFY_FORMAT,
        read_brief=_verify_brief,
        confirm_brief=_confirm_verify_brief,
        brief_text=lambda row: f"Claim: {row['restatement']}\n"
        + "".join(f"Part {p['id']}: {p['text']}\n" for p in row["parts"]),
        approve_scope=_approve_verify_scope,
        outline_call=False,
        lanes=(
            Lane("for", VERIFY_FOR_INSTRUCTIONS, _verify_prompt),
            Lane("against", VERIFY_AGAINST_INSTRUCTIONS, _verify_prompt),
        ),
        bearing=_verify_bearing,
        # One claim is something to judge; none is the empty reading.
        min_claims=lambda found: 1,
        draft=_draft_verify,
        # The verdict as it was worked out at delivery, never again on a read.
        derived_fields=lambda found: {"verdict": (found["outputs"].get(VERIFY_FORMAT) or {}).get("verdict")},
        every_lane_completes=True,
        keeps_searches=True,
        formats_refused="A verification has one format, the verdict.",
        followup_refused=FOLLOWUP_LEARN_ONLY,
        rewrite_refused=REWRITE_LEARN_ONLY,
    ),
    "literature": MissionType(
        default_format=LITERATURE_FORMAT,
        read_brief=_literature_brief,
        confirm_brief=_confirm_literature_brief,
        brief_text=_literature_brief_text,
        approve_scope=_approve_literature_scope,
        outline_call=False,
        lanes=(),
        bearing=_no_bearing,
        min_claims=lambda found: MIN_PAPERS,
        draft=_draft_literature,
        derived_fields=lambda found: {},
        read=_read_literature,
        formats_refused="A literature review has one format, the review.",
        followup_refused=FOLLOWUP_LEARN_ONLY,
        rewrite_refused=REWRITE_LEARN_ONLY,
    ),
    "visit": MissionType(
        default_format=VISIT_FORMAT,
        read_brief=_visit_brief,
        confirm_brief=_confirm_visit_brief,
        brief_text=visit_brief_text,
        approve_scope=_approve_visit_scope,
        outline_call=True,
        lanes=(Lane(ONE_LANE, VISIT_RESEARCHER_INSTRUCTIONS, _visit_prompt),),
        bearing=_visit_bearing,
        # A claim a point at least: three claims across a four-section plan is a stalled run.
        min_claims=lambda found: max(MIN_CLAIMS, _plan_points(found.get("visit") or {})),
        draft=_draft_visit,
        derived_fields=lambda found: {},
        formats_refused="A visit has one format, the guide to the place.",
        followup_refused=FOLLOWUP_LEARN_ONLY,
        rewrite_refused=REWRITE_LEARN_ONLY,
        kinds=VISIT_KINDS,
        fallback_kind="guides",
        plan=_visit_plan,
        max_claims=VISIT_MAX_CLAIMS,
    ),
}


def reads_itself(found: Any) -> bool:
    """Whether the mission's reading is the plugin's own loop rather than a researcher's run."""
    return type_of(found).read is not None


def type_of(found: Any) -> MissionType:
    return MISSION_TYPES[found["type"]]


def lanes(found: Any) -> Tuple[Lane, ...]:
    return type_of(found).lanes


def _refuse(reason: Optional[str]) -> None:
    if reason:
        raise ResearchError(reason)


def _make(path: Path, found: Dict[str, Any]) -> None:
    fmt = found["making"]
    _write(path, found, fmt, False)
    _update(path, found["id"], making=None, formats=[*found["formats"], fmt])


# --- background work ---------------------------------------------------------------------------

_lock = threading.Lock()
_running: set = set()
# Missions whose researcher is running: database, profile and when the watch began.
_watched: Dict[Tuple[str, str], Tuple[Path, Optional[str], float]] = {}
# Runs seen going, so one Hermes no longer lists has ended rather than not started yet.
_seen: set = set()
_resumed: set = set()
# How long a run may be missing from Hermes's statuses before it counts as gone (a restart).
UNSEEN_GRACE_S = 60.0


def _scope(profile: Optional[str]):
    enter = getattr(adapter, "_profile_scope", None)
    if not callable(enter):
        return contextlib.nullcontext()
    try:
        return enter(profile)
    except Exception:
        logger.debug("gots: couldn't enter profile %s", profile, exc_info=True)
        return contextlib.nullcontext()


def _job(path: Path, mission_id: str) -> None:
    found = mission(path, mission_id)
    if found is None or found["error"]:
        return
    if found["busy"] == "brief":
        _brief(path, found)
    elif found["busy"] == "outline":
        _outline(path, found)
    elif found["stage"] == "reading":
        read = type_of(found).read
        if read is not None:
            read(path, found)
    elif found["stage"] in ("drafting", "reviewing"):
        _draft(path, found)
    elif found["stage"] == "delivered" and found["making"]:
        _make(path, found)


def _tell(path: Path, kind: str, mission_id: str, title: Optional[str] = None) -> None:
    """A push for a mission that needs the user, is ready or failed, so it doesn't wait unseen
    until the app is opened. Best effort, like every push."""
    if title is None:
        found = mission(path, mission_id)
        title = found["title"] if found else None
    push.notify(kind, mission_id, path, title=title)


def spawn(path: Path, mission_id: str, profile: Optional[str] = None) -> None:
    """Does the mission's next step on a thread of its own, once at a time."""
    key = (str(path), mission_id)
    with _lock:
        if key in _running:
            return
        _running.add(key)

    def go() -> None:
        try:
            with _scope(profile):
                _job(path, mission_id)
        except ResearchError as error:
            _fail(path, mission_id, str(error))
        except Exception as error:
            logger.warning("gots: research mission %s failed", mission_id, exc_info=True)
            _fail(path, mission_id, f"Something went wrong: {error}")
        finally:
            with _lock:
                _running.discard(key)

    threading.Thread(target=go, name=f"gots-research-{mission_id}", daemon=True).start()


def _fail(path: Path, mission_id: str, message: str) -> None:
    try:
        if mission(path, mission_id) is not None:
            _update(path, mission_id, busy=None, error=message)
            _tell(path, "research_failed", mission_id)
    except Exception:
        logger.debug("gots: couldn't record the failure of %s", mission_id, exc_info=True)


def watch(path: Path, mission_id: str, profile: Optional[str]) -> None:
    with _lock:
        _watched[(str(path), mission_id)] = (path, profile, time.monotonic())


def _forget(path: Path, mission_id: str) -> None:
    with _lock:
        _watched.pop((str(path), mission_id), None)


def resume(path: Path) -> None:
    """Picks up a database's missions after a restart: their step again, their researcher watched.
    Once per database, since a /p/<profile> bot's home is only seen when it's asked."""
    with _lock:
        if str(path) in _resumed:
            return
        _resumed.add(str(path))
    for found in missions(path):
        if found["error"]:
            continue
        profile = profile_of(path, found["id"])
        if found["stage"] == "reading" and reads_itself(found):
            spawn(path, found["id"], profile)
        elif found["stage"] == "reading":
            watch(path, found["id"], profile)
        elif found["busy"] or found["stage"] in ("drafting", "reviewing") or found["making"]:
            spawn(path, found["id"], profile)


def _run_status(run_id: Optional[str]) -> Optional[str]:
    statuses = getattr(adapter, "_run_statuses", None)
    if not run_id or not isinstance(statuses, dict):
        return None
    status = statuses.get(run_id)
    if not isinstance(status, dict):
        status = next(
            (s for s in list(statuses.values()) if isinstance(s, dict) and s.get("run_id") == run_id), None
        )
    return status.get("status") if isinstance(status, dict) else None


def _record_researcher(path: Path, found: Dict[str, Any]) -> None:
    """Notes the model the researcher ran on, from its lanes' Hermes sessions once they stopped
    (the first lane whose session names one). Best effort: a session the store can't be read for
    leaves the mission without one."""
    mission_id = found["id"]
    state = home_of(path) / "state.db"
    if not state.exists():
        return
    row = None
    try:
        # Read-only, so a lookup can never lock the gateway out of its own store.
        with sqlite3.connect(f"{state.as_uri()}?mode=ro", uri=True, timeout=2) as conn:
            columns = {row[1] for row in conn.execute("PRAGMA table_info(sessions)")}
            if "model" not in columns:
                return
            provider = "billing_provider" if "billing_provider" in columns else "NULL"
            for lane in lanes(found):
                row = conn.execute(
                    f"SELECT model, {provider} FROM sessions WHERE id = ?",
                    (session_of(mission_id, lane.name),),
                ).fetchone()
                if row and row[0]:
                    break
    except sqlite3.Error:
        logger.debug("gots: couldn't read mission %s's researcher", mission_id, exc_info=True)
        return
    if row and row[0]:
        _update(path, mission_id, researcher={"provider": row[1] or "", "model": row[0]})


def finished_reading(path: Path, mission_id: str, status: Optional[str]) -> bool:
    """Moves a mission whose researcher stopped on to drafting, or fails it when it found too
    little. False while the researcher is still going."""
    if status in ACTIVE:
        return False
    found = mission(path, mission_id)
    if found is None or found["stage"] != "reading" or found["error"]:
        return True
    rounds = found["followups"]
    if rounds:
        enough = found["claims"] > (rounds[-1].get("claims") or 0)
    else:
        enough = found["claims"] >= type_of(found).min_claims(found)
    stopped = status in INCOMPLETE_ENDS
    if not enough or (stopped and type_of(found).every_lane_completes):
        if stopped:
            reason = "The researcher stopped before recording enough sources."
        elif rounds:
            reason = "The researcher found nothing new on those questions."
        else:
            reason = "The researcher found too few sources to write from. Check that web search works on the host."
        _update(path, mission_id, error=reason)
        _tell(path, "research_failed", mission_id, found["title"])
        return True
    _record_researcher(path, found)
    # A follow-up round's write-up stays on show until drafting starts it again.
    _update(path, mission_id, stage="drafting", **({} if found["pending"] else {"written": 0}))
    return True


def _check_watched() -> List[Tuple[Path, str, Optional[str]]]:
    with _lock:
        watched = list(_watched.items())
    moved = []
    for (_key, mission_id), (path, profile, since) in watched:
        found = mission(path, mission_id)
        if found is None or found["stage"] != "reading" or found["error"] or reads_itself(found):
            _forget(path, mission_id)
            continue
        runs = runs_of(path, mission_id)
        if any(lane.name not in runs for lane in lanes(found)):
            # Still being started.
            continue
        statuses = {run_id: _run_status(run_id) for run_id in runs.values()}
        _note_ends(
            path,
            mission_id,
            {lane: statuses[run_id] for lane, run_id in runs.items() if statuses[run_id] not in ACTIVE and statuses[run_id]},
        )
        for run_id, status in statuses.items():
            if status in ACTIVE:
                _seen.add(run_id)
        unseen = any(status is None and run_id not in _seen for run_id, status in statuses.items())
        if unseen and time.monotonic() - since < UNSEEN_GRACE_S:
            continue
        # Past here a run Hermes doesn't list is gone: forgotten an hour after it ended, or lost in a
        # restart. A lane whose end was recorded keeps it; one with none was interrupted. Only a type
        # whose every lane must complete reads it so; the others move on as they always have.
        gone = {lane for lane, run_id in runs.items() if statuses[run_id] is None}
        _note_ends(path, mission_id, {lane: "interrupted" for lane in gone})
        if gone and type_of(found).every_lane_completes:
            ends = ends_of(path, mission_id)
            statuses.update({runs[lane]: ends.get(lane) or "interrupted" for lane in gone})
        if finished_reading(path, mission_id, _reading_status(list(statuses.values()))):
            _forget(path, mission_id)
            _seen.difference_update(runs.values())
            moved.append((path, mission_id, profile))
    return moved


def _reading_status(statuses: List[Optional[str]]) -> Optional[str]:
    """How a reading went, from how each lane's run went: going while any lane's run is, and
    stopped short where any lane's stopped short."""
    for status in statuses:
        if status in ACTIVE:
            return status
    for status in statuses:
        if status in INCOMPLETE_ENDS:
            return status
    return statuses[0] if statuses else None


async def run(homes: List[Path]) -> None:
    """Watches each mission's researcher, and writes up once it stops, for as long as the server runs.

    A restart picks up every served profile's missions here, rather than when the app first asks
    after one (ADR 0341): a mission is meant to finish with the app closed.
    """
    import asyncio

    from .store import db_path

    for home in homes:
        try:
            await asyncio.to_thread(resume, db_path(home))
        except Exception:
            logger.debug("gots: couldn't resume research missions in %s", home, exc_info=True)
    while True:
        await asyncio.sleep(MONITOR_SECONDS)
        try:
            moved = await asyncio.to_thread(_check_watched)
        except Exception:
            logger.debug("gots: watching research missions failed", exc_info=True)
            continue
        for path, mission_id, profile in moved:
            spawn(path, mission_id, profile)
