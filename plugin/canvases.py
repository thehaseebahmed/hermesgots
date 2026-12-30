"""A canvas: one HTML document a bot writes, the versions it was written as, and the checks a write
has to pass before it becomes one (ADR 0113).

The host owns everything a canvas is. Its record lives in ``canvases`` (title, the session it is
is edited in, the chat that session belongs to, its current version, its placement and the picture
its tile draws — a write may name one, which is what the list shows in place of the canvas's mark)
and every
write is a row of ``canvas_versions``, the newest ``KEEP_VERSIONS`` kept. A canvas is changed only
from its own session: ``canvas_write``, ``canvas_edit`` and ``canvas_read`` are equipped there and
nowhere else, and the canvas is found from a run's session by walking the chat's compression lineage
(``sessions.chat_session``), so a chat that has been compacted still reaches its canvas.
``canvas_list``, ``canvas_data_read`` and ``canvas_data_write`` reach every session — a session
with no canvas of its own is exactly who has to look one up, and a chat that wants a canvas's data
shouldn't have to become that canvas's session — while ``canvas_write``, ``canvas_edit`` and
``canvas_read`` are equipped in the canvas's own session and nowhere else. ``canvas_memory`` and
``canvas_plan`` are a build's alone: the requirements and decisions a build remembers are the
canvas's own file in its folder, which every build's seed reads, and the plan a build files is what
opens its draft — nothing is written to it before a plan is filed, and a plan that waits holds it
closed until the reader approves (ADR 0170, builds.py). The two data tools name
a canvas by its title or its id (``resolve``), and all three answer ``names``, never a record's
picture.

The user's own decisions about a canvas — its name, whether it is pinned to the sidebar and whether
it is archived out of the list — are the host's record too (``update``), so every device draws the same
list and a name written there renames the chat with it. A canvas the user deletes is gone whole
(``delete``): its versions, data and grants, the folder it was made with, its chat as a tombstone,
and the Hermes session it was made in.

A version is the whole document. A small change is a list of find-and-replace pairs applied as one
version (``edit``), a restore copies a kept version forward as the next one and undo restores the
version before (ADR 0177), so nothing is deleted but by age, and a read answers the version the
pointer names — so the agent always edits what the user is looking at.

The scan is hygiene, not the defence — the sandbox the page is drawn in is (ADR 0114). It refuses a
write whole, naming why: past ``MAX_BYTES``, holding what looks like a secret, not a complete
document, reaching outside itself for anything it loads, or asking for a library this host doesn't
carry — the last one naming the library and every name it would have answered.

A canvas also keeps data of its own: JSON documents in collections (``data``, ``put_doc``,
``remove_doc``, ``data_catalogue``, ``data_page``), written by the page through the host's call
route and by the agent through ``canvas_data_read`` and ``canvas_data_write``. The data is the
canvas's, not a version's — a write or an undo never touches it — so a page keeps its state through
a version the user walks back. It is read a page at a time, a collection at a time, which is what
lets the whole of it be capped at ``DATA_BYTES`` with one document at ``DOC_MAX_BYTES``; the
whole-array read an app from before the paged route makes survives, bounded to
``LEGACY_DATA_BYTES``.

A page calls a tool on the host only when the version it is drawn from declared that tool, and only
once the user has answered for it: ``may_call`` reads the version's list and the canvas's own grant
row, and answers one of the verdicts ``page_calls`` names. The grant is the canvas's rather than a
version's — a page written again is no reason to ask again — while the version's list is what
decides what its page may call, so a tool the newest version stopped declaring is refused before
anybody is asked (ADR 0114).
"""

from __future__ import annotations

import contextvars
import json
import logging
import re
import shutil
import sqlite3
import time
import uuid
from contextlib import contextmanager
from pathlib import Path
from typing import Any, Callable, Dict, Iterator, List, NamedTuple, Optional, Tuple, TypedDict

from . import (
    canvas_docs,
    chats,
    cleanup,
    events,
    mcp,
    mcp_call,
    outbox,
    page_calls,
    process,
    new_chats,
    sessions,
    tools_common,
)
from .store import connect, data_dir, home_of

logger = logging.getLogger(__name__)

# A document a phone has to hold in memory and draw; the cap is the whole write or nothing.
MAX_BYTES = 256 * 1024
KEEP_VERSIONS = 20
# What `info` advertises for a kept version's preview and restore (``version_of``, ``restore``).
VERSIONS_FEATURE = "canvas_versions"
COMMIT_COLUMNS = ("canvas_id", "version", "html", "at")
# How much of a prompt becomes a canvas's title — and so its chat's.
TITLE_CHARS = 60
# The whole of a canvas's data. The cap is the canvas's rather than one document's: a page reads its
# collection a page at a time, so the whole of a canvas no longer rides every open, and 5000
# bookmarks at about 320 B a row are 1.6 MB of a 64 MB cap.
DATA_BYTES = 64 * 1024 * 1024
# What one write may store, and no more: a document is what one page draws, and a page is already
# capped at ``MAX_BYTES`` — the same 256 KB, kept as its own number because it is its own rule.
DOC_MAX_BYTES = 256 * 1024
# What a device from before the paged read is handed as one array: the whole of a canvas's data as it
# used to be capped, since an app from before this change can only hold that much anyway.
LEGACY_DATA_BYTES = 1024 * 1024
# What one agent answer may carry. `canvas_data_read` is the tool a model reads a canvas's data with,
# and a canvas is capped at DATA_BYTES now — so an unbounded whole-array read is a tool result of up to
# 64 MB. One answer is bounded to what a whole canvas could hold before this change, so no read that
# worked then is refused now, and a read past it is refused in words naming the read that does answer:
# one collection, or a page of one.
READ_MAX_BYTES = LEGACY_DATA_BYTES
# What one document weighs beside its content: the keys, the clock and the punctuation a read of the
# data carries for it. One number, in the module that reads the row — the cap, a catalogue's bytes
# and the bound a whole-array read is cut at are the same measure.
DOC_BYTES = canvas_docs.DOC_BYTES
# A collection and a document id are names the page sends, so they stay short and readable: what a
# key and a URL can carry without becoming a page of their own.
NAME_CHARS = 64
# A version's declared tools are the options sheet's rows: every one is a switch, so a version that
# declared thousands would be a list nobody could read and a dialog nobody could answer.
TOOLS_MAX = 50
FOLDER = "canvas"
FILE_BYTES = 256 * 1024
FILE_NAME_CHARS = 64
FOLDER_BYTES = 4 * 1024 * 1024
# The two files a build keeps in a canvas's folder (ADR 0170, builds.py): the page it is writing and
# the requirements and decisions the canvas keeps. Both names are the store's, so a write of either
# goes through the same cap and the same delete.
DRAFT = "draft.html"
MEMORY = "memory.md"
# The tests a build's plan filed, kept in the folder as the check runner reads them (step 10): one
# JSON list of named scripts, written whole by the plan tool like the memory is.
TESTS = "tests.json"
# A widget's optional HTML document, versioned beside the canvas's main page and drawn by the device
# that shows it (ADR 0317). The viewports are what a build's check draws it at.
WIDGET_MAX_BYTES = 128 * 1024
WIDGET_SIZES = ("2x2", "4x2", "4x4")
WIDGET_VIEWPORTS = {
    "2x2": (170, 170),
    "4x2": (356, 170),
    "4x4": (356, 356),
}
WIDGET_DEFAULT_SIZE = "4x2"
WIDGET_DEFAULT_REFRESH_MINUTES = 30
WIDGET_MIN_REFRESH_MINUTES = 15
WIDGET_MAX_REFRESH_MINUTES = 1440
WIDGET_DRAFT = "widget-draft.html"
WIDGET_META_DRAFT = "widget-meta.json"
_UNSET = object()
CARRY = _UNSET
# A start's files are one queued turn's attachments, and the queue keeps `outbox.MAX_FILES` of
# them; a longer list is refused rather than trimmed without a word.

# A chat id a start may name. Its session is `gots-<chat id>`, and the upload route saves a file
# under a session id of the app's own shape — up to 128 letters, digits, dots, dashes and
# underscores — so this leaves room for the prefix inside that length. Dots are out: a session is a
# folder, and `.` and `..` are not names in one.
CHAT_ID = re.compile(r"[A-Za-z0-9_-]{1,120}")
# A tool's name rides a stored grant, an option row and a dialog's title, so it stays a name.
TOOL_NAME_CHARS = 64
# The picture a canvas's tile draws. It rides every device's list as the page rides one screen, so it
# is one inline image — never a URL, since a list that fetched one would be a list reaching outside
# itself — and a picture past the cap is refused rather than trimmed.
IMAGE_CHARS = 192 * 1024
# The mark a canvas's row draws (#1065): one lucide icon's name, as lucide writes it, or one emoji.
# An icon's name is bounded like a tool's; an emoji is a handful of code points, and one with a
# joiner in it — a family, a flag — is still one emoji, so the cap has room for them.
MARK_CHARS = 40
# An icon's name, as lucide writes one: lower case, hyphenated, and nothing else.
MARK_NAME = re.compile(r"[a-z0-9]+(?:-[a-z0-9]+)*\Z")

TOOL_LIST = "canvas_list"
TOOL_WRITE = "canvas_write"
TOOL_EDIT = "canvas_edit"
TOOL_READ = "canvas_read"
TOOL_WIDGET_WRITE = "canvas_widget_write"
TOOL_WIDGET_EDIT = "canvas_widget_edit"
TOOL_WIDGET_READ = "canvas_widget_read"
TOOL_WIDGET_REMOVE = "canvas_widget_remove"
TOOL_MEMORY = "canvas_memory"
TOOL_PLAN = "canvas_plan"
TOOL_DATA_READ = "canvas_data_read"
TOOL_DATA_WRITE = "canvas_data_write"

# Set by register() and _wire_api_server, and what `ready` answers with.
ctx: Any = None
_context = process.Kept()
adapter: Any = None
_registered = False
_wired = False


class CanvasError(ValueError):
    """A write or a read the canvas rules refuse; ``status`` is what a route answers, and ``code``
    the word a client acts on rather than reads — "already the newest" from a build working on it."""

    def __init__(self, message: str, status: int = 400, code: Optional[str] = None):
        super().__init__(message)
        self.status = status
        self.code = code


# --- the scan ------------------------------------------------------------------------------------

# The plugin's own list, since Hermes's redaction patterns aren't a public surface. Each entry is the
# name a refusal gives the reader and the shape of the secret it recognises; the first match wins, so
# a narrower pattern stands before the broader one that would also catch it.
SECRETS = (
    ("private key", re.compile(r"-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----")),
    ("Anthropic key", re.compile(r"sk-ant-[A-Za-z0-9_-]{16,}")),
    ("Stripe key", re.compile(r"(?:sk|rk)_(?:live|test)_[0-9A-Za-z]{16,}")),
    ("OpenAI key", re.compile(r"sk-(?:proj-)?[A-Za-z0-9_-]{20,}")),
    ("GitHub token", re.compile(r"(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})")),
    ("AWS access key", re.compile(r"(?:AKIA|ASIA)[0-9A-Z]{16}")),
    ("Slack token", re.compile(r"xox[abposr]-[A-Za-z0-9-]{10,}")),
    ("Google API key", re.compile(r"AIza[0-9A-Za-z_-]{35}")),
    ("Google OAuth token", re.compile(r"ya29\.[0-9A-Za-z_-]{20,}")),
    ("JSON Web Token", re.compile(r"eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}")),
    ("bearer token", re.compile(r"(?i)\bbearer\s+[A-Za-z0-9._~+/-]{20,}=*")),
    # A URL that carries its own password: the page would be handing one out with every copy of it.
    ("credential in a URL", re.compile(r"(?i)\b[a-z][a-z0-9+.-]*://[^\s:@/]+:[^\s:@/]{3,}@")),
    # A value assigned to something named like a secret, camelCase and snake_case alike, which is
    # how a key is written when it isn't one of the shapes above.
    (
        "secret assignment",
        re.compile(
            r"(?i)(?:api[_-]?key|secret[A-Za-z0-9_]*|password|passwd|token[A-Za-z0-9_]*"
            r"|access[_-]?key)\b\s*[:=]\s*[\"'][^\"'\s]{12,}[\"']"
        ),
    ),
)

_COMMENT_OPEN = "<!--"
_COMMENT_CLOSE = "-->"
_HEAD = re.compile(r"(?is)<head\b")
_DOCTYPE = re.compile(r"(?is)^\ufeff?\s*<!doctype html")
_LANG = re.compile(r"(?is)<html\b[^>]*\blang\s*=\s*[\"']?[A-Za-z]")
_TITLE = re.compile(r"(?is)<title\b[^>]*>\s*\S")
_VIEWPORT = re.compile(
    r"(?is)<meta\b[^>]*\bname\s*=\s*[\"']viewport[\"'][^>]*\bcontent\s*=\s*[\"'][^\"']*width\s*=\s*device-width"
)
_BASE = re.compile(r"(?is)<base\b")
_REFRESH = re.compile(r"(?is)<meta\b[^>]*\bhttp-equiv\s*=\s*[\"']?refresh")
_FRAME = re.compile(r"(?is)<(?:iframe|object|embed)\b")
_SCRIPT_SRC = re.compile(r"(?is)<script\b[^>]*\bsrc\s*=")
# What a page loads from somewhere else. A link the reader could tap is not one of these: the frame
# can't follow it (ADR 0114), and refusing every `http://` would refuse a document that merely says
# where something came from.
_REMOTE = re.compile(
    r"(?is)(?:\b(?:src|srcset|poster|formaction|action)\s*=\s*[\"']?\s*(?:https?:)?//"
    r"|<link\b[^>]*\bhref\s*=\s*[\"']?\s*(?:https?:)?//"
    r"|url\(\s*[\"']?\s*(?:https?:)?//)"
)
# An image the frame may load from outside (ADR 0134): an `<img>`'s `src` or `srcset`, or a
# `<picture>`'s `<source srcset>`, every URL of which is `https://`. The policy's `img-src https:`
# lets those in; a plain `http:` or scheme-relative URL is still refused, and so is every other load
# from outside — a script, a stylesheet, a font or background in CSS, a poster, a form's target.
_IMAGE_TAG = re.compile(r"(?is)<(img|source)\b[^>]*>")
_IMAGE_ATTRIBUTE = re.compile(
    r"(?is)\b(src|srcset)\s*=\s*(?:\"([^\"]*)\"|'([^']*)'|([^\s>]+))"
)
_HTTPS = re.compile(r"(?i)^https://")
_ANY_REMOTE = re.compile(r"(?i)^(?:https?:)?//")


def _remote_image(tag: str, name: str, value: str) -> bool:
    """Whether one attribute of an `<img>` or `<source>` names only images over https."""
    name = name.lower()
    if name == "src":
        return tag == "img" and bool(_HTTPS.match(value.strip()))
    candidates = [part.strip().split()[0] for part in value.split(",") if part.strip()]
    remote = [url for url in candidates if _ANY_REMOTE.match(url)]
    return bool(remote) and all(_HTTPS.match(url) for url in remote)


def _without_remote_images(markup: str) -> str:
    """The markup with the https images it may load cut out, so what is left is read for loads."""

    def tag(found: "re.Match[str]") -> str:
        kind = found.group(1).lower()
        return _IMAGE_ATTRIBUTE.sub(
            lambda attribute: " "
            if _remote_image(kind, attribute.group(1), next(v for v in attribute.groups()[1:] if v is not None))
            else attribute.group(0),
            found.group(0),
        )

    return _IMAGE_TAG.sub(tag, markup)



def _markup(html: str) -> str:
    """The document as its markup, with every comment cut out and the pieces joined by a space.

    A tag named in a comment is not a tag, and the app reads the page by the same rule — so a comment
    that says ``<head>`` can't stand in for one, on either side. ``<!-->`` and ``<!--->`` are
    complete comments rather than openers, and a ``<!--`` inside a script's or a style's own text is
    that element's text: the app's walk (`commentSpans`) reads both the same way.
    """
    pieces: List[str] = []
    lower = html.lower()
    at = 0
    while True:
        opened = html.find(_COMMENT_OPEN, at)
        if opened == -1:
            pieces.append(html[at:])
            return " ".join(pieces)
        pieces.append(html[at:opened])
        if html.startswith("<!-->", opened):
            at = opened + 5
            continue
        if html.startswith("<!--->", opened):
            at = opened + 6
            continue
        if _raw_text_at(lower, opened):
            pieces.append(_COMMENT_OPEN)
            at = opened + len(_COMMENT_OPEN)
            continue
        closed = html.find(_COMMENT_CLOSE, opened + len(_COMMENT_OPEN))
        if closed == -1:
            # An unterminated comment: nothing after it is markup.
            return " ".join(pieces)
        at = closed + len(_COMMENT_CLOSE)


def _raw_text_at(lower: str, at: int) -> bool:
    """Whether ``at`` falls inside a ``<script>`` or a ``<style>`` element's own text."""
    for opened_by, closed_by in (("<script", "</script"), ("<style", "</style")):
        opened = lower.rfind(opened_by, 0, at)
        if opened == -1:
            continue
        if lower.rfind(closed_by, 0, at) < opened:
            return True
    return False


# The libraries this build carries, as the app's catalogue writes them (`libraries.json`, generated by
# `build-canvas-catalogue.mjs` and committed). The host needs the names alone — the app holds each
# source — so this is the table a page's ask is answered against. Read once when it works and tried
# again when it doesn't: a file this install can't read leaves the rule unenforced rather than taking
# every canvas route down, or refusing a write the app would have drawn.
LIBRARIES_FILE = Path(__file__).parent / "canvas" / "libraries.json"


_LIBRARIES: Optional[Dict[str, Any]] = None


def _libraries() -> Dict[str, Any]:
    """The library names this build carries, in the guide's order, with what each of them defines.

    Read once when it works, and tried again on the next write when it doesn't: a file caught half
    written, or read while the disk hiccups, must not leave the rule off for the life of the process
    — that would be a page refused nothing and drawn with a hole, which is the failure this table
    exists to stop.
    """
    global _LIBRARIES
    if _LIBRARIES is not None:
        return _LIBRARIES
    try:
        found = json.loads(LIBRARIES_FILE.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        logger.warning("gots: couldn't read %s", LIBRARIES_FILE.name, exc_info=True)
        return {}
    if not isinstance(found, dict):
        logger.warning("gots: %s is not a table of libraries", LIBRARIES_FILE.name)
        return {}
    # An empty table is no table: caching it would leave the rule off for the life of the process,
    # which is the one failure this module exists to prevent.
    if found:
        _LIBRARIES = found
    return found


# A page's ask for a library, as the app reads it (`libraryAsks` in `canvas-document.ts`): an empty
# `<script>` naming one, other attributes allowed on either side of the name — a quoted `>` included
# — and either quote style. One grammar in two languages, held together by
# `tests/fixtures/canvas-library-asks.json`, which both suites read: a host that refused a tag the
# app would have answered would be the wrong failure.
#
# Read by walking the markup rather than by a backtracking pattern: the tag grammar is ambiguous
# enough that a page of unterminated `<script` openers — which the 256 KB cap admits — took minutes
# of a plugin thread, on every write.
_ASK_ATTRIBUTE = re.compile(
    r"""data-canvas-lib\s*=\s*(?:"([^"]*)"|'([^']*)')""", re.IGNORECASE
)
_ASK_BODY = re.compile(r"\s*</script\s*>", re.IGNORECASE)


def _tag_end(markup: str, at: int) -> int:
    """Where the tag opened at ``at`` closes: its first ``>`` outside a quoted value, or -1."""
    quote = ""
    for index in range(at, len(markup)):
        character = markup[index]
        if quote:
            if character == quote:
                quote = ""
        elif character in "\"'":
            quote = character
        elif character == ">":
            return index
        elif character == "<":
            return -1
    return -1


def _ask_name(tag: str) -> Optional[str]:
    """The name a tag asks for, or None when it carries no quoted ``data-canvas-lib``."""
    found = _ASK_ATTRIBUTE.search(tag)
    if not found:
        return None
    return found.group(1) if found.group(1) is not None else found.group(2)


def _library_asks(markup: str) -> List[str]:
    """The library names a document's markup asks for, in the order it asks them.

    ``markup`` is what ``_markup`` answers — so a commented-out ask is no ask, as it is for the app,
    which cuts the same comments before it plans a page's sources. Only an empty ``<script>`` is an
    ask: a script with content in it is the page's own code, not a placeholder for a library.
    """
    names: List[str] = []
    lowered = markup.lower()
    at = 0
    while True:
        start = lowered.find("<script", at)
        if start == -1:
            return names
        after = start + len("<script")
        # `<scriptx` is another tag's name, not a script's.
        if after < len(markup) and markup[after] not in " \t\r\n/>":
            at = after
            continue
        close = _tag_end(markup, after)
        if close == -1:
            return names
        name = _ask_name(markup[start : close + 1])
        body = _ASK_BODY.match(markup, close + 1) if name is not None else None
        if body:
            names.append(name)
            at = body.end()
            continue
        at = close + 1


def _and(names: List[str], quoted: bool = False) -> str:
    """Names as a sentence names them: ``a``, ``a and b``, ``a, b and c`` — in quotes where the
    sentence is naming what the document asked for rather than what this host carries."""
    spelled = [f'"{name}"' for name in names] if quoted else list(names)
    if len(spelled) <= 1:
        return "".join(spelled)
    return ", ".join(spelled[:-1]) + " and " + spelled[-1]


def scan(html: Any, *, max_bytes: int = MAX_BYTES, subject: str = "canvas") -> None:
    """Refuses a document that can't be a canvas (or widget), naming why; returns nothing when it can.

    The size is read as UTF-8 bytes, which is what a device holds and what a version weighs. Secrets
    are looked for in the whole file — a comment is drawn to anyone who opens the page — while the
    standards are read off its markup, where a tag in a comment is no tag at all.
    """
    if not isinstance(html, str) or not html.strip():
        raise CanvasError(f"A {subject} needs a document.")
    size = len(html.encode("utf-8"))
    if size > max_bytes:
        raise CanvasError(
            f"A {subject} is capped at {max_bytes // 1024} KB; this one is {-(-size // 1024)} KB. "
            "Send less."
        )
    for name, pattern in SECRETS:
        if pattern.search(html):
            raise CanvasError(
                f"The {subject} holds what looks like a {name}. A {subject} is drawn by anyone who "
                "opens it, so a secret can't go in one: take it out and write it again."
            )
    markup = _markup(html)
    missing = [
        words
        for words, found in (
            ("a doctype", _DOCTYPE.search(markup)),
            ("an <html lang>", _LANG.search(markup)),
            ("a <head>", _HEAD.search(markup)),
            ("a <title>", _TITLE.search(markup)),
            ("a viewport meta tag", _VIEWPORT.search(markup)),
        )
        if not found
    ]
    if missing:
        raise CanvasError(
            f"A {subject} is a whole document: it needs " + ", ".join(missing) + ". Write it again."
        )
    for name, pattern in (
        ("<base>", _BASE),
        ("a meta refresh", _REFRESH),
        ("an <iframe>, <object> or <embed>", _FRAME),
        ("a <script src>", _SCRIPT_SRC),
        ("a URL it loads from outside itself", _REMOTE),
    ):
        if pattern.search(_without_remote_images(markup) if pattern is _REMOTE else markup):
            raise CanvasError(
                f"The {subject} holds {name}, which a {subject} can't use: everything it loads has "
                "to be written into the document."
            )
    # The libraries the page asks its host for. A name this build doesn't carry is a page that draws
    # a hole its reader can't see the reason for — the app drops an ask it has no source for — so it
    # is refused where it is written, naming the name and every one that would have been answered.
    # An unreadable table is no rule: the app still draws such a page, and a host can't refuse what
    # it can't say it carries.
    carried = _libraries()
    unknown = list(dict.fromkeys(name for name in _library_asks(markup) if name not in carried))
    if carried and unknown:
        raise CanvasError(
            f"The {subject} asks for the {'library' if len(unknown) == 1 else 'libraries'} "
            f"{_and(unknown, quoted=True)}, "
            f"which this host doesn't carry: it carries {_and(list(carried))}. Ask for one of those "
            "instead."
        )


def scan_widget(html: Any) -> None:
    """Refuses a widget document past ``WIDGET_MAX_BYTES`` or breaking any canvas sandbox rule."""
    scan(html, max_bytes=WIDGET_MAX_BYTES, subject="widget")


def _widget_meta(raw: Any, *, strict: bool) -> Dict[str, Any]:
    """Core validator/normalizer for widget metadata (`sizes`, `default_size`, `refresh_minutes`)."""
    if raw is None:
        return {
            "sizes": list(WIDGET_SIZES),
            "default_size": WIDGET_DEFAULT_SIZE,
            "refresh_minutes": WIDGET_DEFAULT_REFRESH_MINUTES,
        }
    if not isinstance(raw, dict):
        if strict:
            raise CanvasError("A widget's metadata must be a JSON object.")
        raw = {}

    raw_sizes = raw.get("sizes")
    if raw_sizes is None:
        sizes = list(WIDGET_SIZES)
    elif isinstance(raw_sizes, list):
        valid = list(
            dict.fromkeys(item for item in raw_sizes if isinstance(item, str) and item in WIDGET_SIZES)
        )
        if strict and (not raw_sizes or len(valid) != len(dict.fromkeys(raw_sizes))):
            raise CanvasError(
                f"Widget sizes must be a non-empty list of {', '.join(WIDGET_SIZES)}."
            )
        sizes = valid or list(WIDGET_SIZES)
    elif strict:
        raise CanvasError(
            f"Widget sizes must be a non-empty list of {', '.join(WIDGET_SIZES)}."
        )
    else:
        sizes = list(WIDGET_SIZES)

    fallback_default = WIDGET_DEFAULT_SIZE if WIDGET_DEFAULT_SIZE in sizes else sizes[0]
    raw_default = raw.get("default_size")
    if raw_default is None:
        default_size = fallback_default
    elif isinstance(raw_default, str) and raw_default in sizes:
        default_size = raw_default
    elif strict:
        if not isinstance(raw_default, str) or raw_default not in WIDGET_SIZES:
            raise CanvasError(
                f"Widget default_size must be one of {', '.join(WIDGET_SIZES)}."
            )
        raise CanvasError(
            f"Widget default_size {raw_default!r} must be included in sizes "
            f"({', '.join(sizes)})."
        )
    else:
        default_size = fallback_default

    raw_refresh = raw.get("refresh_minutes")
    if raw_refresh is None:
        refresh_minutes = WIDGET_DEFAULT_REFRESH_MINUTES
    elif (
        not isinstance(raw_refresh, bool)
        and isinstance(raw_refresh, int)
        and (
            raw_refresh == 0
            or WIDGET_MIN_REFRESH_MINUTES <= raw_refresh <= WIDGET_MAX_REFRESH_MINUTES
        )
    ):
        refresh_minutes = raw_refresh
    elif strict:
        raise CanvasError(
            f"Widget refresh_minutes must be 0 (manual) or between "
            f"{WIDGET_MIN_REFRESH_MINUTES} and {WIDGET_MAX_REFRESH_MINUTES}."
        )
    else:
        refresh_minutes = WIDGET_DEFAULT_REFRESH_MINUTES

    # A version from before 0.166.0 may also hold a `layout`, which nothing draws any more: left out.
    return {
        "sizes": sizes,
        "default_size": default_size,
        "refresh_minutes": refresh_minutes,
    }


def check_widget_meta(raw: Any) -> Dict[str, Any]:
    """Validates widget metadata (`sizes`, `default_size`, `refresh_minutes`) and fills defaults."""
    return _widget_meta(raw, strict=True)


def normalize_widget_meta(raw: Any) -> Dict[str, Any]:
    """Leniently reads stored widget metadata (JSON text or dict), falling back to defaults."""
    parsed: Any = raw
    if isinstance(raw, str):
        try:
            parsed = json.loads(raw)
        except ValueError:
            parsed = {}
    return _widget_meta(parsed, strict=False)


# --- the guide's advice ---------------------------------------------------------------------------

# A form's submit is cancelled in place by the sandbox's guard, so a form whose answer hangs off
# nothing in the document is a button that does nothing. A click handler on the button is the answer
# the guide gives, so it counts: the rule is about the page having somewhere to go, not about which
# event it chose.
_FORM = re.compile(r"(?is)<form\b")
_FORM_HANDLER = re.compile(
    r"(?i)addEventListener\(\s*[\"'](?:submit|click)[\"']|\bonsubmit\s*=|\bonclick\s*="
)
# A canvas opens at 390px in one hand, so a width the page carries on the element itself is a width
# the phone has to scroll sideways. Only an inline `style` is read: a `<style>` block is where the
# guide's own breakpoints live (`min-width: 768px`), and a rule that fires on the advice it ships with
# is worse than no rule at all.
_INLINE_STYLE = re.compile(r"(?is)\bstyle\s*=\s*(?:\"([^\"]*)\"|'([^']*)')")
_FIXED_WIDTH = re.compile(r"(?i)(?<![-a-z])(?:min-)?width\s*:\s*(\d{3,4})px")
PHONE_WIDTH = 390


def warnings(html: Any) -> List[str]:
    """The guide's own rules, as advice the answer to a write carries: empty when the page keeps them.

    Advice and never a gate: the version is stored either way, because the scan is what refuses and
    this is only what the guide would have said. So nothing here raises — a page the rules can't be
    read out of is a page answered without advice, which is no reason to lose a write.

    Only rules a bot can act on, and only ones that never overrule the user: a named look, brand or
    palette is the design (the guide says so first), so nothing here judges a colour. What is left is
    a page that can't work — a form whose answer goes nowhere, and a width the phone must scroll.
    """
    text = html if isinstance(html, str) else ""
    try:
        markup = _markup(text)
        said: List[str] = []
        if _FORM.search(markup) and not _FORM_HANDLER.search(text):
            said.append(
                "The page has a <form> and nothing handling its submit or a click inside it, and "
                "its submit is cancelled in place: handle the button's click."
            )
        wide = next(
            (
                int(px)
                for style in _INLINE_STYLE.findall(markup)
                for px in _FIXED_WIDTH.findall(style[0] or style[1])
                if int(px) > PHONE_WIDTH
            ),
            None,
        )
        if wide is not None:
            said.append(
                f"The page sets a {wide}px width on an element, past the {PHONE_WIDTH}px phone it "
                "opens on: let it fill the screen instead."
            )
        return said
    except Exception:
        logger.debug("gots: couldn't read a canvas for the guide's warnings", exc_info=True)
        return []


# --- the record ----------------------------------------------------------------------------------

class GallerySource(TypedDict):
    """Where a Gallery canvas's page came from: the store's root, the entry's slug, the version it
    took and the commit those bytes were checked at (gallery.py writes it, ADR 0181)."""

    store: str
    slug: str
    version: str
    commit: str


_COLUMNS = (
    "id",
    "title",
    "session_id",
    "chat_id",
    "version",
    "pinned",
    "archived",
    # Whether this canvas's data is copied into the host's OKF vault, the canvas's own switch
    # (canvas_vault.py): off unless the user turned it on for this canvas, in this bot's options.
    "vault",
    "image",
    # The mark a pinned canvas's row draws (#1065): one icon's name or one emoji. The record's, not
    # the pin's, so every device draws the same row.
    "mark",
    # Whether this canvas's requests are builds on their own sessions (ADR 0170, builds.py) rather
    # than writes on the canvas's own session. Set where the canvas is made, by an app that knows
    # the `canvas_builds` feature; a canvas made before builds keeps the path it was made with.
    "builds",
    # Whether this canvas's page was written somewhere else — imported from a file, installed from
    # the gallery — and so is drawn under the tighter policy (`foreign` on the record). It stays on
    # after a build edits the page, since the code it came with is still in it, until the user says
    # they trust it (`update`).
    "foreign_page",
    # Where a Gallery canvas came from (``GallerySource``), or null for a canvas its bot wrote or a
    # file brought in.
    "source",
    "at",
    "created_at",
)
# What a record answers beyond the canvas's own row: `docs_at` is a seek into the canvas's documents
# rather than a column of its own — a clock kept beside the rows is an invariant every write and
# remove could break, and a device polling the list only needs to know whether the data it swept has
# moved since (canvas_docs.py). Kept apart from `_COLUMNS` so adding a column cannot silently shift
# the record's SQL.
_DERIVED = ("docs_at", "widget_present", "widget_meta")
# The columns `_row_of` may read on their own. A name is interpolated into its own SELECT, so the
# set is a whitelist rather than whatever a caller passes.
_READABLE = ("builds", "source")
_RECORD = (
    ", ".join(f"canvases.{col}" for col in _COLUMNS)
    + ", (SELECT MAX(at) FROM canvas_docs WHERE canvas_docs.canvas_id = canvases.id) AS docs_at"
    + ", (cv.widget_html IS NOT NULL AND cv.widget_html != '') AS widget_present"
    + ", cv.widget_meta AS widget_meta"
)
_FROM_RECORD = (
    "canvases LEFT JOIN canvas_versions cv"
    " ON cv.canvas_id = canvases.id AND cv.version = canvases.version"
)


def _row(row: Any) -> Dict[str, Any]:
    record = dict(zip(_COLUMNS + _DERIVED, row))
    record["pinned"] = bool(record["pinned"])
    record["archived"] = bool(record["archived"])
    record["vault"] = bool(record["vault"])
    record["builds"] = bool(record["builds"])
    record["foreign"] = bool(record.pop("foreign_page"))
    record["source"] = json.loads(record["source"]) if record["source"] else None
    has_widget = bool(record.pop("widget_present"))
    raw_meta = record.pop("widget_meta")
    record["has_widget"] = has_widget
    record["widget"] = normalize_widget_meta(raw_meta) if has_widget else None
    return record


def _record(conn: sqlite3.Connection, canvas_id: str) -> Optional[Dict[str, Any]]:
    """One canvas's record over a connection the caller holds."""
    row = conn.execute(
        f"SELECT {_RECORD} FROM {_FROM_RECORD} WHERE canvases.id = ?",
        (canvas_id,),
    ).fetchone()
    return _row(row) if row else None


def _session_of(conn: sqlite3.Connection, canvas_id: str) -> Optional[str]:
    """The canvas's session, or None for a canvas this store doesn't have.

    What a data write needs of the record and nothing more: whether the canvas is there, and the
    session its change is noted under (``_noted``). One column, for the reason ``_exists`` reads none.
    """
    row = conn.execute("SELECT session_id FROM canvases WHERE id = ?", (canvas_id,)).fetchone()
    return row[0] if row is not None else None


def _exists(conn: sqlite3.Connection, canvas_id: str) -> bool:
    """Whether this store has that canvas, without its record — and so without its picture.

    A data write only asks that the canvas is there, and a record carries the tile's picture, up to
    192 KB: reading it to answer "does this exist" copies the picture on a path that holds the write
    lock, so every other writer waits behind a row nobody needed.
    """
    row = conn.execute("SELECT 1 FROM canvases WHERE id = ?", (canvas_id,)).fetchone()
    return row is not None


def record(path: Path, canvas_id: str) -> Optional[Dict[str, Any]]:
    """One canvas's record, or None when no canvas is that one."""
    if not canvas_id or not path.exists():
        return None
    conn = connect(path)
    try:
        return _record(conn, canvas_id)
    finally:
        conn.close()


def _row_of(path: Path, canvas_id: str, *names: str) -> Optional[Tuple[Any, ...]]:
    """Those columns of a canvas's row, read on their own and not with its record — which carries
    the tile's picture, up to 192 KB, and every caller here has no use for it. None where no canvas
    is that one.
    """
    for name in names:
        if name not in _READABLE:
            raise ValueError(f"{name} is not a column this reads")
    if not canvas_id or not path.exists():
        return None
    conn = connect(path)
    try:
        return conn.execute(
            f"SELECT {', '.join(names)} FROM canvases WHERE id = ?", (canvas_id,)
        ).fetchone()
    finally:
        conn.close()


def source(path: Path, canvas_id: str) -> Optional[GallerySource]:
    """Where a canvas's page came from in the Gallery, and nothing of its record.

    The canvas's absence and its provenance are two different answers, so this raises 404 for one
    and answers None for the other (a canvas its bot wrote, or a file brought in).
    """
    row = _row_of(path, canvas_id, "source")
    if row is None:
        raise CanvasError("There is no such canvas.", 404)
    return json.loads(row[0]) if row[0] else None


def gallery_sources(path: Path) -> List[Tuple[str, GallerySource]]:
    """Every canvas installed from a Gallery, by its id, with where it came from, and nothing else of
    its record: the marketplace asks which listings a bot has, and a record's picture says nothing."""
    if not path.exists():
        return []
    conn = connect(path)
    try:
        rows = conn.execute(
            "SELECT id, source FROM canvases WHERE source IS NOT NULL AND source != ''"
            " ORDER BY at DESC, rowid DESC"
        ).fetchall()
    finally:
        conn.close()
    found = []
    for canvas_id, raw in rows:
        try:
            source = json.loads(raw)
        except ValueError:
            continue
        if isinstance(source, dict) and isinstance(source.get("slug"), str):
            found.append((canvas_id, source))
    return found


def open_build(path: Path, canvas_id: str) -> bool:
    """Whether a build is working on this canvas, read outside the write lock.

    ``_restorable`` and ``take_update`` ask it again inside the lock, where the answer has to hold;
    this one is for a caller that would otherwise fetch bytes it cannot use (``gallery.update``).
    """
    from . import builds as _builds

    if not canvas_id or not path.exists():
        return False
    conn = connect(path)
    try:
        return _builds.has_open(conn, canvas_id)
    finally:
        conn.close()


def building(path: Path, canvas_id: str) -> bool:
    """Whether this canvas's requests are builds, read on its own and not with its record.

    The dispatcher asks this of every watched session every second, so the flag is a column read of
    its own rather than a copy of a picture nobody asked for.
    """
    row = _row_of(path, canvas_id, "builds")
    return bool(row[0]) if row else False


def listing(path: Path) -> List[Dict[str, Any]]:
    """Every canvas this bot has, the one written to last first.

    The clock is milliseconds and two writes can share one, so the rowid breaks the tie: a list
    ordered by the clock alone would fall back to insertion order and put the older canvas first.
    """
    if not path.exists():
        return []
    conn = connect(path)
    try:
        rows = conn.execute(
            f"SELECT {_RECORD} FROM {_FROM_RECORD} ORDER BY canvases.at DESC, canvases.rowid DESC"
        ).fetchall()
    finally:
        conn.close()
    return [_row(row) for row in rows]


# --- the names -----------------------------------------------------------------------------------

# What a canvas is called and where it sits in a list, and nothing of what it holds: a record's
# picture rides the record, and no name is read by parsing up to ``IMAGE_CHARS`` of one.
_NAME_COLUMNS = ("id", "title", "archived", "at")
_NAMES = ", ".join(_NAME_COLUMNS)


def _name_row(row: Any) -> Dict[str, Any]:
    name = dict(zip(_NAME_COLUMNS, row))
    name["archived"] = bool(name["archived"])
    return name


def names(path: Path) -> List[Dict[str, Any]]:
    """Every canvas this bot has, as a name — its id, its title, whether it is archived and the
    clock the list is ordered by — the one written to last first.

    The list reads this rather than ``listing``: a record's picture is up to 192 KB a row and names
    nothing, so a name is never parsed out of one. The rowid breaks an `at` tie, as in ``listing``.
    """
    if not path.exists():
        return []
    conn = connect(path)
    try:
        rows = conn.execute(f"SELECT {_NAMES} FROM canvases ORDER BY at DESC, rowid DESC").fetchall()
    finally:
        conn.close()
    return [_name_row(row) for row in rows]


def vaulting(path: Path) -> List[Dict[str, Any]]:
    """Every canvas whose data is backed up, by its id and its title, in one stable order.

    The vault's own read (``canvas_vault``), and the only one it makes of the record: a canvas holds
    a folder named by its id and an ``index.md`` carrying its title, and nothing else of the record
    is the vault's to draw. The order is the store's key rather than the clock, so a backup that a
    tick's budget cut short resumes on the canvases it did not reach instead of following whichever
    one was written to last.
    """
    if not path.exists():
        return []
    conn = connect(path)
    try:
        rows = conn.execute("SELECT id, title FROM canvases WHERE vault = 1 ORDER BY id").fetchall()
    finally:
        conn.close()
    return [{"id": row[0], "title": row[1]} for row in rows]


def _answers_to(named: str, canvas_id: str, title: Optional[str]) -> bool:
    """Whether ``named`` names the canvas that is ``canvas_id`` and ``title``.

    The one rule for what a name answers to: the store's key exactly, since a title can never
    shadow an id, and the title without case, since a caller that knows a canvas's name doesn't
    know its capitals. ``resolve`` asks it of every canvas's names, and a canvas's own session asks
    ``resolve`` as well — so a name means the same canvas in every session, or none.
    """
    return named == canvas_id or (title is not None and named.casefold() == title.casefold())


def resolve(path: Path, name: Any) -> str:
    """The id of the canvas a caller named, by its id first and then its title without case.

    An id is the store's key and a title is not, so the key answers first and a title can never
    shadow one. A title is matched casefold over ``names``: one canvas answering is the canvas,
    several are refused with their ids — a title is not unique, and a guess that writes to the
    wrong canvas has nothing to undo it — and none is refused with what was looked for. Both
    refusals point at ``canvas_list``, which names every canvas this bot has.
    """
    if not isinstance(name, str) or not name.strip():
        raise CanvasError(
            f"A canvas is named by its title or its id; {name!r} is not a name. "
            f"{TOOL_LIST} names every canvas this bot has."
        )
    every = names(path)
    matched = [found for found in every if _answers_to(name, found["id"], found["title"])]
    keyed = next((found for found in matched if found["id"] == name), None)
    if keyed is not None:
        return keyed["id"]
    if len(matched) == 1:
        return matched[0]["id"]
    if matched:
        ids = ", ".join(found["id"] for found in matched)
        raise CanvasError(
            f'{len(matched)} canvases are called "{name}": {ids}. Name one of them by its id. '
            f"{TOOL_LIST} lists them."
        )
    raise CanvasError(
        f'No canvas is called "{name}", by its title or its id. {TOOL_LIST} names every canvas '
        "this bot has."
    )


def _version(conn: sqlite3.Connection, canvas_id: str, number: int) -> Optional[Dict[str, Any]]:
    """One version's document and the tools it declared, over a connection the caller holds."""
    row = conn.execute(
        "SELECT version, html, tools, at, requests, summary, flag, restored_from, store_version,"
        " widget_html, widget_meta"
        " FROM canvas_versions WHERE canvas_id = ? AND version = ?",
        (canvas_id, number),
    ).fetchone()
    if row is None:
        return None
    widget_fields: Dict[str, Any] = {}
    if row[9]:
        widget_fields = {
            "widget_html": row[9],
            "widget_meta": normalize_widget_meta(row[10]),
        }
    return {
        "version": row[0],
        "html": row[1],
        "tools": json.loads(row[2]) if row[2] else [],
        "written_at": row[3],
        # What a build's publish carries on the version it wrote (ADR 0170, builds.py): the
        # requests that made it, its own summary, and what its checks said of it (ADR 0171).
        # All three are absent for a version a canvas's own session wrote, which no build made.
        **(_fields(row[4], row[5], row[6])),
        # The version a restore copied forward, where this one is a restore (``restore``).
        **({"restored_from": row[7]} if row[7] is not None else {}),
        # The store version this page came from, where it came from the Gallery (ADR 0181): what an
        # undo reads to put the record's `source` back with the page it restores.
        **({"store_version": row[8]} if row[8] is not None else {}),
        **widget_fields,
    }


def _fields(requests: Any, summary: Any, flag: Any = None) -> Dict[str, Any]:
    """A version's build fields, where it has any: the requests that made it, its summary, and
    what its checks said of it (passing, failing or unchecked — ``canvas_checks``)."""
    found: Dict[str, Any] = {}
    if requests:
        try:
            held = json.loads(requests)
        except ValueError:
            held = []
        if isinstance(held, list):
            found["requests"] = held
    if summary:
        found["summary"] = summary
    if flag:
        found["flag"] = flag
    return found


def _empty_version(found: Dict[str, Any]) -> Dict[str, Any]:
    """A canvas nothing has been written to yet: no document, no tools, and its record's clock."""
    return {"version": 0, "html": "", "tools": [], "written_at": found["at"]}


def _greatest_below(conn: sqlite3.Connection, canvas_id: str, version: int) -> Optional[int]:
    """The greatest stored version under ``version``, or None when nothing is stored below it."""
    row = conn.execute(
        "SELECT MAX(version) FROM canvas_versions WHERE canvas_id = ? AND version < ?",
        (canvas_id, version),
    ).fetchone()
    return row[0] if row and row[0] is not None else None


def _undo_target(
    conn: sqlite3.Connection, canvas_id: str, number: int, restored_from: Optional[int] = None
) -> Optional[int]:
    """The version an undo of version ``number`` restores: the greatest kept one under it, or None.

    A restore's own version stands for the one it copied (``restored_from``), so an undo of it walks
    back past that one rather than restoring the page the restore replaced — two undos in a row go
    two steps back instead of toggling between the same two pages.
    """
    return _greatest_below(conn, canvas_id, restored_from or number)


def _restored_from(conn: sqlite3.Connection, canvas_id: str, number: int) -> Optional[int]:
    """The version that version ``number`` copied forward, or None for a version written anew."""
    row = conn.execute(
        "SELECT restored_from FROM canvas_versions WHERE canvas_id = ? AND version = ?",
        (canvas_id, number),
    ).fetchone()
    return row[0] if row else None


def _kept_from(conn: sqlite3.Connection, canvas_id: str) -> Optional[int]:
    """The oldest version still kept, or None for a canvas nothing has been written to."""
    row = conn.execute(
        "SELECT MIN(version) FROM canvas_versions WHERE canvas_id = ?", (canvas_id,)
    ).fetchone()
    return row[0] if row else None


def _answer(
    conn: sqlite3.Connection,
    found: Dict[str, Any],
    version: Dict[str, Any],
    can_undo: bool,
) -> Dict[str, Any]:
    """A canvas as the app draws it: its record, the version the record points at, whether a
    version sits under that one to undo to, and the user's answers for the tools it declares.

    The grants ride every one-canvas answer because they are the canvas's, not a version's: the
    page's calls are refused or allowed by them, and the options sheet that changes them reads the
    canvas it is changing (ADR 0114). They carry the host's clock for each answer, so a device can
    tell which of two answers it holds is the later one without comparing whole lists.
    """
    return {
        **found,
        **version,
        "can_undo": can_undo,
        # The oldest version the host still keeps, so the lane says a version is gone from the
        # host's own answer rather than from arithmetic over a number the app would have to mirror.
        "kept_from": _kept_from(conn, found["id"]),
        "grants": _grants(conn, found["id"]),
    }


@contextmanager
def _reading(path: Path) -> Iterator[sqlite3.Connection]:
    """A connection inside one read: every statement in the block asks the same snapshot, and the
    connection is closed however the block ends.

    A read of more than one statement asked apart could see a write land between them — a build
    listed with the steps it had already lost — so a read that spans more than one takes the
    snapshot the way a write takes the lock. Rows are read by column name here, as the writes'
    callers read them, and by position still, for the readers that do.
    """
    conn = connect(path)
    conn.row_factory = sqlite3.Row
    try:
        conn.execute("BEGIN")
        yield conn
        conn.execute("COMMIT")
    except BaseException:
        if conn.in_transaction:
            conn.execute("ROLLBACK")
        raise
    finally:
        conn.close()


@contextmanager
def writing(path: Path) -> Iterator[sqlite3.Connection]:
    """A connection inside the store's write lock: committed on a clean exit, rolled back and closed
    however the block ends.

    Every write in this module takes the lock the same way, and reads what the write is built on
    inside it: two writers racing would otherwise both take the same version number, or both fit
    under the data's cap when only one of them does.
    """
    dirty: set[str] = set()
    token = _dirty_widgets.set(dirty)
    conn = connect(path)
    try:
        conn.execute("BEGIN IMMEDIATE")
        yield conn
        conn.execute("COMMIT")
    except BaseException:
        if conn.in_transaction:
            conn.execute("ROLLBACK")
        dirty.clear()
        raise
    finally:
        conn.close()
        _dirty_widgets.reset(token)
    for canvas_id in dirty:
        _notify_widget_refresh(path, canvas_id)


_dirty_widgets: contextvars.ContextVar[Optional[set[str]]] = contextvars.ContextVar(
    "_dirty_widgets", default=None
)
_writing = writing


def _page(conn: sqlite3.Connection, canvas_id: str) -> Dict[str, Any]:
    """A canvas's record and the version it points at, over a connection the caller holds."""
    found = _record(conn, canvas_id)
    if found is None:
        raise CanvasError("There is no such canvas.", 404)
    version = _version(conn, canvas_id, found["version"]) or _empty_version(found)
    # A canvas at its first version, or one whose older versions were trimmed, has nothing to undo:
    # the read of what sits under the pointer is on this same connection.
    under = _undo_target(conn, canvas_id, version["version"], version.get("restored_from"))
    return _answer(conn, found, version, under is not None)


def page(path: Path, canvas_id: str) -> Dict[str, Any]:
    """A canvas's page alone — its record and the version it points at — and not its data.

    What a read of the page itself answers, which is what ``canvas_read`` is asked for: the agent
    has the data tools for the canvas's documents, so a page read never parses them.
    """
    if not canvas_id or not path.exists():
        raise CanvasError("There is no such canvas.", 404)
    conn = connect(path)
    try:
        return _page(conn, canvas_id)
    finally:
        conn.close()


def current(path: Path, canvas_id: str, documents: bool = True) -> Dict[str, Any]:
    """A canvas as the app draws it, answered from one connection: its record, the version the
    record points at, whether there is a version under it to undo to, and the data it keeps.

    ``documents`` says whether the whole-array read rides the answer — what an app from before the
    paged route needs, and bounded to ``LEGACY_DATA_BYTES`` for its sake, since it can only hold what
    the old cap was. The app this bot ships asks ``?docs=none`` and sweeps each collection a page at a
    time instead, so a canvas of five thousand documents is never one answer.
    """
    if not canvas_id or not path.exists():
        raise CanvasError("There is no such canvas.", 404)
    conn = connect(path)
    try:
        # The data beside the page, on this same connection: a page that keeps state needs it the
        # moment it opens, and no version has ever touched it.
        answer = _page(conn, canvas_id)
        # The build this canvas has open, where it has one (ADR 0170, builds.py): its session is
        # what a lane draws while a build runs, since a build's work is its own transcript. Absent
        # for a canvas on the one-session path, and for one with no build going.
        from . import builds as _builds

        build = _builds.read(conn, canvas_id)
        if not documents:
            return answer if build is None else {**answer, "build": build}
        return {
            **answer,
            "data": canvas_docs.upto(conn, canvas_id, LEGACY_DATA_BYTES),
            **({"build": build} if build is not None else {}),
        }
    finally:
        conn.close()


def widget_source(path: Path, canvas_id: str) -> Optional[Dict[str, Any]]:
    """The current version's widget HTML and metadata, or None when no canvas is that one."""
    if not canvas_id or not path.exists():
        return None
    with _reading(path) as conn:
        found = _record(conn, canvas_id)
        if found is None:
            return None
        version = _version(conn, canvas_id, found["version"]) or _empty_version(found)
        return {
            "canvas_id": canvas_id,
            "version": found["version"],
            "foreign": found["foreign"],
            "docs_at": found["docs_at"],
            "widget_html": version.get("widget_html"),
            "widget_meta": version.get("widget_meta"),
        }


def widget_payload(path: Path, canvas_id: str) -> Dict[str, Any]:
    """One version-consistent widget source and bounded own-data snapshot, for a device to draw.

    ``whole`` says the documents carry every field, which an app from before 0.166.0 looks for: older
    plugins left out the ones a widget's layout didn't name.
    """
    if not canvas_id or not path.exists():
        raise CanvasError("There is no such canvas.", 404)
    with _reading(path) as conn:
        found = _record(conn, canvas_id)
        if found is None:
            raise CanvasError("There is no such canvas.", 404)
        version = _version(conn, canvas_id, found["version"])
        if not version or not version.get("widget_html"):
            raise CanvasError("This canvas has no widget.", 404, "no_widget")
        total = conn.execute("SELECT COUNT(*) FROM canvas_docs WHERE canvas_id = ?", (canvas_id,)).fetchone()[0]
        rows = canvas_docs.upto(conn, canvas_id, LEGACY_DATA_BYTES)
        partial = len(rows) < total
        return {"id": canvas_id, "version": found["version"], "at": found["at"],
                "docs_at": found["docs_at"], "foreign": found["foreign"],
                "html": version["widget_html"], "widget": version["widget_meta"],
                "documents": rows, "partial": partial, "whole": True}


def widget_snapshot(path: Path, canvas_id: str) -> Tuple[Dict[str, List[Dict[str, Any]]], bool]:
    """A read-only snapshot of a canvas's documents by collection, and whether it is partial."""
    if not canvas_id or not path.exists():
        raise CanvasError("There is no such canvas.", 404)
    with _reading(path) as conn:
        if not _exists(conn, canvas_id):
            raise CanvasError("There is no such canvas.", 404)
        total = conn.execute(
            "SELECT COUNT(*) FROM canvas_docs WHERE canvas_id = ?", (canvas_id,)
        ).fetchone()[0]
        rows = canvas_docs.upto(conn, canvas_id, LEGACY_DATA_BYTES)
    grouped: Dict[str, List[Dict[str, Any]]] = {}
    for row in rows:
        grouped.setdefault(row["collection"], []).append(row)
    return grouped, len(rows) < total


def title_of(prompt: Any) -> str:
    """A canvas's title as the store keeps it — one line, at most ``TITLE_CHARS`` — or ``Canvas``.

    The chat's title too, both on a canvas's first run and on a rename, so the two never disagree.
    """
    return new_chats.one_line(prompt, TITLE_CHARS) or "Canvas"


def _tool_name(name: Any) -> str:
    """``name`` as a tool the store may keep, or a 400 naming it.

    A declared name is an option row, a consent dialog and a grant, so a name that isn't a tool on a
    server would be a page's row nothing can ever call: it is refused where it is written, by the
    one rule that says what a tool's name is (``mcp_call.split``), and so is the canvas's own data,
    which the call route answers before consent is consulted.
    """
    if not isinstance(name, str) or not name:
        raise CanvasError("A tool is named <server>.<tool>; this one is not a name at all.")
    try:
        server, _tool = mcp_call.split(name)
    except mcp.McpError:
        raise CanvasError(f"A tool is named <server>.<tool>; {name!r} is not one.")
    if server == "data":
        raise CanvasError(
            f"The canvas's own data is reached with canvas.data.*, not a tool; {name!r} is not "
            "something a version declares."
        )
    if page_calls.is_host_grant(name):
        # The grant a foreign page's read of the bot's own is asked under: declared as a tool, it
        # would read as the user's answer to the other question.
        raise CanvasError(
            f"{name!r} names the host's own reads, which a page reaches with canvas.read, not a "
            "tool a version declares."
        )
    if len(name) > TOOL_NAME_CHARS:
        raise CanvasError(
            f"A tool's name is at most {TOOL_NAME_CHARS} characters; {name!r} is {len(name)}."
        )
    return name


def check_image(raw: Any) -> str:
    """``raw`` as the picture a canvas's tile draws, or a 400 naming why.

    A picture is a data URL — an inline image the list already holds, never something a device has to
    fetch — and an empty string clears it, which is how a canvas goes back to its own mark.
    """
    if not isinstance(raw, str):
        raise CanvasError("A canvas's image is an inline picture, as a data URL.")
    if not raw:
        return ""
    if len(raw) > IMAGE_CHARS:
        raise CanvasError(
            f"A canvas's image is at most {IMAGE_CHARS // 1024} KB; this one is "
            f"{(len(raw) + 1023) // 1024} KB."
        )
    if not raw.startswith("data:image/") or ";base64," not in raw:
        raise CanvasError("A canvas's image is an inline picture, as a data URL.")
    return raw


def check_mark(raw: Any) -> str:
    """``raw`` as the mark a canvas's row draws, or a 400 naming why.

    A mark is one lucide icon's name — lower case and hyphenated, as lucide writes it — or one emoji,
    which is any short run of characters holding no letter or digit in any script, and no space. An
    empty string clears it, which is how a canvas goes back to the app's own frame mark.

    The vocabulary is the app's rather than this store's: the icons it can draw move with its own
    dependency, so a list of names kept here would refuse a name after an upgrade. A record naming one
    the app's build doesn't carry draws the frame mark, which is the same place a canvas with no mark
    starts from.
    """
    if not isinstance(raw, str):
        raise CanvasError("A canvas's mark is one icon's name or one emoji; this one is not text.")
    if not raw:
        return ""
    if len(raw) > MARK_CHARS:
        raise CanvasError(
            f"A canvas's mark is one icon's name or one emoji; this one is {len(raw)} characters."
        )
    if MARK_NAME.match(raw):
        return raw
    if any(character.isalnum() or character.isspace() for character in raw):
        raise CanvasError(
            "A canvas's mark is one icon's name, as lucide writes it, or one emoji — not a word."
        )
    return raw


def declarable(name: Any) -> bool:
    """Whether a version may declare ``name``: ``_tool_name``'s rule, asked as a question."""
    try:
        _tool_name(name)
    except CanvasError:
        return False
    return True


def _tools(raw: Any) -> Optional[str]:
    """A declared consent list as it is stored: names, deduplicated, in the order they were asked.

    Every name is held to the one rule for a tool's name, and the list to ``TOOLS_MAX``: a version's
    list is what its page may call, and each name becomes an option row, a dialog and a grant, so a
    name nothing could ever call — or a list no sheet could draw — is refused here rather than
    stored as a promise the app can't keep.
    """
    if raw is None:
        return None
    if not isinstance(raw, list):
        raise CanvasError("tools must be a list of tool names.")
    if len(raw) > TOOLS_MAX:
        raise CanvasError(
            f"A version declares at most {TOOLS_MAX} tools; this one declares {len(raw)}."
        )
    names = list(dict.fromkeys(_tool_name(name) for name in raw))
    return json.dumps(names)


def _apply(html: str, edits: List[Any]) -> str:
    """The document with every find and replace pair applied in order.

    Each ``find`` has to match exactly once: a pair matching none or several writes nothing at all,
    since a page that landed half-way is a change nobody asked for. A refusal names the pair by its
    1-based place and how many the edit holds.
    """
    for index, pair in enumerate(edits, start=1):
        if not isinstance(pair, dict):
            raise CanvasError(f"Edit {index} of {len(edits)} is not a find and replace pair.")
        find, replace = pair.get("find"), pair.get("replace")
        if not isinstance(find, str) or not find:
            raise CanvasError(f"Edit {index} of {len(edits)} needs a find: the text to look for.")
        if not isinstance(replace, str):
            raise CanvasError(
                f'Edit {index} of {len(edits)} needs a replace: what stands in its place, or "" to '
                "cut it."
            )
        count = html.count(find)
        if count != 1:
            raise CanvasError(
                f'Edit {index} of {len(edits)}: "{find}" matches {count} times; an edit needs '
                "exactly one."
            )
        html = html.replace(find, replace, 1)
    return html


def write(
    path: Path,
    canvas_id: str,
    html: Any,
    title: Optional[Any] = None,
    tools: Any = None,
    image: Any = None,
    fields: Optional[Dict[str, Any]] = None,
    widget_html: Any = _UNSET,
    widget_meta: Any = _UNSET,
    settle: Optional[Callable[[sqlite3.Connection, int], None]] = None,
) -> Dict[str, Any]:
    """Stores a write as the canvas's next version, and answers the canvas as it now is.

    A write is one version: the whole document, scanned, stored, and the record's version moved on
    in the same transaction. Only the newest ``KEEP_VERSIONS`` are kept, and an older one going is
    the oldest version's row — never the one the record points at, which is what a canvas is. A title
    writes the canvas's and its chat's together, so a rename is one name. A picture is the record's
    rather than the version's — it is what the list draws — and a write that names none leaves the
    one it had.

    ``fields`` are the per-version fields this version carries beyond its document and the tools it
    declares — none a write names today; a build's publish carries the requests it took and its
    summary here (ADR 0170). The tools have their own door: a ``tools`` among the fields is refused.

    ``settle`` runs inside the write's own transaction with the version's number, so what it records
    lands with the version or, where it raises, neither does.
    """
    return _commit(
        path,
        canvas_id,
        html=html,
        title=title,
        image=image,
        tools=tools,
        fields=fields,
        widget_html=widget_html,
        widget_meta=widget_meta,
        settle=settle,
    )


def edit(
    path: Path,
    canvas_id: str,
    edits: Any,
    tools: Any = None,
    fields: Optional[Dict[str, Any]] = None,
    widget_html: Any = _UNSET,
    widget_meta: Any = _UNSET,
) -> Dict[str, Any]:
    """Changes a canvas by find and replace, stored as one version, and answers it as it now is.

    Every pair is applied in order to the version the user is looking at, and that version is read
    inside the transaction the edit writes in — so an undo landing between the two can't be reverted
    by an edit built from the version it walked off. The version carries the tools it declared
    forward unless this edit declares its own.

    ``fields`` are the per-version fields this version carries beyond its document and the tools it
    declares, as for a write — the tools among them refused, the call's own read instead.
    """
    if not isinstance(edits, list) or not edits:
        raise CanvasError("edits must be a list of find and replace pairs.")
    return _commit(
        path,
        canvas_id,
        edits=edits,
        tools=tools,
        fields=fields,
        widget_html=widget_html,
        widget_meta=widget_meta,
    )


def _commit(
    path: Path,
    canvas_id: str,
    *,
    html: Any = None,
    edits: Optional[List[Any]] = None,
    tools: Any = None,
    fields: Optional[Dict[str, Any]] = None,
    title: Optional[Any] = None,
    image: Any = None,
    widget_html: Any = _UNSET,
    widget_meta: Any = _UNSET,
    settle: Optional[Callable[[sqlite3.Connection, int], None]] = None,
) -> Dict[str, Any]:
    """One version, written under the store's write lock, and the canvas as it now is."""
    named = title_of(title) if isinstance(title, str) and title.strip() else None
    pictured = check_image(image) if image is not None else None
    carried = {name: value for name, value in (fields or {}).items() if value is not None}
    with _writing(path) as conn:
        now = int(time.time() * 1000)
        # Read under the write lock: two writers racing here would otherwise both take the same
        # number, and the second would fail on the versions' primary key.
        found = _record(conn, canvas_id)
        if found is None:
            raise CanvasError("There is no such canvas.", 404)
        if "tools" in carried:
            raise CanvasError(
                "A version's tools are the call's own; its fields are the data a build publishes."
            )
        if "widget_html" in carried or "widget_meta" in carried:
            raise CanvasError(
                "A version's widget is the call's own; its fields are the data a build publishes."
            )
        if carried:
            carried_columns = {row[1] for row in conn.execute("PRAGMA table_info(canvas_versions)")}
            for name in carried:
                if name in COMMIT_COLUMNS or name not in carried_columns:
                    raise CanvasError(
                        f"A version's fields are the columns a build publishes beside the "
                        f"document's own four; {name!r} is not one."
                    )
        if tools is not None:
            carried["tools"] = _tools(tools)
        pointer = _version(conn, canvas_id, found["version"]) if found["version"] > 0 else None
        if edits is None:
            document = html
        else:
            # An edit is built from the version the record points at, read here rather than before
            # the transaction: an undo landing in between would otherwise be silently reverted.
            if pointer is None or not pointer["html"]:
                raise CanvasError("This canvas has no document yet: write it with canvas_write first.")
            document = _apply(pointer["html"], edits)
            if "tools" not in carried:
                carried["tools"] = json.dumps(pointer["tools"])
        scan(document)
        if widget_html is _UNSET:
            if pointer is not None and pointer.get("widget_html"):
                carried["widget_html"] = pointer["widget_html"]
                meta = (
                    check_widget_meta(widget_meta)
                    if widget_meta is not _UNSET
                    else pointer["widget_meta"]
                )
                carried["widget_meta"] = json.dumps(meta)
            elif widget_meta is not _UNSET:
                raise CanvasError("widget_meta requires a widget document.")
        elif widget_html is not None and widget_html != "":
            scan_widget(widget_html)
            meta = check_widget_meta(None if widget_meta is _UNSET else widget_meta)
            carried["widget_html"] = widget_html
            carried["widget_meta"] = json.dumps(meta)
        number = _store(conn, found, document, carried, now, named, pictured)
        if settle is not None:
            settle(conn, number)
        answer = _written(conn, found, number, document, carried, now, named, pictured)
    if named:
        # The version is stored either way: a chat this can't rename is a title that lags, not a
        # write that failed.
        try:
            chats.set_title(path, found["chat_id"], named)
        except Exception:
            logger.debug("gots: couldn't rename %s's chat", canvas_id, exc_info=True)
    events.note("canvas", found["session_id"], path, True)
    return answer


def note_widget_moved(conn: sqlite3.Connection, canvas_id: str) -> None:
    """Marks ``canvas_id``'s widget for a nudge to the phones that pin it, sent once the caller's
    write commits. Any kept version with a widget counts, so a phone hears of its removal too."""
    dirty = _dirty_widgets.get()
    if dirty is None or canvas_id in dirty:
        return
    row = conn.execute(
        "SELECT 1 FROM canvas_versions"
        " WHERE canvas_id = ? AND widget_html IS NOT NULL AND widget_html != '' LIMIT 1",
        (canvas_id,),
    ).fetchone()
    if row is not None:
        dirty.add(canvas_id)


def _notify_widget_refresh(path: Path, canvas_id: str) -> None:
    """Best-effort coalesced silent FCM nudge for pinned Android widgets of ``canvas_id``."""
    try:
        from . import push

        push.widget_refresh(path, canvas_id)
    except Exception:
        logger.debug("gots: couldn't schedule widget refresh push for %s", canvas_id, exc_info=True)


def _store(
    conn: sqlite3.Connection,
    found: Dict[str, Any],
    document: str,
    carried: Dict[str, Any],
    now: int,
    named: Optional[str] = None,
    pictured: Optional[str] = None,
) -> int:
    """Stores ``document`` as the version after the one ``found`` points at, inside the caller's
    write lock, and answers its number: the record moved onto it and the oldest past
    ``KEEP_VERSIONS`` let go of."""
    canvas_id = found["id"]
    # The versions above the one the record points at. An undo and a restore both write above it now
    # (ADR 0177), so there are none — except where an older plugin's undo moved the pointer back and
    # left them unreachable; a write replaces that history rather than sitting on top of it, or a
    # later undo would land on the page the user rejected.
    conn.execute(
        "DELETE FROM canvas_versions WHERE canvas_id = ? AND version > ?",
        (canvas_id, found["version"]),
    )
    number = found["version"] + 1
    columns = [*COMMIT_COLUMNS, *carried]
    conn.execute(
        f"INSERT INTO canvas_versions ({', '.join(columns)}) "
        f"VALUES ({', '.join('?' * len(columns))})",
        [canvas_id, number, document, now, *carried.values()],
    )
    conn.execute(
        """UPDATE canvases SET version = ?, at = ?, title = COALESCE(?, title),
                           image = COALESCE(?, image)
           WHERE id = ?""",
        (number, now, named, pictured, canvas_id),
    )
    conn.execute(
        "DELETE FROM canvas_versions WHERE canvas_id = ? AND version <= ?",
        (canvas_id, number - KEEP_VERSIONS),
    )
    note_widget_moved(conn, canvas_id)
    return number


def _written(
    conn: sqlite3.Connection,
    found: Dict[str, Any],
    number: int,
    document: str,
    carried: Dict[str, Any],
    now: int,
    named: Optional[str] = None,
    pictured: Optional[str] = None,
) -> Dict[str, Any]:
    """The canvas as a write just left it, read inside the write's own transaction."""
    restored_from = carried.get("restored_from")
    has_widget = bool(carried.get("widget_html"))
    widget_meta = normalize_widget_meta(carried.get("widget_meta")) if has_widget else None
    return _answer(
        conn,
        {
            **found,
            "title": named or found["title"],
            "version": number,
            "at": now,
            "has_widget": has_widget,
            "widget": widget_meta,
            **({"image": pictured} if pictured is not None else {}),
        },
        {
            "version": number,
            "html": document,
            "tools": json.loads(carried["tools"]) if carried.get("tools") else [],
            "written_at": now,
            **({"restored_from": restored_from} if restored_from is not None else {}),
            **(
                {"widget_html": carried["widget_html"], "widget_meta": widget_meta}
                if has_widget
                else {}
            ),
        },
        _undo_target(conn, found["id"], number, restored_from) is not None,
    )


def undo(path: Path, canvas_id: str, documents: bool = True) -> Dict[str, Any]:
    """Restores the version before the one drawn, and answers the canvas as the app draws it.

    Undo is a restore (``restore``): the version before is copied forward as a new one, so the page
    it walks off stays in the history rather than being lost to the next write. "Before" skips what
    a restore stands for — an undo of "version 9, restored from 3" restores the version under 3 —
    so undoing again walks further back instead of toggling. A canvas at its first kept version has
    nothing under it, and one with a build open is refused, as a restore is.
    """
    return _restore(path, canvas_id, None, documents)


def version_of(path: Path, canvas_id: str, number: Any) -> Dict[str, Any]:
    """One kept version of a canvas, as a preview draws it: its page, the tools it declared, the
    build fields it carries and whether it is the one the canvas draws now.

    A version past the newest ``KEEP_VERSIONS`` is gone, and so is one an older plugin's undo left
    above the pointer and the next write deleted; both answer 404 with the words the app shows.
    """
    wanted = _number(number)
    if not canvas_id or not path.exists():
        raise CanvasError("There is no such canvas.", 404)
    # One snapshot for both reads: `current` compares the two, and a write landing between them
    # would call the version that just became current an old one.
    with _reading(path) as conn:
        found = _record(conn, canvas_id)
        if found is None:
            raise CanvasError("There is no such canvas.", 404)
        version = _version(conn, canvas_id, wanted)
    if version is None:
        raise CanvasError(f"Version {wanted} is no longer kept.", 404)
    # The store version a page came from is the record's business, not a preview's: a version is
    # drawn with its page and its build fields (``_version``).
    version.pop("store_version", None)
    return {**version, "current": wanted == found["version"]}


def restore(path: Path, canvas_id: str, number: Any, documents: bool = True) -> Dict[str, Any]:
    """Copies a kept version forward as the canvas's next one, and answers the canvas as it now is.

    Nothing is deleted: the version the canvas drew stays under the copy, so a restore is itself
    undone by restoring that one. A restore while a build is open is refused, since the build was
    seeded with the page it is changing and would publish over the restore, and so is a restore of
    the version already drawn, which would copy nothing. On a canvas whose requests are builds the
    copy is recorded in the lane (``builds.record_restore``), so the lane draws it where it happened
    and the next build's seed reads its summary.
    """
    return _restore(path, canvas_id, _number(number), documents)


def _restore(
    path: Path, canvas_id: str, number: Optional[int], documents: bool
) -> Dict[str, Any]:
    """Copies version ``number`` forward — or, for None, the one an undo of the drawn version
    restores — with every read it is built on taken under the one write lock."""
    if not path.exists():
        raise CanvasError("There is no such canvas.", 404)
    from . import builds as _builds

    with _writing(path) as conn:
        now = int(time.time() * 1000)
        found = _record(conn, canvas_id)
        if found is None:
            raise CanvasError("There is no such canvas.", 404)
        if number is None:
            drawn = found["version"]
            number = _undo_target(conn, canvas_id, drawn, _restored_from(conn, canvas_id, drawn))
            if number is None:
                raise CanvasError("This canvas has no earlier version to undo to.", 409)
        source = _restorable(conn, found, number)
        # The source passed `scan` when it was written, so the copy is not scanned again.
        carried: Dict[str, Any] = {
            "tools": json.dumps(source["tools"]),
            "restored_from": number,
            "summary": f"Restored version {number}.",
        }
        if source.get("flag"):
            carried["flag"] = source["flag"]
        if source.get("widget_html"):
            carried["widget_html"] = source["widget_html"]
            restored_meta = dict(source.get("widget_meta") or check_widget_meta(None))
            # Preserve the user's chosen refresh interval across Undo/Restore so history moves the
            # document without reverting a settings choice.
            if found.get("widget") and isinstance(found["widget"].get("refresh_minutes"), int):
                restored_meta["refresh_minutes"] = found["widget"]["refresh_minutes"]
            carried["widget_meta"] = json.dumps(restored_meta)
        stored = _store(conn, found, source["html"], carried, now)
        # The record's `source` is the store version of the page at the pointer, so a restore moves
        # it with the page it copies. Without that, an undo of a Gallery update leaves the canvas
        # drawing the old page while claiming the store's newer one, and `gallery.check` never
        # offers that update again (ADR 0181). A page a bot wrote has no `store_version`: the offer
        # stands, as a build's edit does not clear it.
        arrived = found["source"]
        came_from = source.get("store_version")
        if arrived and came_from:
            arrived = {**arrived, "version": came_from}
            conn.execute(
                "UPDATE canvases SET source = ? WHERE id = ?", (json.dumps(arrived), canvas_id)
            )
        if found["builds"]:
            _builds.record_restore(conn, canvas_id, number, stored, carried["summary"], now)
        answer = _written(
            conn, {**found, "source": arrived}, stored, source["html"], carried, now
        )
        if documents:
            # The whole-array read, bounded as the GET's is, from the snapshot the version was
            # written in: an app from before the paged route can only hold what the old cap was.
            answer["data"] = canvas_docs.upto(conn, canvas_id, LEGACY_DATA_BYTES)
    events.note("canvas", found["session_id"], path, True)
    return answer


def take_update(
    path: Path,
    canvas_id: str,
    *,
    html: str,
    tools: List[str],
    source: GallerySource,
    expected: GallerySource,
    widget_html: Optional[str] = None,
    widget_meta: Optional[Dict[str, Any]] = None,
    recordings: Optional[List[tuple]] = None,
) -> Dict[str, Any]:
    """A newer Gallery page written as the canvas's next version, and the canvas as it now is.

    The page is scanned inside this seam's own lock, as ``write`` scans one, so its promise doesn't
    rest on the caller having read the package first. The canvas is foreign again, since the code it
    now runs is code nobody here has read; its title, picture, data and memory stay the user's.
    ``recordings`` are the package's own documents (``recordings.read``), stored in the same
    transaction, so a page never lands without the sound it plays.
    Refused while a build is open, as a restore is, and where the record's source moved since the
    caller read it (``expected``), so two updates can't both land.
    """
    from . import builds as _builds

    with _writing(path) as conn:
        now = int(time.time() * 1000)
        found = _record(conn, canvas_id)
        if found is None:
            raise CanvasError("There is no such canvas.", 404)
        if not found["source"]:
            raise CanvasError("This canvas didn't come from the Gallery.", 409)
        if found["source"] != expected:
            raise CanvasError(
                "This canvas changed while it was being updated. Try again.",
                409,
                "canvas_update_stale",
            )
        if _builds.has_open(conn, canvas_id):
            raise CanvasError(
                "A build is working on this canvas. Update it once the build has finished.",
                409,
                "canvas_busy",
            )
        scan(html)
        summary = f"Updated from the Gallery to version {source['version']}."
        carried: Dict[str, Any] = {
            "tools": json.dumps(tools),
            "summary": summary,
            "store_version": source["version"],
        }
        if widget_html:
            scan_widget(widget_html)
            carried["widget_html"] = widget_html
            carried["widget_meta"] = json.dumps(check_widget_meta(widget_meta))
        else:
            pointer = _version(conn, canvas_id, found["version"])
            if pointer is not None and pointer.get("widget_html"):
                carried["widget_html"] = pointer["widget_html"]
                carried["widget_meta"] = json.dumps(pointer["widget_meta"])
        stored = _store(conn, found, html, carried, now)
        conn.execute(
            "UPDATE canvases SET source = ?, foreign_page = 1 WHERE id = ?",
            (json.dumps(source), canvas_id),
        )
        if found["builds"]:
            _builds.record_update(conn, canvas_id, stored, source["version"], summary, now)
        # The answer is the record as the write left it, read here rather than patched by hand: the
        # app suppresses its notice from `source.version`, so the answer and the record must be one.
        answer = _written(conn, _record(conn, canvas_id) or found, stored, html, carried, now)
        _put_docs(conn, canvas_id, recordings or [], now)
    events.note("canvas", found["session_id"], path, True)
    if recordings:
        _moved()
        _noted(path, found["session_id"])
    return answer


def _number(value: Any) -> int:
    """A version number as a route names it: a whole number from 1, refused in words otherwise."""
    try:
        number = int(value)
    except (TypeError, ValueError):
        number = 0
    if isinstance(value, bool) or number < 1 or str(value).strip() != str(number):
        raise CanvasError(f"A version is a whole number from 1; {value!r} is not one.")
    return number


def _restorable(conn: sqlite3.Connection, found: Dict[str, Any], number: int) -> Dict[str, Any]:
    """The kept version a restore copies, read under the write lock, or the refusal that stops it.

    A version that is gone answers 404 before an open build's 409: the version being gone is the
    answer the reader can act on, and it stays true once the build has finished (ADR 0177).
    """
    from . import builds as _builds

    canvas_id = found["id"]
    if number == found["version"]:
        raise CanvasError(f"Version {number} is the one this canvas draws now.", 409)
    source = _version(conn, canvas_id, number)
    if source is None or not source["html"]:
        raise CanvasError(f"Version {number} is no longer kept.", 404)
    if _builds.has_open(conn, canvas_id):
        raise CanvasError(
            "A build is working on this canvas. Restore a version once it has finished.", 409
        )
    return source


def _flag(value: Any, field: str) -> bool:
    if not isinstance(value, bool):
        raise CanvasError(f"A canvas's {field} is true or false; this one is {value!r}.")
    return value


def update(path: Path, canvas_id: str, body: Any) -> Dict[str, Any]:
    """Changes a canvas's name and its place in the list, and answers its record as it now is.

    The record is the host's, not the app's: a device that pins a canvas and one that hides it
    write one record, so every device draws the same list. A title renames the chat too — a canvas
    and its thread are one name, as ``_commit`` writes them — and ``chats.set_title`` keeps
    ``titleEdited``, so Hermes's auto-title never takes the canvas's name away.

    ``vault`` is the canvas's own backup switch (``canvas_vault``): a flag of the record like the
    other two, so the device that turned it on and the host that writes the notes agree about which
    canvas is copied, and a second device draws the same answer.

    The answer is the record alone: a name or a place is not the page, and a screen that changed one
    already holds the version it draws, so it keeps its document rather than reading 256 KB back.
    A body naming none of them is nobody's change; a flag that isn't a boolean or a title that
    isn't a line of text is refused rather than stored, since a record the app can't draw is worse
    than a refusal it can show. The record's clock moves on the host's, taken under the write lock
    like every other write here, since the list is ordered by it.
    """
    if not any(
        field in body
        for field in (
            "title",
            "pinned",
            "archived",
            "vault",
            "image",
            "mark",
            "foreign",
            "widget_refresh_minutes",
        )
    ):
        raise CanvasError(
            "A canvas's update names what changes: a title, pinned, archived, vault, image, mark, "
            "foreign, or widget_refresh_minutes."
        )
    changes: Dict[str, Any] = {}
    if "foreign" in body:
        # The user's "Trust this canvas": a mark only a page's arrival sets — an import
        # (``canvas_transfer.import_``) or a Gallery update (``take_update``) — and only the user
        # takes away.
        if body["foreign"] is not False:
            raise CanvasError(
                "A canvas becomes foreign only when a page arrives from outside, by an import or a "
                "Gallery update; trusting one is foreign false."
            )
        changes["foreign_page"] = 0
    if "title" in body:
        if not isinstance(body["title"], str) or not body["title"].strip():
            raise CanvasError("A canvas's title is a line of text; this one is blank.")
        changes["title"] = title_of(body["title"])
    for field in ("pinned", "archived", "vault"):
        if field in body:
            changes[field] = _flag(body[field], field)
    if "image" in body:
        changes["image"] = check_image(body["image"])
    if "mark" in body:
        changes["mark"] = check_mark(body["mark"])
    widget_refresh: Optional[int] = None
    if "widget_refresh_minutes" in body:
        widget_refresh = check_widget_meta({"refresh_minutes": body["widget_refresh_minutes"]})[
            "refresh_minutes"
        ]
    with _writing(path) as conn:
        found = _record(conn, canvas_id)
        if found is None:
            raise CanvasError("There is no such canvas.", 404)
        if widget_refresh is not None:
            row = (
                conn.execute(
                    "SELECT (widget_html IS NOT NULL AND widget_html != ''), widget_meta"
                    " FROM canvas_versions WHERE canvas_id = ? AND version = ?",
                    (canvas_id, found["version"]),
                ).fetchone()
                if found["version"] > 0
                else None
            )
            if row is None or not row[0]:
                raise CanvasError("This canvas has no widget.", 400, "no_widget")
            updated_meta = {
                **normalize_widget_meta(row[1]),
                "refresh_minutes": widget_refresh,
            }
            conn.execute(
                "UPDATE canvas_versions SET widget_meta = ? WHERE canvas_id = ? AND version = ?",
                (json.dumps(updated_meta), canvas_id, found["version"]),
            )
            note_widget_moved(conn, canvas_id)
        now = int(time.time() * 1000)
        # COALESCE: a body changes only the fields it names, so a pin never clears a title. A field
        # that is cleared is cleared by an empty string rather than a null, which is the one thing
        # COALESCE can tell from "not named" (`_image`, `_mark`).
        conn.execute(
            """UPDATE canvases
               SET title = COALESCE(?, title), pinned = COALESCE(?, pinned),
                   archived = COALESCE(?, archived), vault = COALESCE(?, vault),
                   image = COALESCE(?, image), mark = COALESCE(?, mark),
                   foreign_page = COALESCE(?, foreign_page), at = ?
               WHERE id = ?""",
            (
                changes.get("title"),
                changes.get("pinned"),
                changes.get("archived"),
                changes.get("vault"),
                changes.get("image"),
                changes.get("mark"),
                changes.get("foreign_page"),
                now,
                canvas_id,
            ),
        )
        if changes.get("foreign_page") == 0:
            # A trusted page reads the bot's own freely, so the answers it was given as a foreign
            # one mean nothing now, and kept they would come back with the mark.
            conn.execute(
                "DELETE FROM canvas_grants WHERE canvas_id = ? AND tool IN (%s)"
                % ",".join("?" * len(page_calls.HOST_SHAPES)),
                (canvas_id, *map(page_calls.host_grant, page_calls.HOST_SHAPES)),
            )
            note_widget_moved(conn, canvas_id)
        answer = _record(conn, canvas_id) or found
        # Whether a version sits under the drawn one rides the answer: the record alone would read as
        # a canvas with nothing to undo, and the screen would lose its Undo until the next read.
        drawn = answer["version"]
        under = _undo_target(conn, canvas_id, drawn, _restored_from(conn, canvas_id, drawn))
        answer["can_undo"] = under is not None
        answer["kept_from"] = _kept_from(conn, canvas_id)
    named = changes.get("title")
    if named:
        # A chat this can't rename is a title that lags, not an update that failed.
        try:
            chats.set_title(path, found["chat_id"], named)
        except Exception:
            logger.warning("gots: renamed %s but not its chat", canvas_id, exc_info=True)
    events.note("canvas", found["session_id"], path, True)
    return answer


def _erase(conn: sqlite3.Connection, canvas_id: str) -> None:
    conn.execute("DELETE FROM canvases WHERE id = ?", (canvas_id,))
    conn.execute("DELETE FROM canvas_versions WHERE canvas_id = ?", (canvas_id,))
    conn.execute("DELETE FROM canvas_docs WHERE canvas_id = ?", (canvas_id,))
    conn.execute("DELETE FROM canvas_grants WHERE canvas_id = ?", (canvas_id,))
    conn.execute(
        "DELETE FROM canvas_build_steps WHERE build_id IN"
        " (SELECT id FROM canvas_builds WHERE canvas_id = ?)",
        (canvas_id,),
    )
    conn.execute("DELETE FROM canvas_builds WHERE canvas_id = ?", (canvas_id,))


def delete(
    path: Path, canvas_id: str, *, home: Path, db: Any = None
) -> Dict[str, Any]:
    """Takes a canvas out of the store, and ends the thread and the Hermes session it was made in.

    A canvas deleted on one device has to be gone on every one, so this is the host's record first:
    the row and its versions, documents and grants in one transaction. The event is noted as soon as
    it is — the record is gone and every device's list has to hear it — and the session's own end
    (``cleanup.end_session``: the chat as a tombstone, Hermes's session, the attachments folder)
    follows, so nothing a device waits on holds its row in the list.

    The session end is best effort and never fails the delete: a store this can't reach is a
    session left behind rather than a canvas the user still sees.
    """
    with _writing(path) as conn:
        found = _record(conn, canvas_id)
        if found is None:
            raise CanvasError("There is no such canvas.", 404)
        now = int(time.time() * 1000)
        # Before the erase: whether there was a widget is read from the versions it takes.
        note_widget_moved(conn, canvas_id)
        _erase(conn, canvas_id)
    # A queued turn for this canvas would be posted to a session that is about to be gone.
    try:
        outbox.drop(path, found["session_id"])
    except Exception:
        logger.debug("gots: couldn't drop %s's queued turns", found["session_id"], exc_info=True)
    events.note("canvas", found["session_id"], path, True)
    _close_folder(home, canvas_id)
    try:
        cleanup.end_session(path, found["chat_id"], found["session_id"], home, db, now)
    except Exception:
        logger.debug("gots: couldn't end %s's session", found["session_id"], exc_info=True)
    return {"deleted": True, "id": canvas_id}


# --- the canvas's folder --------------------------------------------------------------------------


def folder_of(home: Path, canvas_id: str) -> Path:
    """A canvas's own folder, under the plugin's data directory."""
    return data_dir(home) / FOLDER / canvas_id


def _open_folder(home: Path, canvas_id: str) -> None:
    try:
        folder_of(home, canvas_id).mkdir(parents=True, exist_ok=True)
    except OSError:
        logger.debug("gots: couldn't make %s's folder", canvas_id, exc_info=True)


def _close_folder(home: Path, canvas_id: str) -> None:
    shutil.rmtree(folder_of(home, canvas_id), ignore_errors=True)


def _folder_bytes(folder: Path, rewritten: str) -> int:
    return sum(
        one.stat().st_size
        for one in folder.rglob("*")
        if one.is_file() and one.name != rewritten
    )


def keep(path: Path, canvas_id: str, name: str, text: str) -> Path:
    """Writes one file in a canvas's folder, and answers where it landed.

    One file is capped at ``FILE_BYTES`` and the folder whole at ``FOLDER_BYTES``, each refused in
    words naming the cap: a build's files are the draft, its plans, its tests and its memory, and a
    canvas that could grow without end would be a host that filled its disk. A name is one plain
    file name — the plugin's own, never a page's — so no write lands outside the folder. The cap
    is read and spent under the store's write lock, the way every write here is, so two builds
    writing one folder both answer the cap; and a canvas the store doesn't hold has no folder to
    write in.
    """
    if (
        not name
        or name in {".", ".."}
        or "\x00" in name
        or name != Path(name).name
        or len(name) > FILE_NAME_CHARS
    ):
        raise CanvasError(
            f"A canvas folder's file is one plain name of at most {FILE_NAME_CHARS} characters; "
            f"{name!r} is not one."
        )
    if not isinstance(text, str):
        raise CanvasError("A canvas folder's file is text.")
    weighed = len(text.encode("utf-8"))
    if weighed > FILE_BYTES:
        raise CanvasError(
            f"{name} is {_cap(weighed)} and one file in a canvas's folder holds at most "
            f"{_cap(FILE_BYTES)}."
        )
    with _writing(path) as conn:
        if _record(conn, canvas_id) is None:
            raise CanvasError("There is no such canvas.", 404)
        folder = folder_of(home_of(path), canvas_id)
        held = _folder_bytes(folder, name)
        if held + weighed > FOLDER_BYTES:
            raise CanvasError(
                f"A canvas's folder holds at most {_cap(FOLDER_BYTES)}; {name} would take it to "
                f"{_cap(held + weighed)}. Take a file the build no longer needs out first."
            )
        try:
            folder.mkdir(parents=True, exist_ok=True)
            (folder / name).write_text(text, encoding="utf-8")
        except OSError as error:
            raise CanvasError(f"This host couldn't write {name} in the canvas's folder.") from error
    return folder / name


def draft(path: Path, canvas_id: str) -> Optional[str]:
    """The page a build of this canvas is writing, or None when no build has one open.

    The draft is a file of the canvas's folder, capped and deleted with the canvas like the rest of
    them: a build's writes land there rather than in a version, so a half-built page is never drawn
    and never published. A store this can't read is no draft, which is the safe way to be wrong.
    """
    return folder_text(path, canvas_id, DRAFT)


def folder_text(path: Path, canvas_id: str, name: str) -> Optional[str]:
    """One file of a canvas's folder as text, or None where there is none or it can't be read."""
    found = folder_of(home_of(path), canvas_id) / name
    try:
        return found.read_text(encoding="utf-8")
    except FileNotFoundError:
        return None
    except OSError:
        logger.debug("gots: couldn't read %s", found, exc_info=True)
        return None


def is_test(one: Any) -> bool:
    """What a test in ``TESTS`` is: an object with a string name and a string script."""
    return isinstance(one, dict) and isinstance(one.get("name"), str) and isinstance(one.get("script"), str)


def tests_of(path: Path, canvas_id: str) -> List[Dict[str, Any]]:
    """The tests a build's plan filed, each kept whole, and nothing that isn't one."""
    said = folder_text(path, canvas_id, TESTS)
    if not said:
        return []
    try:
        found = json.loads(said)
    except ValueError:
        logger.debug("gots: couldn't read %s's tests", canvas_id, exc_info=True)
        return []
    return [one for one in found if is_test(one)] if isinstance(found, list) else []


def drop_draft(path: Path, canvas_id: str) -> None:
    """Takes a published draft away: it is a version now, so the folder holds no second copy."""
    try:
        (folder_of(home_of(path), canvas_id) / DRAFT).unlink(missing_ok=True)
    except OSError:
        logger.debug("gots: couldn't take %s's draft away", canvas_id, exc_info=True)


class WidgetDraft(NamedTuple):
    """Staged widget state for an open build: ``state`` is ``'none'``, ``'written'``, or ``'removed'``."""

    state: str
    html: Optional[str] = None
    meta: Optional[Dict[str, Any]] = None


def widget_draft(path: Path, canvas_id: str) -> Optional[str]:
    """The widget document a build of this canvas is writing, or None when none is staged."""
    return folder_text(path, canvas_id, WIDGET_DRAFT)


def widget_meta_draft(path: Path, canvas_id: str) -> Optional[Dict[str, Any]]:
    """The widget metadata (or ``{"removed": True}``) staged by an open build, or None."""
    raw = folder_text(path, canvas_id, WIDGET_META_DRAFT)
    if not raw:
        return None
    try:
        parsed = json.loads(raw)
    except ValueError:
        logger.debug("gots: couldn't parse %s's widget meta draft", canvas_id, exc_info=True)
        return None
    return parsed if isinstance(parsed, dict) else None


def widget_draft_state(path: Path, canvas_id: str) -> WidgetDraft:
    """Single reader for an open build's staged widget state (``none``, ``written``, or ``removed``)."""
    meta = widget_meta_draft(path, canvas_id)
    if meta and meta.get("removed"):
        return WidgetDraft("removed")
    html = widget_draft(path, canvas_id)
    if html is not None:
        return WidgetDraft("written", html, normalize_widget_meta(meta))
    return WidgetDraft("none")


def drop_widget_draft(path: Path, canvas_id: str) -> None:
    """Removes staged widget draft files once a build publishes."""
    folder = folder_of(home_of(path), canvas_id)
    for name in (WIDGET_DRAFT, WIDGET_META_DRAFT):
        try:
            (folder / name).unlink(missing_ok=True)
        except OSError:
            logger.debug("gots: couldn't take %s's %s away", canvas_id, name, exc_info=True)


# --- the data ------------------------------------------------------------------------------------

def _documents(
    conn: sqlite3.Connection,
    canvas_id: str,
    collection: Optional[str] = None,
    doc_id: Optional[str] = None,
) -> List[Dict[str, Any]]:
    """A canvas's documents as one array — the whole of its data, one collection's or one
    document — which is what a read of the data hands the agent.

    The rule that reads them is ``canvas_docs``'s, so a document's shape and the order they come in
    are decided in one place rather than here. This is the agent's whole-array read, and it answers
    everything the canvas holds, because a short array is a wrong answer no caller could detect —
    the app reads a page at a time instead (``data_page``), which is a read that says where it ended.
    """
    return list(canvas_docs.each(conn, canvas_id, collection, doc_id=doc_id))


def _too_big(weighed: int, canvas_id: str, collection: Optional[str]) -> CanvasError:
    """The refusal one agent read past ``READ_MAX_BYTES`` is answered with.

    Built from the cap it broke, so the words move with the number, and naming the reads that do answer
    it: one collection, or a page of one through the paged route a device sweeps with. A short array
    would be a wrong answer no caller could detect, so a read past the bound is refused whole instead.
    """
    what = (
        f"the collection `{collection}` weighs"
        if collection is not None
        else "this canvas's data weighs"
    )
    narrowed = (
        "Read it a page at a time from the data route "
        f"(`/canvases/{canvas_id}/data/{collection}?after=`), or one document at a time by naming its "
        "`id`."
        if collection is not None
        else "Read one collection by naming it with `collection` — or a page of one at a time from the "
        f"data route (`/canvases/{canvas_id}/data/<collection>?after=`)."
    )
    return CanvasError(
        f"{TOOL_DATA_READ}: {what} {_cap(weighed)} and one answer carries at most "
        f"{_cap(READ_MAX_BYTES)}. {narrowed}"
    )


def data(
    path: Path,
    canvas_id: str,
    collection: Optional[str] = None,
    doc_id: Optional[str] = None,
) -> List[Dict[str, Any]]:
    """A canvas's documents — all of them, one collection's or one — ordered as the store keeps them.

    Read over a connection of its own, opened and closed like ``listing``. A canvas this store has
    never heard of is a 404, as it is for a write and for a read of the page: one rule for "there is
    no such canvas", whichever part of it was asked for.

    One answer carries at most ``READ_MAX_BYTES``: a canvas is capped at ``DATA_BYTES`` (64 MB) and this
    is the tool a model reads it with, so what is past the bound is refused whole — in words naming the
    collection read and the paged one — rather than handed over as an answer nobody can read or cut
    short into an array no caller could tell was short. The bound is what a whole canvas could hold
    before the cap moved, so a read that answered then still answers.
    """
    if not canvas_id or not path.exists():
        raise CanvasError("There is no such canvas.", 404)
    if collection is not None:
        collection = _name(collection, "collection")
    if doc_id is not None:
        doc_id = _name(doc_id, "id")
    conn = connect(path)
    try:
        if not _exists(conn, canvas_id):
            raise CanvasError("There is no such canvas.", 404)
        if doc_id is None:
            weighed = canvas_docs.weigh(conn, canvas_id, collection)
            if weighed > READ_MAX_BYTES:
                raise _too_big(weighed, canvas_id, collection)
        return _documents(conn, canvas_id, collection, doc_id)
    finally:
        conn.close()


def data_catalogue(path: Path, canvas_id: str) -> Dict[str, Any]:
    """A canvas's data by collection: what each one holds, how fresh it is, and what it all weighs.

    The read a sweep starts with — a device filling its own copy of a canvas — which says how many
    collections there are, how many documents each holds and the newest clock among them, and never
    a document: a collection's documents are read a page at a time afterwards. ``bytes`` is the
    measure the canvas's cap counts, so a reader comparing it to the cap gets the host's answer.

    Read over a connection of its own, and a canvas this store has never heard of is a 404, as it is
    for every other read of one.
    """
    if not canvas_id or not path.exists():
        raise CanvasError("There is no such canvas.", 404)
    conn = connect(path)
    try:
        if not _exists(conn, canvas_id):
            raise CanvasError("There is no such canvas.", 404)
        return canvas_docs.catalogue(conn, canvas_id)
    finally:
        conn.close()


def data_page(
    path: Path,
    canvas_id: str,
    collection: Any,
    after: Any = None,
    limit: Any = None,
    doc_id: Any = None,
) -> Dict[str, Any]:
    """One page of one collection, the key the next page starts after, and the collection's size.

    ``doc_id`` asks for that one document instead, in the same shape: how a device reads a document
    of a collection it didn't read ahead because of its weight.

    The page is a keyset on ``(collection, id)`` — the order every read here uses — so ``after``,
    the last id the caller holds, starts the page past it whether or not that document is still
    there, and a write or a remove between two pages moves neither. ``limit`` is ``PAGE_ROWS`` when
    the caller names none and is clamped to ``PAGE_MAX`` past it, both said in ``_limit``; the
    answer's ``count`` is the whole collection's, so a reader knows how far it has to go.

    A page asked for past the collection's end is an empty one with ``next`` null rather than an
    error, since a caller's key is a name and not a promise that the collection still holds it.
    """
    if not canvas_id or not path.exists():
        raise CanvasError("There is no such canvas.", 404)
    collection = _name(collection, "collection")
    after = _name(after, "id") if after else None
    doc_id = _name(doc_id, "id") if doc_id else None
    size = _limit(limit)
    conn = connect(path)
    try:
        if not _exists(conn, canvas_id):
            raise CanvasError("There is no such canvas.", 404)
        if doc_id is not None:
            return canvas_docs.one(conn, canvas_id, collection, doc_id)
        return canvas_docs.page(conn, canvas_id, collection, after, size)
    finally:
        conn.close()


def data_query(path: Path, canvas_id: str, args: Any) -> Dict[str, Any]:
    """One ``data.query`` call: a page's collection filtered, sorted and cut to a page by the host.

    The page names the collection and its spec — the tests, the sort and the page — and the store's
    own rule answers it (`canvas_docs.query`): one statement, so five thousand documents are read by
    the host rather than carried to the phone. A field's name, an op, a limit and an offset are the
    spec's to get wrong, and each is refused in words a page can act on.

    Read over a connection of its own, and a canvas this store has never heard of is a 404, as it is
    for every other read of one.
    """
    args = args if isinstance(args, dict) else {}
    spec = dict(args)
    spec["collection"] = _name(args.get("collection"), "collection")
    if not canvas_id or not path.exists():
        raise CanvasError("There is no such canvas.", 404)
    conn = connect(path)
    try:
        if not _exists(conn, canvas_id):
            raise CanvasError("There is no such canvas.", 404)
        return canvas_docs.query(conn, canvas_id, spec)
    finally:
        conn.close()


def _limit(value: Any) -> int:
    """How many documents one page may answer, from the ``limit`` a caller asked for.

    None is ``PAGE_ROWS``, the page a sweep reads without being told. Past ``PAGE_MAX`` the ask is
    clamped rather than refused, since the answer still says whether another page follows; below
    one, or not a whole number of documents at all, it is refused — a page of nothing is a caller's
    mistake, and guessing at "lots" would answer a page nobody asked for.
    """
    if value is None or value == "":
        return canvas_docs.PAGE_ROWS
    try:
        asked = int(value)
    except (TypeError, ValueError):
        asked = 0
    if asked < 1:
        raise CanvasError(
            f"A page's limit is a whole number of documents, from 1 to {canvas_docs.PAGE_MAX}."
        )
    return min(asked, canvas_docs.PAGE_MAX)


def _name(value: Any, what: str) -> str:
    """A collection or a document id as a page sends one: a short name, with no control character
    and no surrogate.

    The page names its own collections and documents, so these are checked rather than trusted: a
    name is what a JSON key and a URL can carry, and a newline or a NUL in one is a page writing
    something it didn't mean to. A surrogate code point is not text at all — it has no UTF-8 bytes —
    so a name holding one would fail where the store writes it rather than here.
    """
    if not isinstance(value, str) or not value:
        raise CanvasError(f"A document's {what} is a name of 1 to {NAME_CHARS} characters.")
    if len(value) > NAME_CHARS:
        raise CanvasError(
            f"A document's {what} is at most {NAME_CHARS} characters; this one is {len(value)}."
        )
    if any(ord(character) < 32 or ord(character) == 127 for character in value):
        raise CanvasError(f"A document's {what} can't hold a control character.")
    if any(0xD800 <= ord(character) <= 0xDFFF for character in value):
        raise CanvasError(
            f"A document's {what} can't hold a surrogate code point: it has no UTF-8 bytes, so the "
            "store could not keep it."
        )
    return value


def _json(doc: Any) -> str:
    """A document as it is stored, refusing what JSON can't carry rather than storing a surprise.

    ``allow_nan`` is off because ``NaN`` and ``Infinity`` are Python's and not JSON's: a page that
    read one back couldn't parse it.
    """
    try:
        return json.dumps(doc, allow_nan=False)
    except (TypeError, ValueError):
        raise CanvasError(
            "A document has to be JSON: a canvas's data is stored as JSON, so every value in a "
            "document has to be one."
        ) from None


def cap_words(size: int) -> str:
    """A byte cap as a refusal names it: whole MB where it is a whole number of them, else KB rounded up.

    Read off the constant rather than written into the sentence, so a cap that moves moves the words
    a write is refused in — a message naming a cap the host no longer enforces is a bot told a rule
    that isn't the one it was refused by.
    """
    if size and size % (1024 * 1024) == 0:
        return f"{size // (1024 * 1024)} MB"
    return f"{-(-size // 1024)} KB"


_cap = cap_words


def _stored_bytes(
    conn: sqlite3.Connection, canvas_id: str, collection: str, doc_id: str, value: str
) -> int:
    """A canvas's data in bytes, with one write counted in place of the row it replaces.

    Measured by SQLite from `canvas_docs.WEIGHT` — the one expression the catalogue's bytes, the
    legacy cut and `canvas_docs.weight` are all built from — so the cap bounds the answer a page is
    handed, not only the text inside it. A write onto a row already there counts that row once, as
    the document about to land, so an update that fits is never refused for the bytes it is about to
    release.
    """
    counted = conn.execute(
        f"""SELECT COALESCE(SUM({canvas_docs.WEIGHT}), 0)
            FROM canvas_docs WHERE canvas_id = ? AND NOT (collection = ? AND id = ?)""",
        (DOC_BYTES, canvas_id, collection, doc_id),
    ).fetchone()[0]
    return counted + canvas_docs.weight(conn, collection, doc_id, value)


def _moved() -> None:
    """A canvas's data has moved, so the vault's next tick looks again (``canvas_vault``).

    Every write and every remove of a document comes through here, whichever asked for it — a
    page's call, the agent's tool, the route a device posts — so one call site is the wake and no
    path can write a document the backup never hears about. Imported where it is used: the vault
    reads a canvas's documents and its records through this module.
    """
    from . import canvas_vault

    canvas_vault.wake()


def _noted(path: Path, session_id: str) -> None:
    """A canvas's data has moved, so every device with the canvas open hears it at once.

    A data write noted nothing, so a document a bot wrote from a chat or a routine reached an open
    page only when the device next read its lists. Its own kind, ``canvas_docs``, and not ``canvas``:
    a device reads a canvas's record and page again on every ``canvas`` change, and a page that saves
    as it is used would have every device fetching its whole page for each write. An app from before
    the kind ignores it. Forced past the throttle, as the record's own changes are: a write dropped
    inside the window could be the last one, and the device would sweep before it and never again.
    """
    events.note("canvas_docs", session_id, path, True)


def put_doc(path: Path, canvas_id: str, collection: Any, doc_id: Any, doc: Any) -> Dict[str, Any]:
    """Stores one document as the canvas's own, and answers it as it now is.

    A document is one row of its canvas's data: the last write wins, on the host's clock rather than
    anything the caller sent. Two caps are read under the write lock with this write counted in, so
    two writers racing can't both fit under either: the document's own, ``DOC_MAX_BYTES``, since a
    document is what one page draws and what one write costs, and the canvas's, ``DATA_BYTES``. A
    write past either is refused whole, naming the cap it broke, and leaves every document the
    canvas had where it was.
    """
    collection = _name(collection, "collection")
    doc_id = _name(doc_id, "id")
    value = _json(doc)
    with _writing(path) as conn:
        session_id = _session_of(conn, canvas_id)
        if session_id is None:
            raise CanvasError("There is no such canvas.", 404)
        # The clock is read under the lock, so `at` follows the order the writes landed in: two
        # racing writers can't store the later stamp first and be read as the older one.
        now = int(time.time() * 1000)
        weighed = canvas_docs.weight(conn, collection, doc_id, value)
        if weighed > DOC_MAX_BYTES:
            raise CanvasError(
                f"A document is capped at {_cap(DOC_MAX_BYTES)}; this one would be "
                f"{-(-weighed // 1024)} KB. Keep less in it, or split it across documents."
            )
        size = _stored_bytes(conn, canvas_id, collection, doc_id, value)
        if size > DATA_BYTES:
            raise CanvasError(
                f"A canvas's data is capped at {_cap(DATA_BYTES)}; this write would make it "
                f"{-(-size // 1024)} KB. Remove something first."
            )
        conn.execute(
            """INSERT INTO canvas_docs (canvas_id, collection, id, value, at)
               VALUES (?, ?, ?, ?, ?)
               ON CONFLICT(canvas_id, collection, id)
               DO UPDATE SET value = excluded.value, at = excluded.at""",
            (canvas_id, collection, doc_id, value, now),
        )
        note_widget_moved(conn, canvas_id)
    # The answer is the stored document read back, not the caller's object: what a page reads next
    # is exactly this, whatever it sent.
    _moved()
    _noted(path, session_id)
    return canvas_docs.stored(collection, doc_id, value, now)


def _put_docs(conn: sqlite3.Connection, canvas_id: str, docs: List[tuple], now: int) -> None:
    """``put_docs``'s writes and its two caps, inside a transaction the caller holds."""
    if not docs:
        return
    for collection, doc_id, value in docs:
        weighed = canvas_docs.weight(conn, collection, doc_id, value)
        if weighed > DOC_MAX_BYTES:
            raise CanvasError(
                f"A document is capped at {_cap(DOC_MAX_BYTES)}; {collection}/{doc_id} would be "
                f"{-(-weighed // 1024)} KB."
            )
        conn.execute(
            """INSERT INTO canvas_docs (canvas_id, collection, id, value, at)
               VALUES (?, ?, ?, ?, ?)
               ON CONFLICT(canvas_id, collection, id)
               DO UPDATE SET value = excluded.value, at = excluded.at""",
            (canvas_id, collection, doc_id, value, now),
        )
    size = conn.execute(
        f"SELECT COALESCE(SUM({canvas_docs.WEIGHT}), 0) FROM canvas_docs WHERE canvas_id = ?",
        (canvas_docs.DOC_BYTES, canvas_id),
    ).fetchone()[0]
    if size > DATA_BYTES:
        raise CanvasError(
            f"A canvas's data is capped at {_cap(DATA_BYTES)}; these documents would make it "
            f"{-(-size // 1024)} KB."
        )
    note_widget_moved(conn, canvas_id)


def put_docs(path: Path, canvas_id: str, docs: List[tuple]) -> int:
    """Stores many documents in one transaction — ``(collection, id, stored JSON)`` each, already
    checked by ``_name`` and ``_json`` — and answers how many landed.

    The same two caps ``put_doc`` holds, read once rather than once a document: each document
    against ``DOC_MAX_BYTES`` as it goes, and the canvas's whole data against ``DATA_BYTES`` after
    the last, so a batch past either is refused whole and leaves the canvas as it was.
    """
    with _writing(path) as conn:
        session_id = _session_of(conn, canvas_id)
        if session_id is None:
            raise CanvasError("There is no such canvas.", 404)
        _put_docs(conn, canvas_id, docs, int(time.time() * 1000))
    if docs:
        _moved()
        _noted(path, session_id)
    return len(docs)


def stored_docs(path: Path, canvas_id: str) -> List[tuple]:
    """A canvas's documents as the store keeps them, ``(collection, id, JSON)``, in the read's order:
    what a file carries, with no document parsed and written again on its way."""
    with _reading(path) as conn:
        return [
            (row[0], row[1], row[2])
            for row in conn.execute(
                f"SELECT collection, id, value FROM canvas_docs WHERE canvas_id = ? {canvas_docs.ORDER}",
                (canvas_id,),
            )
        ]


def stored_sizes(path: Path, canvas_id: str) -> List[tuple]:
    """``stored_docs`` with each JSON's length in bytes in its place, measured by SQLite, so a file
    can be weighed before any document is read."""
    with _reading(path) as conn:
        return [
            (row[0], row[1], row[2])
            for row in conn.execute(
                "SELECT collection, id, length(CAST(value AS BLOB)) FROM canvas_docs "
                f"WHERE canvas_id = ? {canvas_docs.ORDER}",
                (canvas_id,),
            )
        ]


def remove_doc(path: Path, canvas_id: str, collection: Any, doc_id: Any) -> Dict[str, Any]:
    """Takes one document out of a canvas's data, and answers whether there was one.

    Removing a document that isn't there is no error: a page asks again for a remove whose answer
    came slowly, and the second ask is the one that lands. A canvas this store has never heard of
    is still a 404, since no page of it can be open.
    """
    collection = _name(collection, "collection")
    doc_id = _name(doc_id, "id")
    with _writing(path) as conn:
        session_id = _session_of(conn, canvas_id)
        if session_id is None:
            raise CanvasError("There is no such canvas.", 404)
        removed = conn.execute(
            "DELETE FROM canvas_docs WHERE canvas_id = ? AND collection = ? AND id = ?",
            (canvas_id, collection, doc_id),
        ).rowcount
        if removed:
            note_widget_moved(conn, canvas_id)
    # A remove that found no row moved nothing, so the vault is not woken for it: a page asking
    # again for a remove whose answer came slowly would otherwise be a write every time it asks.
    if removed:
        _moved()
        _noted(path, session_id)
    return {"collection": collection, "id": doc_id, "removed": removed > 0}


def put_call(path: Path, canvas_id: str, args: Any) -> Dict[str, Any]:
    """One ``data.put`` call, as the page's route and the agent's tool both make it.

    The document is the call's whole point, so the key's presence decides — a stored null is a value
    a page wrote — and a call naming none is refused here rather than storing a null nobody wrote.
    """
    args = args if isinstance(args, dict) else {}
    if "doc" not in args:
        raise CanvasError("A write call needs the doc to store, or remove: true to remove one.")
    return put_doc(path, canvas_id, args.get("collection"), args.get("id"), args["doc"])


def remove_call(path: Path, canvas_id: str, args: Any) -> Dict[str, Any]:
    """One ``data.remove`` call, as the page's route and the agent's tool both make it."""
    args = args if isinstance(args, dict) else {}
    return remove_doc(path, canvas_id, args.get("collection"), args.get("id"))


def write_call(path: Path, canvas_id: str, args: Any) -> Dict[str, Any]:
    """The agent's one write tool: a document to store, or ``remove: true`` to take one out."""
    args = args if isinstance(args, dict) else {}
    if args.get("remove") is True:
        return remove_call(path, canvas_id, args)
    return put_call(path, canvas_id, args)


# --- the tools a version declares -----------------------------------------------------------------

# One order for every read, so the app's list of a canvas's answers is the same whichever read
# asks for it, and two tools landed together are still two rows a reader can follow. The clock rides
# every row: it is how the app tells which of two answers it holds is the later one.
_GRANTS = "SELECT tool, allowed, at FROM canvas_grants WHERE canvas_id = ? ORDER BY tool"


def declares(tools: Any, tool: str) -> bool:
    """Whether a version's declared list holds ``tool``.

    A version's list is the whole of what its page may ask the host for: a name outside it is
    refused before the user is asked anything, which is why the list is stored with the words of
    that version rather than read off the page (ADR 0114).
    """
    return isinstance(tools, list) and tool in tools


def _grants(conn: sqlite3.Connection, canvas_id: str) -> List[Dict[str, Any]]:
    """A canvas's answers, one per tool, over a connection the caller holds."""
    rows = conn.execute(_GRANTS, (canvas_id,)).fetchall()
    return [{"tool": tool, "allowed": bool(allowed), "at": at} for tool, allowed, at in rows]


def _tools_of(conn: sqlite3.Connection, canvas_id: str, version: int) -> List[str]:
    """The tools one version declared, over a connection the caller holds.

    Its own column and no document: these are two reads on the consent path, and a version's page is
    up to 256 KB that says nothing about what it may call.
    """
    row = conn.execute(
        "SELECT tools FROM canvas_versions WHERE canvas_id = ? AND version = ?", (canvas_id, version)
    ).fetchone()
    return json.loads(row[0]) if row and row[0] else []


def _granted(conn: sqlite3.Connection, canvas_id: str, tool: str) -> str:
    """The user's answer for ``tool`` on this canvas as a verdict: never asked is consent_required."""
    row = conn.execute(
        "SELECT allowed FROM canvas_grants WHERE canvas_id = ? AND tool = ?", (canvas_id, tool)
    ).fetchone()
    if row is None:
        return page_calls.CONSENT_REQUIRED
    return page_calls.ALLOWED if row[0] else page_calls.DENIED


def may_call(path: Path, canvas_id: str, tool: str) -> str:
    """What a page's call to ``tool`` may do, as one of ``page_calls``' verdicts.

    The two facts that decide it are read here rather than by the route: the current version must
    declare the tool, and the canvas's grant for it must say the user allowed it. A tool never asked
    about is ``consent_required`` rather than refused, since the page's first call is what raises the
    question. A canvas that isn't there raises, so the route answers 404 as it does for its data.

    An answer is the user's for a tool and not for a verb, so granting it lets the page both read and
    change what it names; the call's own ``write`` flag is the act lock's business, not this one's.
    """
    if not canvas_id or not path.exists():
        raise CanvasError("There is no such canvas.", 404)
    conn = connect(path)
    try:
        row = conn.execute("SELECT version FROM canvases WHERE id = ?", (canvas_id,)).fetchone()
        if row is None:
            raise CanvasError("There is no such canvas.", 404)
        if not declares(_tools_of(conn, canvas_id, row[0]), tool):
            return page_calls.NOT_DECLARED
        return _granted(conn, canvas_id, tool)
    finally:
        conn.close()


def may_read(path: Path, canvas_id: str, shape: str) -> str:
    """What a page's read of the bot's own ``shape`` may do, as one of ``page_calls``' verdicts.

    A page its own bot wrote reads the four host shapes freely, as it always has: the user asked
    the bot for the page. A foreign page — imported, or installed from the gallery — is code the
    user never asked anyone here to write, so its reads wait on the same answer a tool does, under
    the grant ``host.<shape>``. It reads the one column that decides it, never the record, since
    this runs on every host read of every canvas and a record carries the tile's picture.
    """
    if not canvas_id or not path.exists():
        raise CanvasError("There is no such canvas.", 404)
    conn = connect(path)
    try:
        row = conn.execute("SELECT foreign_page FROM canvases WHERE id = ?", (canvas_id,)).fetchone()
        if row is None:
            raise CanvasError("There is no such canvas.", 404)
        if not row[0]:
            return page_calls.ALLOWED
        return _granted(conn, canvas_id, page_calls.host_grant(shape))
    finally:
        conn.close()


def grant(path: Path, canvas_id: str, tool: Any, allow: Any) -> Dict[str, Any]:
    """Records the user's answer for one tool a canvas's page declares, and answers what it holds.

    A name that is not one is refused, and so is an answer for a tool this canvas never answered
    about and the version the user is looking at does not declare: an answer belongs to a question
    that version asked, and a name no page could ever call is no question at all. A row already
    recorded is another matter — the options list every answer the host holds, so a grant can be
    changed (at least revoked) after a later version stopped declaring its tool.

    The row outlives the version, so a page written again keeps the answers it was given, and the
    version's list is what still decides what may be called — a later version that stops declaring a
    tool can't call it, granted or not.

    The row comes back with every answer the canvas holds: the screen that asked draws the switch it
    flipped and the rest of its options without another read, and both are read in the one write's
    transaction, so the list is what that write left rather than what a later read happens to find.
    """
    if not isinstance(tool, str) or not tool:
        raise CanvasError("A grant names its tool: <server>.<tool>.")
    if not page_calls.is_host_grant(tool):
        _tool_name(tool)
    if not isinstance(allow, bool):
        raise CanvasError("A grant says whether the page may call the tool: allow true or false.")
    with _writing(path) as conn:
        found = _record(conn, canvas_id)
        if found is None:
            raise CanvasError("There is no such canvas.", 404)
        answered = conn.execute(
            "SELECT 1 FROM canvas_grants WHERE canvas_id = ? AND tool = ?", (canvas_id, tool)
        ).fetchone()
        # A foreign page's reads of the bot's own are asked about without being declared: every page
        # may make them, and only a foreign one has to be allowed to.
        host_read = found["foreign"] and page_calls.is_host_grant(tool)
        if (
            answered is None
            and not host_read
            and not declares(_tools_of(conn, canvas_id, found["version"]), tool)
        ):
            raise CanvasError(
                f"The version this canvas shows does not declare {tool!r}, so there is nothing to "
                "allow. Ask the bot to write a version that declares it."
            )
        # The host's clock, read under the lock, so the answers read in the order they were given.
        now = int(time.time() * 1000)
        conn.execute(
            """INSERT INTO canvas_grants (canvas_id, tool, allowed, at) VALUES (?, ?, ?, ?)
               ON CONFLICT(canvas_id, tool)
               DO UPDATE SET allowed = excluded.allowed, at = excluded.at""",
            (canvas_id, tool, 1 if allow else 0, now),
        )
        note_widget_moved(conn, canvas_id)
        row = {"tool": tool, "allowed": allow, "at": now}
        return {"grant": row, "grants": _grants(conn, canvas_id)}


def _insert(path: Path, found: Dict[str, Any]) -> None:
    conn = connect(path)
    try:
        conn.execute(
            """INSERT INTO canvases (id, title, session_id, chat_id, version, pinned, archived, at,
                                     created_at, builds, foreign_page, mark, source)
               VALUES (?, ?, ?, ?, 0, 0, 0, ?, ?, ?, ?, ?, ?)""",
            (
                found["id"],
                found["title"],
                found["session_id"],
                found["chat_id"],
                found["at"],
                found["at"],
                1 if found.get("builds") else 0,
                1 if found.get("foreign") else 0,
                found.get("mark"),
                json.dumps(found["source"]) if found.get("source") else None,
            ),
        )
    finally:
        conn.close()


def admit(
    path: Path,
    *,
    bot_id: Optional[str],
    title: str,
    builds: bool,
    foreign: bool = False,
    mark: Optional[str] = None,
    source: Optional[GallerySource] = None,
    choice: Any = None,
    opener: Optional[str] = None,
    chat_id: Optional[str] = None,
) -> Dict[str, Any]:
    """A canvas born: its chat, its record and its folder, and the record as it was made.

    The one place a canvas row is made, so a column a new canvas carries has one insert. A canvas
    only an import makes is ``foreign`` from its first row, never marked after. A record that can't
    be made takes its chat back with it, so a failed birth leaves nothing behind.
    """
    now = int(time.time() * 1000)
    canvas_id = str(uuid.uuid4())
    opened, session_id = new_chats.open_thread(
        path, bot_id, choice, opener=opener, title=title, canvas_id=canvas_id, chat_id=chat_id
    )
    found = {
        "id": canvas_id,
        "title": title,
        "session_id": session_id,
        "chat_id": opened,
        "at": now,
        "builds": bool(builds),
        "foreign": bool(foreign),
        "mark": mark,
        "source": source,
    }
    try:
        _insert(path, found)
    except Exception:
        _end_chat(path, opened, session_id)
        raise
    _open_folder(home_of(path), canvas_id)
    return found


def _end_chat(path: Path, chat_id: str, session_id: str) -> None:
    try:
        cleanup.end_session(path, chat_id, session_id, home_of(path), None, int(time.time() * 1000))
    except Exception:
        logger.debug("gots: couldn't take back chat %s", chat_id, exc_info=True)


def discard(path: Path, canvas_id: str, chat: Optional[tuple] = None) -> None:
    """Takes back a canvas whose birth didn't finish, with everything that was its — and, given
    ``(chat_id, session_id)``, its chat too."""
    conn = connect(path)
    try:
        _erase(conn, canvas_id)
    finally:
        conn.close()
    _close_folder(home_of(path), canvas_id)
    if chat:
        _end_chat(path, *chat)


def _named_chat(path: Path, value: Any) -> Optional[str]:
    """The chat id a caller made for its canvas, as it named it; None for a caller that named none.

    A canvas's chat is an id the caller mints and hands back so the canvas opens on it, and its
    session is derived from it — so a value that isn't a name would become half a session and half a
    link. The name has to be one the upload route can save under, since a start's files are saved
    under ``gots-<chat id>`` before the canvas exists: a chat id outside that shape is a canvas whose
    own files could never reach it.

    A chat id a chat already holds is refused too. A canvas's chat is opened for it whole, so
    opening one on a live thread would retitle it, drop the model it was pinned to and mark it as a
    canvas's chat — a canvas needs a chat of its own, and the app mints one per canvas. Both are
    refused before anything is written, in the same voice as the rest of the create.
    """
    if value is None:
        return None
    if not isinstance(value, str) or not value.strip():
        raise CanvasError(
            "A canvas's chat is the id its caller made, as a string; this is not one."
        )
    if not CHAT_ID.fullmatch(value):
        raise CanvasError(
            f"A canvas's chat id is 1 to 120 letters, digits, dashes and underscores; {value!r} is "
            "not one. Its session is gots-<chat id>, and its files are saved there by the upload "
            "route, so the name has to be one that route keeps."
        )
    if chats.one(path, value) is not None:
        raise CanvasError(
            "A canvas needs a chat of its own, and this one is already a chat's. Start it on a "
            "chat you made for it."
        )
    return value


def _saved(files: Any, chat_id: Optional[str]) -> List[Dict[str, Any]]:
    """The records of the files a caller saved for a canvas, as the first turn's item keeps them.

    A caller that made the chat itself saved the files under that chat's session before it called —
    the session is named after the chat (`gots-<chat id>`) — so the records come in with the create
    and ride the first turn as any message's attachments do. A caller that saved none hands nothing
    — ``None`` or an empty list, which are the same start — and that is no files rather than a
    refusal; anything but a list is refused here, before the canvas, its chat or its run exists.

    The list is the queue's own list, so it is held to the queue's own rules: each record has to be
    an object, since ``outbox.clean_files`` keeps the objects and drops anything else without a word,
    and the list is at most ``outbox.MAX_FILES`` long, since the queue trims a longer one silently.
    The two mean anything together: files with no chat name a session no canvas can have.
    """
    if files is None or (isinstance(files, list) and not files):
        return []
    if not isinstance(files, list):
        raise CanvasError(
            "A canvas's files are the records its caller saved, as a list; this is not one."
        )
    if not chat_id:
        raise CanvasError(
            "A canvas's files are saved under the session its chat names; this start names no chat."
        )
    if len(files) > outbox.MAX_FILES:
        raise CanvasError(
            f"A start carries at most {outbox.MAX_FILES} files; this one carries {len(files)}."
        )
    if any(not isinstance(file, dict) for file in files):
        raise CanvasError(
            "A canvas's files are the records its caller saved, each an object; this list holds "
            "something else, which the queue would drop without a word."
        )
    return outbox.clean_files(files)


def create(
    path: Path,
    *,
    request_profile: Optional[str],
    bot_id: Optional[str],
    prompt: Any,
    body: Any,
    chat_id: Optional[str] = None,
    files: Any = None,
    builds: bool = False,
) -> Dict[str, Any]:
    """A canvas from a prompt: its record, its chat and the run that builds it, in that order.

    The chat is the one the app makes for a chat — ``new_chats.open_thread``'s record, keyed by the
    session the canvas is edited in, carrying ``canvasId`` so no list or card ever draws it, titled
    with the canvas's own name and marked ``titleEdited`` so Hermes's auto-title never replaces it.
    A caller that made the chat itself names it with ``chat_id`` and hands the records of the files
    it saved under that chat's session with ``files``: the canvas opens on that chat and the first
    turn carries those files, which is how a canvas is started with an attachment. A caller that
    names neither keeps the chat ``open_thread`` mints and queues no files.

    ``builds`` is what an app that knows the ``canvas_builds`` feature says: this canvas's requests
    are builds on their own sessions (ADR 0170, ``builds.py``), and the outbox routes the items its
    chat queues into them. A caller that says nothing — an app from before the feature — gets
    the one-session path, where the prompt runs on the canvas's own session and every write is
    a version, exactly as it did before builds existed.

    The prompt is queued on that session as its first turn, so the canvas is built with the app
    closed, and a failure anywhere takes the record back rather than leaving a canvas with no run.
    The prompt stays the human words — a canvas and its chat are titled by them — while whatever
    markers the caller wrote for its files ride only in the run body.
    """
    if not isinstance(prompt, str) or not prompt.strip():
        raise CanvasError("A canvas needs a prompt to build it from.")
    if not isinstance(body, dict) or not isinstance(body.get("input"), list) or not body["input"]:
        raise CanvasError("body must be the run request that builds the canvas.")
    # Both are read before anything is written: the chat the caller made, and the files it saved
    # under that chat's session.
    named = _named_chat(path, chat_id)
    saved = _saved(files, named)
    found = admit(
        path,
        bot_id=bot_id,
        title=title_of(prompt),
        builds=builds,
        choice=chats.pick(body.get("provider"), body.get("model")),
        opener=prompt,
        chat_id=named,
    )
    canvas_id, opened, session_id = found["id"], found["chat_id"], found["session_id"]
    try:
        # The canvas row is in first: the run this queues may write to it the moment it starts.
        item = new_chats.queue_first_turn(path, request_profile, opened, session_id, prompt, saved, body)
    except Exception:
        discard(path, canvas_id)
        raise
    events.note("canvas", session_id, path, True)
    born = {key: value for key, value in found.items() if key not in ("foreign", "mark")}
    return {
        **born,
        "version": 0,
        "pinned": False,
        "archived": False,
        "html": "",
        "tools": [],
        "grants": [],
        "written_at": found["at"],
        "item": item,
    }


def canvas_of_session(path: Path, home: Path, session_id: Optional[str]) -> Optional[str]:
    """The canvas a run's session edits, or None when that session isn't a canvas's.

    A run may be keyed on a session compression moved the chat on to, so the chat is found from the
    root the walk answers and its record names the canvas. A build's own session names no chat — it
    is not one — so the build table is asked as well: a build's session edits its canvas's draft
    (ADR 0170, builds.py). A store this can't read is no canvas: the caller then equips nothing,
    which is the safe way to be wrong.
    """
    if not isinstance(session_id, str) or not session_id:
        return None
    try:
        # Imported here rather than at the top: builds reads this module for the store's own write
        # and folder rules, so the two would otherwise import each other.
        from . import builds as _builds

        root = sessions.chat_session(home, session_id)
        value = (chats.by_session(path, root) or {}).get("value")
        found = value.get("canvasId") if isinstance(value, dict) else None
        if found is None and root.startswith(_builds.SESSION_PREFIX):
            found = (_builds.of_session(path, root) or {}).get("canvas_id")
    except Exception:
        logger.debug("gots: couldn't resolve a canvas for %s", session_id, exc_info=True)
        return None
    return found if isinstance(found, str) and found else None


def _session_canvas(session_id: Optional[str]) -> Optional[str]:
    """The canvas the calling run edits, read from this profile's own store.

    Never raises: it is asked on every tool call of a session and inside the agent wrapper, and a
    store or a home this can't read is no canvas rather than a turn that dies.
    """
    return _tool_canvas(session_id)[0]


def _call_canvas(
    task_id: Optional[str], session_id: Optional[str]
) -> tuple[Optional[str], Optional[Path]]:
    """The canvas a tool call edits and the store it lives in, from either id Hermes gives it.

    A hook and a tool are handed a task id that is the run's own, which is not always the session's
    (``sessions.record_for_call`` copes the same way), so both are asked rather than the first one.
    """
    canvas_id, path = _tool_canvas(task_id)
    if canvas_id is None and session_id != task_id:
        canvas_id, path = _tool_canvas(session_id)
    return canvas_id, path


def _canvas_of_call(task_id: Optional[str], session_id: Optional[str]) -> Optional[str]:
    """The canvas a tool call edits, from either id Hermes gives it."""
    return _call_canvas(task_id, session_id)[0]


def _tool_canvas(session_id: Optional[str]) -> tuple[Optional[str], Optional[Path]]:
    """The canvas a run edits and the store it lives in, resolved once for the tool that asks."""
    try:
        path, home = sessions._paths()
    except Exception:
        logger.debug("gots: couldn't find the store a canvas lives in", exc_info=True)
        return None, None
    return canvas_of_session(path, home, session_id), path


# --- the tools -----------------------------------------------------------------------------------

LIST_SCHEMA = {
    "name": TOOL_LIST,
    "description": (
        "Lists every canvas this bot has — each one's id, its title, whether it is archived and "
        "when its page last changed, newest first — so a canvas can be named by its title or its "
        "id. It takes no arguments, and it works in any of this bot's sessions."
    ),
    "parameters": {"type": "object", "properties": {}},
}

WRITE_SCHEMA = {
    "name": TOOL_WRITE,
    "description": (
        "Canvas sessions only: writes the canvas's whole HTML document as its next version. The "
        "document must be complete — doctype, html lang, a title and a viewport meta — hold no "
        "secret and load nothing from outside itself, or the write is refused whole and the canvas "
        "keeps the version it had. The answer carries `warnings`: what the design guide says this "
        "page breaks, as advice. A warning never refuses the write."
    ),
    "parameters": {
        "type": "object",
        "properties": {
            "html": {"type": "string", "description": "The whole document, from <!doctype html>."},
            "title": {"type": "string", "description": "The canvas's name, when it changes."},
            "tools": {
                "type": "array",
                "items": {"type": "string"},
                "description": (
                    "The host tools this version's page may call, each named <server>.<tool>. A "
                    "write replaces the page whole, so leaving this out declares none — the list a "
                    "page had does not carry over."
                ),
            },
            "image": {
                "type": "string",
                "description": (
                    "A picture of the page for the canvas's tile in the list, as a data URL "
                    "(data:image/png;base64,...) — one inline image, at most 192 KB. Leave it out to "
                    "keep the one the canvas has; send an empty string to go back to its mark."
                ),
            },
        },
        "required": ["html"],
    },
}

READ_SCHEMA = {
    "name": TOOL_READ,
    "description": (
        "Canvas sessions only: reads the canvas's current version — its document, its number and "
        "the tools that version declared — so a change starts from what is there now."
    ),
    "parameters": {"type": "object", "properties": {}},
}

MEMORY_SCHEMA = {
    "name": TOOL_MEMORY,
    "description": (
        "Build sessions only: replaces what this canvas remembers — the requirements and "
        "decisions every build of it is told at its start. Write the whole memory each time, as "
        "markdown: what the canvas is for and what has been decided about it, kept short and "
        "current. An empty string forgets everything. It is capped like every other file in the "
        "canvas's folder, and a canvas that is deleted takes it with it."
    ),
    "parameters": {
        "type": "object",
        "properties": {
            "memory": {
                "type": "string",
                "description": "The whole memory, as markdown. An empty string forgets everything.",
            },
        },
        "required": ["memory"],
    },
}

PLAN_SCHEMA = {
    "name": TOOL_PLAN,
    "description": (
        "Build sessions only: files this build's plan before anything is written to the draft — "
        "what will change, how it will be checked, and whether it waits for the reader's Approve. "
        "File it again to revise the plan, including while one waits. A clear tweak does not wait; "
        "a vague or structural change does. The checks are the tests the host runs against the "
        "draft when this build is checked."
    ),
    "parameters": {
        "type": "object",
        "properties": {
            "changes": {
                "type": "string",
                "description": "What this build will change, in a sentence or two.",
            },
            "checks": {
                "type": "array",
                "description": (
                    "The tests that check the draft, each a named script the host runs in the "
                    "harness page. Leave it out where the change needs no test. A change to a "
                    "published page goes live as soon as they all pass, so test what it changed."
                ),
                "items": {
                    "type": "object",
                    "properties": {
                        "name": {
                            "type": "string",
                            "description": "What the test checks, in a few words.",
                        },
                        "script": {
                            "type": "string",
                            "description": "The script itself, run in the page.",
                        },
                    },
                    "required": ["name", "script"],
                },
            },
            "wait": {
                "type": "boolean",
                "description": (
                    "Whether the plan waits for the reader's Approve before anything is written."
                ),
            },
        },
        "required": ["changes", "wait"],
    },
}

EDIT_SCHEMA = {
    "name": TOOL_EDIT,
    "description": (
        "Canvas sessions only: changes the canvas by find and replace, stored as one new version. "
        "Each find has to match the current document exactly once, and either every pair is applied "
        "or nothing is written — so a small change costs no whole rewrite. Write the page again "
        "with canvas_write when the change is too big to name. The answer carries `warnings`: what "
        "the design guide says the page now breaks, as advice. A warning never refuses the edit."
    ),
    "parameters": {
        "type": "object",
        "properties": {
            "edits": {
                "type": "array",
                "description": "Find and replace pairs, applied in order.",
                "items": {
                    "type": "object",
                    "properties": {
                        "find": {
                            "type": "string",
                            "description": "Text as it stands in the current version, exactly once.",
                        },
                        "replace": {
                            "type": "string",
                            "description": 'What stands in its place; "" cuts it.',
                        },
                    },
                    "required": ["find", "replace"],
                },
            },
            "tools": {
                "type": "array",
                "items": {"type": "string"},
                "description": (
                    "The host tools this version's page may call, each named <server>.<tool>. An "
                    "edit changes the page rather than replacing it, so leaving this out keeps the "
                    "list the page already had."
                ),
            },
        },
        "required": ["edits"],
    },
}

_WIDGET_META_PROPS = {
    "sizes": {
        "type": "array",
        "items": {"type": "string", "enum": list(WIDGET_SIZES)},
        "description": (
            "Supported home-screen widget sizes (2x2, 4x2, 4x4). Defaults to all three."
        ),
    },
    "default_size": {
        "type": "string",
        "enum": list(WIDGET_SIZES),
        "description": "Preferred default widget size (must be included in sizes; defaults to 4x2).",
    },
    "refresh_minutes": {
        "type": "integer",
        "description": (
            f"Background refresh interval in minutes ({WIDGET_MIN_REFRESH_MINUTES} to "
            f"{WIDGET_MAX_REFRESH_MINUTES}), or 0 for manual-only refresh. Defaults to "
            f"{WIDGET_DEFAULT_REFRESH_MINUTES}."
        ),
    },
}

WIDGET_WRITE_SCHEMA = {
    "name": TOOL_WIDGET_WRITE,
    "description": (
        "Canvas sessions only: writes the canvas's optional home-screen widget HTML document "
        "(under 128 KB, complete HTML document under the same sandbox rules as the main page). "
        "In a build session this lands in the widget draft and publishes with the build."
    ),
    "parameters": {
        "type": "object",
        "properties": {
            "html": {
                "type": "string",
                "description": "Complete widget HTML document (<!doctype html> ... </html>).",
            },
            **_WIDGET_META_PROPS,
        },
        "required": ["html"],
    },
}

WIDGET_EDIT_SCHEMA = {
    "name": TOOL_WIDGET_EDIT,
    "description": (
        "Canvas sessions only: changes the canvas's widget HTML document by find and replace. "
        "Each find must match exactly once, and either every pair is applied or nothing is written."
    ),
    "parameters": {
        "type": "object",
        "properties": {
            "edits": {
                "type": "array",
                "description": "Find and replace pairs, applied in order.",
                "items": {
                    "type": "object",
                    "properties": {
                        "find": {
                            "type": "string",
                            "description": "Text as it stands in the current widget document, exactly once.",
                        },
                        "replace": {
                            "type": "string",
                            "description": 'What stands in its place; "" cuts it.',
                        },
                    },
                    "required": ["find", "replace"],
                },
            },
            **_WIDGET_META_PROPS,
        },
        "required": ["edits"],
    },
}

WIDGET_READ_SCHEMA = {
    "name": TOOL_WIDGET_READ,
    "description": (
        "Canvas sessions only: reads the canvas's current widget HTML document and widget metadata "
        "(its draft in an open build, otherwise the live version)."
    ),
    "parameters": {"type": "object", "properties": {}},
}

WIDGET_REMOVE_SCHEMA = {
    "name": TOOL_WIDGET_REMOVE,
    "description": (
        "Canvas sessions only: removes the home-screen widget view from the next published version "
        "while keeping the canvas's main page intact."
    ),
    "parameters": {"type": "object", "properties": {}},
}


# The `canvas` argument both data tools carry: one wording, since a caller learns a canvas's name
# from either schema, and a canvas's own session may leave either one out to mean itself.
_CANVAS_ARG = {
    "type": "string",
    "description": (
        "The canvas this call works on, by its title or its id. Any of this bot's sessions except "
        "another canvas's reaches a canvas's data; a canvas's own session may leave this out, "
        "where it means that canvas."
    ),
}


DATA_READ_SCHEMA = {
    "name": TOOL_DATA_READ,
    "description": (
        "Reads the data a canvas keeps — the documents its page stores on the host, which no "
        "version and no undo touches. Name the canvas by its title or its id; in the canvas's own "
        "session leave `canvas` out to mean this canvas. No more arguments answers every "
        "collection; a collection answers that one; a collection and an id answers one document, "
        "or null when there is none. One answer carries at most "
        f"{_cap(READ_MAX_BYTES)} — what a whole canvas could hold before its cap moved — so a canvas "
        "or a collection past that is refused with the read that answers it: one collection, or a "
        "page of one from the data route."
    ),
    "parameters": {
        "type": "object",
        "properties": {
            "canvas": _CANVAS_ARG,
            "collection": {
                "type": "string",
                "description": "One collection's name, for its documents.",
            },
            "id": {"type": "string", "description": "One document's id within that collection."},
        },
    },
}

DATA_WRITE_SCHEMA = {
    "name": TOOL_DATA_WRITE,
    "description": (
        "Stores one document in a canvas's data, or removes it. Name the canvas by its title or "
        "its id; in the canvas's own session leave `canvas` out to mean this canvas. A write "
        "replaces the document with that collection and id, and it is capped twice — one document "
        "at 256 KB and a canvas's whole data at 64 MB — so a write past either is refused whole."
    ),
    "parameters": {
        "type": "object",
        "properties": {
            "canvas": _CANVAS_ARG,
            "collection": {
                "type": "string",
                "description": "The collection the document belongs to.",
            },
            "id": {"type": "string", "description": "The document's id within that collection."},
            "doc": {"description": "The document, as any JSON value."},
            "remove": {
                "type": "boolean",
                "description": "Removes the document instead of storing one.",
            },
        },
        "required": ["collection", "id"],
    },
}


def _unreadable(tool: str) -> str:
    """What a tool answers for a store it can't read: the answer, never a raise.

    A locked store, one that is no database and one whose migration step failed all reach a handler
    as ``sqlite3.Error`` (with an ``OSError`` for a file it can't open). Letting one out fails the
    tool call and tells the model nothing, so every read of the store is answered from here in the
    voice the rest of the canvas refusals use.
    """
    return json.dumps({"error": f"{tool} can't read this bot's store, so it can't answer this call."})


def _answered(
    tool: str,
    run: Callable[[Path, str], Dict[str, Any]],
    path: Path,
    canvas_id: str,
    shape: Optional[Callable[[Dict[str, Any]], Dict[str, Any]]] = None,
) -> str:
    """One tool's answer as JSON: what ``run`` found — shaped, where the tool has an answer of its
    own — or the ``CanvasError`` it refused with, named, or the store it couldn't read.

    The envelope both kinds of canvas tool share: a refusal is an ``{"error": ...}`` answer and
    never a raise to the caller, so a model is told what went wrong rather than the call failing.
    """
    try:
        found = run(path, canvas_id)
    except CanvasError as refused:
        return json.dumps({"error": str(refused)})
    except (sqlite3.Error, OSError):
        logger.debug("gots: %s couldn't read the store", tool, exc_info=True)
        return _unreadable(tool)
    return json.dumps(found if shape is None else shape(found))


def _tool_answer(
    tool: str,
    task_id: Optional[str],
    session_id: Optional[str],
    run: Callable[[Path, str], Dict[str, Any]],
    answer: Callable[[Dict[str, Any]], Dict[str, Any]],
) -> str:
    """One canvas tool's answer: a canvas's session only, a refusal as an error, else its payload."""
    canvas_id, path = _call_canvas(task_id, session_id)
    if not canvas_id or path is None:
        return json.dumps({"error": f"{tool} only works in a canvas's session."})
    return _answered(tool, run, path, canvas_id, answer)


def _own_canvas(tool: str, named: Any, canvas_id: str, path: Path) -> None:
    """Refuses a name that isn't the canvas a canvas's session edits.

    The name is resolved exactly as any other session resolves it, and then asked whether it is
    this canvas: so a name means one canvas everywhere — a title that is another canvas's id is
    still that id, and a title two canvases answer to is refused rather than read as this one, in
    this session as in every other. A name left out is the one case that means this canvas alone.
    """
    if named is None:
        return
    resolved = resolve(path, named)
    if resolved == canvas_id:
        return
    raise CanvasError(
        f"{tool} reaches only this canvas's data from a canvas's session: this is {canvas_id}'s "
        f"session, and {named!r} names {resolved}. Leave canvas out to mean this one."
    )


def _data_canvas(
    tool: str, named: Any, task_id: Optional[str], session_id: Optional[str]
) -> tuple[Path, str]:
    """The store and the canvas one data call reaches, or a ``CanvasError`` saying why it can't.

    A canvas's own session is asked first, so a call that names nothing costs no lookup; a name it
    does give is resolved by the same rule every other session resolves one by. A session with no
    canvas of its own has to name one, and the refusal says what to name and where the names are,
    because a caller who knows no title has only ``canvas_list``.
    """
    canvas_id, path = _call_canvas(task_id, session_id)
    if path is None:
        raise CanvasError(f"{tool} can't read this bot's store, so it can't name a canvas.")
    if canvas_id:
        _own_canvas(tool, named, canvas_id, path)
        return path, canvas_id
    if not isinstance(named, str) or not named.strip():
        raise CanvasError(
            f"{tool} needs the canvas it works on: name it by its title or its id. "
            f"{TOOL_LIST} names every canvas this bot has."
        )
    return path, resolve(path, named)


def _data_answer(
    tool: str,
    named: Any,
    task_id: Optional[str],
    session_id: Optional[str],
    run: Callable[[Path, str], Dict[str, Any]],
) -> str:
    """One data tool's answer: the canvas this call named, or the one its own session edits."""
    try:
        path, canvas_id = _data_canvas(tool, named, task_id, session_id)
    except CanvasError as refused:
        return json.dumps({"error": str(refused)})
    except (sqlite3.Error, OSError):
        # Naming the canvas reads the store's names, so this read fails where `run`'s does.
        logger.debug("gots: %s couldn't read the store", tool, exc_info=True)
        return _unreadable(tool)
    return _answered(tool, run, path, canvas_id)


def handle_list(
    args: Any = None, task_id: Optional[str] = None, session_id: Optional[str] = None, **_: Any
) -> str:
    """The tool: every canvas this bot has, newest first, archived ones included and flagged.

    The one canvas tool that reaches every session: a caller who knows no title is who needs to look
    one up, and a session with no canvas of its own has no other way to learn what there is. It
    reads the store's names, never a record's picture, from the store's path alone — no canvas of
    its own is exactly the session it is asked from, so there is no lineage to walk.
    """
    try:
        path, _home = sessions._paths()
    except Exception:
        logger.debug("gots: couldn't find the store a canvas lives in", exc_info=True)
        return json.dumps(
            {"error": f"{TOOL_LIST} can't read this bot's store, so it can't name its canvases."}
        )
    try:
        return json.dumps({"canvases": names(path)})
    except (sqlite3.Error, OSError):
        logger.debug("gots: %s couldn't read the store", TOOL_LIST, exc_info=True)
        return _unreadable(TOOL_LIST)


def handle_write(args: Any, task_id: Optional[str] = None, session_id: Optional[str] = None, **_: Any) -> str:
    """The tool: writes the canvas whose session made the call.

    A build's session writes the canvas's draft rather than a version: the page a build is working
    on reaches the reader once, when its build publishes it (ADR 0170).
    """
    args = args if isinstance(args, dict) else {}
    drafted = _draft_answer(TOOL_WRITE, task_id, session_id, args.get("html"))
    if drafted is not None:
        return drafted
    return _tool_answer(
        TOOL_WRITE,
        task_id,
        session_id,
        lambda path, canvas_id: write(
            path,
            canvas_id,
            args.get("html"),
            args.get("title"),
            args.get("tools"),
            args.get("image"),
        ),
        lambda found: {
            "id": found["id"],
            "title": found["title"],
            "version": found["version"],
            "written": True,
            "warnings": warnings(found["html"]),
        },
    )


def handle_edit(args: Any, task_id: Optional[str] = None, session_id: Optional[str] = None, **_: Any) -> str:
    """The tool: changes the canvas whose session made the call, by find and replace.

    A build's edits are applied to its draft — or to the canvas's current version where it has
    written nothing yet — and land in the draft rather than in a version (ADR 0170).
    """
    args = args if isinstance(args, dict) else {}
    drafted = _draft_edits(TOOL_EDIT, task_id, session_id, args.get("edits"))
    if drafted is not None:
        return drafted
    return _tool_answer(
        TOOL_EDIT,
        task_id,
        session_id,
        lambda path, canvas_id: edit(path, canvas_id, args.get("edits"), args.get("tools")),
        lambda found: {
            "id": found["id"],
            "title": found["title"],
            "version": found["version"],
            "edited": True,
            "warnings": warnings(found["html"]),
        },
    )


def handle_read(args: Any, task_id: Optional[str] = None, session_id: Optional[str] = None, **_: Any) -> str:
    """The tool: the canvas's current version, as it stands.

    A build reads its own draft where it has written one, so a change starts from what this build
    has made rather than from the version the reader is looking at (ADR 0170).
    """
    drafted = _draft_read(task_id, session_id)
    if drafted is not None:
        return drafted
    return _tool_answer(
        TOOL_READ,
        task_id,
        session_id,
        page,
        lambda found: {
            "id": found["id"],
            "title": found["title"],
            "version": found["version"],
            "tools": found["tools"],
            "html": found["html"],
        },
    )


def handle_memory(
    args: Any, task_id: Optional[str] = None, session_id: Optional[str] = None, **_: Any
) -> str:
    """The tool: what a build's canvas remembers, replaced whole.

    A build's session is the only one that carries this tool and the only one it answers: the
    canvas's own session writes versions, and every other session has no canvas to remember for.
    The memory is the store's own file in the canvas's folder — the one every build's seed reads —
    so it is written through ``keep``, capped and deleted with the canvas like the rest of them.
    """
    args = args if isinstance(args, dict) else {}
    build, path = _call_build(task_id, session_id)
    if build is None or path is None:
        return json.dumps({"error": f"{TOOL_MEMORY} only works in a build's session."})
    try:
        keep(path, build["canvas_id"], MEMORY, args.get("memory") or "")
    except CanvasError as refused:
        return json.dumps({"error": str(refused)})
    except (sqlite3.Error, OSError):
        logger.debug("gots: %s couldn't write the memory", TOOL_MEMORY, exc_info=True)
        return _unreadable(TOOL_MEMORY)
    return json.dumps({"id": build["canvas_id"], "remembered": True})


def handle_plan(
    args: Any, task_id: Optional[str] = None, session_id: Optional[str] = None, **_: Any
) -> str:
    """The tool: files the calling build's plan — what will change, its checks, and whether it
    waits for the reader's Approve.

    A build's session is the only one that carries this tool, as it is the only one with a plan to
    file. The plan and its wait flag are the build record's, which is what the lane draws and what
    holds the draft closed; the checks are the folder's own file, written whole like the memory is.
    Filing a plan again revises it, waiting or not (G6).
    """
    args = args if isinstance(args, dict) else {}
    build, path = _call_build(task_id, session_id)
    if build is None or path is None:
        return json.dumps({"error": f"{TOOL_PLAN} only works in a build's session."})
    try:
        # Imported here rather than at the top: builds reads this module for the store's own write
        # and folder rules, so the two would otherwise import each other.
        from . import builds as _builds

        waiting = _builds.plan(path, build["id"], args)
    except CanvasError as refused:
        return json.dumps({"error": str(refused)})
    except (sqlite3.Error, OSError):
        logger.debug("gots: %s couldn't file the plan", TOOL_PLAN, exc_info=True)
        return _unreadable(TOOL_PLAN)
    return json.dumps({"id": build["canvas_id"], "planned": True, "wait": waiting})


def _call_build(
    task_id: Optional[str], session_id: Optional[str]
) -> tuple[Optional[Dict[str, Any]], Optional[Path]]:
    """The build a tool call belongs to and the store it lives in, when it came from a build's own
    session — and nothing at all for a call from the canvas's session, which writes versions."""
    from . import builds

    for one in (task_id, session_id):
        if not isinstance(one, str) or not one.startswith(builds.SESSION_PREFIX):
            continue
        try:
            path, _home = sessions._paths()
        except Exception:
            logger.debug("gots: couldn't find the store a build lives in", exc_info=True)
            return None, None
        found = builds.of_session(path, one)
        if found is not None:
            return found, path
    return None, None


def _draft_answer(
    tool: str, task_id: Optional[str], session_id: Optional[str], html: Any
) -> Optional[str]:
    """A build's whole-document write, kept in the canvas's draft, or None where it isn't one."""
    build, path = _call_build(task_id, session_id)
    if build is None or path is None:
        return None
    try:
        scan(html)
        keep(path, build["canvas_id"], DRAFT, html)
    except CanvasError as refused:
        return json.dumps({"error": str(refused)})
    except (sqlite3.Error, OSError):
        logger.debug("gots: %s couldn't write the draft", tool, exc_info=True)
        return _unreadable(tool)
    return json.dumps(
        {
            "id": build["canvas_id"],
            "draft": True,
            "written": True,
            "warnings": warnings(html),
        }
    )


def _draft_edits(
    tool: str, task_id: Optional[str], session_id: Optional[str], edits: Any
) -> Optional[str]:
    """A build's find-and-replace change, applied to its draft, or None where it isn't one."""
    build, path = _call_build(task_id, session_id)
    if build is None or path is None:
        return None
    try:
        held = draft(path, build["canvas_id"])
        if held is None:
            # Nothing written yet: the build edits the page the reader has, as a canvas's own
            # session would, and the result is the draft it starts from.
            held = page(path, build["canvas_id"]).get("html") or ""
        document = _apply(held, edits)
        scan(document)
        keep(path, build["canvas_id"], DRAFT, document)
    except CanvasError as refused:
        return json.dumps({"error": str(refused)})
    except (sqlite3.Error, OSError):
        logger.debug("gots: %s couldn't write the draft", tool, exc_info=True)
        return _unreadable(tool)
    return json.dumps(
        {
            "id": build["canvas_id"],
            "draft": True,
            "edited": True,
            "warnings": warnings(document),
        }
    )


def _draft_read(task_id: Optional[str], session_id: Optional[str]) -> Optional[str]:
    """A build's read: its draft where it has written one, or None where it isn't a build's call."""
    build, path = _call_build(task_id, session_id)
    if build is None or path is None:
        return None
    held = draft(path, build["canvas_id"])
    if held is None:
        return None
    return json.dumps(
        {
            "id": build["canvas_id"],
            "draft": True,
            "html": held,
        }
    )


def handle_data_read(
    args: Any, task_id: Optional[str] = None, session_id: Optional[str] = None, **_: Any
) -> str:
    """The tool: the named canvas's own documents — all of them, a collection, or one document —
    or, in that canvas's own session, this canvas's.

    One answer carries at most ``READ_MAX_BYTES`` (``data``), so a canvas past that is refused in words
    naming the collection read and the paged one rather than answered whole.
    """
    args = args if isinstance(args, dict) else {}
    collection, doc_id = args.get("collection"), args.get("id")

    def read(path: Path, canvas_id: str) -> Dict[str, Any]:
        if doc_id is not None and collection is None:
            # A document is one of one collection: an id on its own would read whichever collection
            # sorts first, which is not the document the caller named.
            raise CanvasError(f"{TOOL_DATA_READ} needs the collection that id belongs to.")
        documents = data(path, canvas_id, collection, doc_id)
        if doc_id is None:
            return {"documents": documents}
        return {"document": documents[0] if documents else None}

    return _data_answer(TOOL_DATA_READ, args.get("canvas"), task_id, session_id, read)


def handle_data_write(
    args: Any, task_id: Optional[str] = None, session_id: Optional[str] = None, **_: Any
) -> str:
    """The tool: stores one of the named canvas's documents, or removes one — or, in that canvas's
    own session, this canvas's."""
    args = args if isinstance(args, dict) else {}
    return _data_answer(
        TOOL_DATA_WRITE,
        args.get("canvas"),
        task_id,
        session_id,
        lambda path, canvas_id: write_call(path, canvas_id, args),
    )


def _widget_meta_from_args(
    args: Dict[str, Any], base: Optional[Dict[str, Any]] = None
) -> Dict[str, Any]:
    """Merges any widget metadata fields provided in tool ``args`` over ``base`` and validates."""
    merged: Dict[str, Any] = dict(base) if base else {}
    for key in ("sizes", "default_size", "refresh_minutes"):
        if key in args and args[key] is not None:
            merged[key] = args[key]
    return check_widget_meta(merged if merged else None)


def _widget_draft_stage(
    tool: str,
    build: Dict[str, Any],
    path: Path,
    stage: Callable[[Path, str], Dict[str, Any]],
) -> str:
    """Shared error/answer wrapper for widget tools staging into an open build's draft folder."""
    try:
        body = stage(path, build["canvas_id"])
    except CanvasError as refused:
        return json.dumps({"error": str(refused)})
    except (sqlite3.Error, OSError):
        logger.debug("gots: %s couldn't update the widget draft", tool, exc_info=True)
        return _unreadable(tool)
    return json.dumps({"id": build["canvas_id"], "draft": True, **body})


def handle_widget_write(
    args: Any, task_id: Optional[str] = None, session_id: Optional[str] = None, **_: Any
) -> str:
    """The tool: writes the canvas's widget HTML and metadata (to draft in a build, else a version)."""
    args = args if isinstance(args, dict) else {}
    html = args.get("html")
    build, path = _call_build(task_id, session_id)
    if build is not None and path is not None:
        def _stage(store_path: Path, canvas_id: str) -> Dict[str, Any]:
            scan_widget(html)
            staged = widget_draft_state(store_path, canvas_id)
            prior_meta = staged.meta if staged.state == "written" else None
            if prior_meta is None and staged.state != "removed":
                live = widget_source(store_path, canvas_id)
                prior_meta = live["widget_meta"] if live and live.get("widget_html") else None
            meta = _widget_meta_from_args(args, prior_meta)
            keep(store_path, canvas_id, WIDGET_DRAFT, html)
            keep(store_path, canvas_id, WIDGET_META_DRAFT, json.dumps(meta))
            return {"written": True, "widget": meta, "warnings": warnings(html)}

        return _widget_draft_stage(TOOL_WIDGET_WRITE, build, path, _stage)

    def _write_direct(store_path: Path, canvas_id: str) -> Dict[str, Any]:
        current = page(store_path, canvas_id)
        if not current.get("html"):
            raise CanvasError(
                "This canvas has no main page yet: write the page with canvas_write first."
            )
        meta = _widget_meta_from_args(args, current.get("widget"))
        return write(
            store_path,
            canvas_id,
            current["html"],
            tools=current.get("tools") or [],
            widget_html=html,
            widget_meta=meta,
        )

    return _tool_answer(
        TOOL_WIDGET_WRITE,
        task_id,
        session_id,
        _write_direct,
        lambda found: {
            "id": found["id"],
            "title": found["title"],
            "version": found["version"],
            "written": True,
            "widget": found.get("widget"),
            "warnings": warnings(found.get("widget_html") or ""),
        },
    )


def handle_widget_edit(
    args: Any, task_id: Optional[str] = None, session_id: Optional[str] = None, **_: Any
) -> str:
    """The tool: edits the canvas's widget HTML by find and replace."""
    args = args if isinstance(args, dict) else {}
    edits = args.get("edits")
    if not isinstance(edits, list) or not edits:
        return json.dumps({"error": "edits must be a list of find and replace pairs."})
    build, path = _call_build(task_id, session_id)
    if build is not None and path is not None:
        def _stage(store_path: Path, canvas_id: str) -> Dict[str, Any]:
            staged = widget_draft_state(store_path, canvas_id)
            if staged.state == "removed":
                raise CanvasError(
                    "This canvas's widget was removed in this build: write one with canvas_widget_write."
                )
            held = staged.html
            prior_meta = staged.meta
            if held is None:
                live = widget_source(store_path, canvas_id)
                held = live.get("widget_html") if live else None
                if prior_meta is None and live and live.get("widget_html"):
                    prior_meta = live["widget_meta"]
            if not held:
                raise CanvasError(
                    "This canvas has no widget yet: write it with canvas_widget_write first."
                )
            document = _apply(held, edits)
            scan_widget(document)
            meta = _widget_meta_from_args(args, prior_meta)
            keep(store_path, canvas_id, WIDGET_DRAFT, document)
            keep(store_path, canvas_id, WIDGET_META_DRAFT, json.dumps(meta))
            return {"edited": True, "widget": meta, "warnings": warnings(document)}

        return _widget_draft_stage(TOOL_WIDGET_EDIT, build, path, _stage)

    def _edit_direct(store_path: Path, canvas_id: str) -> Dict[str, Any]:
        current = page(store_path, canvas_id)
        live = widget_source(store_path, canvas_id)
        held = live.get("widget_html") if live else None
        if not held:
            raise CanvasError(
                "This canvas has no widget yet: write it with canvas_widget_write first."
            )
        document = _apply(held, edits)
        meta = _widget_meta_from_args(args, live["widget_meta"] if live else None)
        return write(
            store_path,
            canvas_id,
            current["html"],
            tools=current.get("tools") or [],
            widget_html=document,
            widget_meta=meta,
        )

    return _tool_answer(
        TOOL_WIDGET_EDIT,
        task_id,
        session_id,
        _edit_direct,
        lambda found: {
            "id": found["id"],
            "title": found["title"],
            "version": found["version"],
            "edited": True,
            "widget": found.get("widget"),
            "warnings": warnings(found.get("widget_html") or ""),
        },
    )


def handle_widget_read(
    args: Any = None, task_id: Optional[str] = None, session_id: Optional[str] = None, **_: Any
) -> str:
    """The tool: reads the canvas's widget HTML and metadata (draft first in a build)."""
    build, path = _call_build(task_id, session_id)
    if build is not None and path is not None:
        staged = widget_draft_state(path, build["canvas_id"])
        if staged.state == "removed":
            return json.dumps(
                {
                    "id": build["canvas_id"],
                    "draft": True,
                    "has_widget": False,
                    "html": None,
                    "widget": None,
                }
            )
        if staged.state == "written":
            return json.dumps(
                {
                    "id": build["canvas_id"],
                    "draft": True,
                    "has_widget": True,
                    "html": staged.html,
                    "widget": staged.meta,
                }
            )

    def _read_live(store_path: Path, canvas_id: str) -> Dict[str, Any]:
        src = widget_source(store_path, canvas_id)
        if src is None:
            raise CanvasError("There is no such canvas.", 404)
        has_widget = bool(src.get("widget_html"))
        return {
            "id": canvas_id,
            "has_widget": has_widget,
            "html": src.get("widget_html"),
            "widget": src.get("widget_meta") if has_widget else None,
        }

    return _tool_answer(TOOL_WIDGET_READ, task_id, session_id, _read_live, lambda found: found)


def handle_widget_remove(
    args: Any = None, task_id: Optional[str] = None, session_id: Optional[str] = None, **_: Any
) -> str:
    """The tool: removes the widget view from the next published version."""
    build, path = _call_build(task_id, session_id)
    if build is not None and path is not None:
        def _stage(store_path: Path, canvas_id: str) -> Dict[str, Any]:
            folder = folder_of(home_of(store_path), canvas_id)
            (folder / WIDGET_DRAFT).unlink(missing_ok=True)
            keep(store_path, canvas_id, WIDGET_META_DRAFT, json.dumps({"removed": True}))
            return {"removed": True}

        return _widget_draft_stage(TOOL_WIDGET_REMOVE, build, path, _stage)

    def _remove_direct(store_path: Path, canvas_id: str) -> Dict[str, Any]:
        current = page(store_path, canvas_id)
        if not current.get("html"):
            raise CanvasError("This canvas has no document yet.")
        return write(
            store_path,
            canvas_id,
            current["html"],
            tools=current.get("tools") or [],
            widget_html="",
        )

    return _tool_answer(
        TOOL_WIDGET_REMOVE,
        task_id,
        session_id,
        _remove_direct,
        lambda found: {
            "id": found["id"],
            "title": found["title"],
            "version": found["version"],
            "removed": True,
        },
    )


# A canvas is edited by its session and nowhere else: work that leaves the host, files itself in a
# project's library or takes a task is not a canvas's.
BLOCKED_TOOLS = {"pull_request", "library_add", "afk_gate"}


def _draft_block(
    task_id: Optional[str], session_id: Optional[str]
) -> Optional[Dict[str, str]]:
    """Why a build's draft write is refused, or None where it may go.

    A build files its plan before it writes anything, and a plan that waits holds the draft closed
    until the reader approves it (G6, builds.py). The canvas's own session writes versions exactly
    as it always did: it is no build's, so nothing here answers for it.
    """
    build, _path = _call_build(task_id, session_id)
    if build is None:
        return None
    if not build.get("plan"):
        return {
            "action": "block",
            "message": (
                f"File a plan first with {TOOL_PLAN}: what will change, how it will be checked, "
                "and whether it waits for the reader's Approve. Nothing reaches the draft before "
                "a plan is filed."
            ),
        }
    if build.get("wait"):
        return {
            "action": "block",
            "message": (
                "This build's plan is waiting for the reader's Approve. A message revises the "
                "plan; the draft opens when the reader approves it."
            ),
        }
    return None


def before_tool(**kwargs: Any) -> Optional[Dict[str, str]]:
    """The ``pre_tool_call`` hook: keeps a canvas's session to the canvas's own tools, and a
    build's draft behind its plan."""
    tool = kwargs.get("tool_name")
    if tool in BLOCKED_TOOLS:
        if not _canvas_of_call(kwargs.get("task_id"), kwargs.get("session_id")):
            return None
        return {
            "action": "block",
            "message": (
                f"This is a canvas's session: change the canvas with {TOOL_WRITE}, {TOOL_EDIT} and "
                f"{TOOL_READ}, and its data with {TOOL_DATA_READ} and {TOOL_DATA_WRITE}. It can't "
                "ship a pull request, file a library item or take a task."
            ),
        }
    if tool in (TOOL_WRITE, TOOL_EDIT, TOOL_WIDGET_WRITE, TOOL_WIDGET_EDIT, TOOL_WIDGET_REMOVE):
        return _draft_block(kwargs.get("task_id"), kwargs.get("session_id"))
    return None


def register(plugin_ctx: Any) -> bool:
    """Keeps the context and registers the canvas's tools — the list and the two data tools every
    session carries, the page and widget tools a canvas's own session is given, and the memory and
    the plan a build's session is given."""
    global ctx, _registered
    # The first profile's context serves every profile (process.Kept, ADR 0341).
    if _context.offer(plugin_ctx):
        ctx = plugin_ctx
    register_tool = getattr(plugin_ctx, "register_tool", None)
    if not callable(register_tool):
        return False
    took = True
    for tool, schema, handler in (
        (TOOL_LIST, LIST_SCHEMA, handle_list),
        (TOOL_WRITE, WRITE_SCHEMA, handle_write),
        (TOOL_EDIT, EDIT_SCHEMA, handle_edit),
        (TOOL_READ, READ_SCHEMA, handle_read),
        (TOOL_WIDGET_WRITE, WIDGET_WRITE_SCHEMA, handle_widget_write),
        (TOOL_WIDGET_EDIT, WIDGET_EDIT_SCHEMA, handle_widget_edit),
        (TOOL_WIDGET_READ, WIDGET_READ_SCHEMA, handle_widget_read),
        (TOOL_WIDGET_REMOVE, WIDGET_REMOVE_SCHEMA, handle_widget_remove),
        (TOOL_MEMORY, MEMORY_SCHEMA, handle_memory),
        (TOOL_PLAN, PLAN_SCHEMA, handle_plan),
        (TOOL_DATA_READ, DATA_READ_SCHEMA, handle_data_read),
        (TOOL_DATA_WRITE, DATA_WRITE_SCHEMA, handle_data_write),
    ):
        try:
            if register_tool(name=tool, toolset="gots", schema=schema, handler=handler, emoji="🖼️") is False:
                took = False
        except Exception:
            logger.warning("gots: couldn't register the %s tool", tool, exc_info=True)
            took = False
    _registered = took
    return took


def wire(api_adapter: Any) -> bool:
    """Gives every agent the list and the two data tools, a canvas's agents the document and widget
    tools, and a build's agents the memory and the plan.

    Those three are wired with no ``when``: a session with no canvas of its own is exactly who needs
    to look one up, one that isn't a canvas's reads or writes a canvas's data by naming it, and a
    canvas's own session leaves the name out to mean itself. The document and widget tools stay in
    the session the canvas is edited in, and the memory and the plan in a build's: the canvas's own
    session writes versions, and it is a build that remembers and plans.
    """
    global adapter, _wired
    adapter = api_adapter

    def is_canvas(session: Optional[str]) -> bool:
        return _session_canvas(session) is not None

    def is_build(session: Optional[str]) -> bool:
        # Imported here rather than at the top: builds reads this module for the store's own write
        # and folder rules, so the two would otherwise import each other.
        from . import builds as _builds

        if not isinstance(session, str) or not session.startswith(_builds.SESSION_PREFIX):
            return False
        try:
            path, _home = sessions._paths()
        except Exception:
            logger.debug("gots: couldn't find the store a build lives in", exc_info=True)
            return False
        return _builds.of_session(path, session) is not None

    took = True
    for tool, schema, when in (
        (TOOL_LIST, LIST_SCHEMA, None),
        (TOOL_DATA_READ, DATA_READ_SCHEMA, None),
        (TOOL_DATA_WRITE, DATA_WRITE_SCHEMA, None),
        (TOOL_WRITE, WRITE_SCHEMA, is_canvas),
        (TOOL_EDIT, EDIT_SCHEMA, is_canvas),
        (TOOL_READ, READ_SCHEMA, is_canvas),
        (TOOL_WIDGET_WRITE, WIDGET_WRITE_SCHEMA, is_canvas),
        (TOOL_WIDGET_EDIT, WIDGET_EDIT_SCHEMA, is_canvas),
        (TOOL_WIDGET_READ, WIDGET_READ_SCHEMA, is_canvas),
        (TOOL_WIDGET_REMOVE, WIDGET_REMOVE_SCHEMA, is_canvas),
        (TOOL_MEMORY, MEMORY_SCHEMA, is_build),
        (TOOL_PLAN, PLAN_SCHEMA, is_build),
    ):
        if not tools_common.wire_tool(api_adapter, tool, schema, tool, when=when):
            took = False
    _wired = took
    return took


def ready() -> bool:
    """Whether a canvas can be worked on this host: its tools registered and wired into the agents
    the API server builds, so a canvas's session is given them."""
    return _registered and _wired
