"""A canvas as a file: what an export holds, and what an import makes of one.

One format serves the export a user saves, the import that reads it back and the Gallery's packages
later, so a canvas installed from the store is the same thing as one a friend sent. A package is
the page the canvas shows, the tools that version declares, the canvas's memory and tests, and its
data only when the user asked for it. A Gallery package may add ``recordings`` (``recordings.py``);
an export never writes them, since what a canvas keeps is its reader's data. It never carries the canvas's history, its grants, its chat
or its build sessions, the draft, its place in a list, or anything that names this bot or its host:
those are this host's, and a file is something the user hands to somebody else.

An import makes an ordinary canvas — its record, a chat of its own and version 1 — whose requests
are builds and whose page is marked foreign (ADR 0178), so it runs under the tighter sandbox until
the user trusts it. No run is queued: nothing about an import asks the bot to do anything.
"""

from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from . import attachments, canvases, events, recordings
from .canvases import CanvasError

FEATURE = "canvas_transfer"
KIND = "gots-canvas"
FORMAT = 1
# The oldest plugin that reads format 1: a package says it so a host from before can refuse it in
# words rather than half-read it.
FORMAT_PLUGIN = "0.129.0"
SUFFIX = ".gots-canvas.json"
# One request body, as an attachment's is: Hermes refuses a body over 10 MB.
MAX_IMPORT_BYTES = attachments.MAX_BYTES
MAX_DOCS = 20000
# What an import's first version says it is, where a build's would carry its summary.
IMPORTED = "Imported from a file."
INSTALLED = "Installed from the Gallery."

# The file is compact JSON with its text left as text, and its data spliced in from the store's own
# JSON, so the bytes an export weighs are the bytes it ships and the bytes an import is held to.
_DATA_OPEN = ',"data":['


def version_tuple(value: Any) -> Optional[Tuple[int, ...]]:
    """A version as ``(major, minor, patch)``, or None where it doesn't read as one."""
    if not isinstance(value, str):
        return None
    found = re.match(r"^(\d+)\.(\d+)\.(\d+)", value.strip())
    return tuple(int(part) for part in found.groups()) if found else None


def needs_newer(requires: Any, plugin_version: str) -> Optional[str]:
    """The plugin version ``requires`` names where it is newer than this host's, else None.

    A requirement that doesn't read as a version is never newer: it names no version this host can
    be behind.
    """
    needed, held = version_tuple(requires), version_tuple(plugin_version)
    return requires.strip() if needed and held and needed > held else None


def _megabytes(size: int) -> str:
    return f"{size / (1024 * 1024):.1f} MB"


def too_big(size: int) -> str:
    """The sentence a file past ``MAX_IMPORT_BYTES`` is refused in, on the way out and the way in."""
    return (
        f"A canvas file can be at most {canvases.cap_words(MAX_IMPORT_BYTES)}; this one is "
        f"{_megabytes(size)}."
    )


def _text(value: Any) -> str:
    return json.dumps(value, separators=(",", ":"), ensure_ascii=False)


def _entry_head(collection: str, doc_id: str) -> str:
    return '{"collection":' + _text(collection) + ',"id":' + _text(doc_id) + ',"doc":'


def _head(path: Path, canvas_id: str) -> Tuple[Dict[str, Any], str]:
    found = canvases.current(path, canvas_id, documents=False)
    if not found.get("version") or not found.get("html"):
        raise CanvasError("This canvas has no page yet, so there is nothing to export.", 409)
    canvas: Dict[str, Any] = {"title": found["title"]}
    if found.get("mark"):
        canvas["mark"] = found["mark"]
    if found.get("image"):
        canvas["image"] = found["image"]
    package: Dict[str, Any] = {
        "format": FORMAT,
        "kind": KIND,
        "canvas": canvas,
        "page": {"html": found["html"], "tools": list(found.get("tools") or [])},
        "requires": {"plugin": FORMAT_PLUGIN},
        "memory": canvases.folder_text(path, canvas_id, canvases.MEMORY) or "",
        "tests": canvases.tests_of(path, canvas_id),
    }
    if found.get("widget_html"):
        # Optional inside format 1: older hosts ignore unknown keys and import the main page.
        package["widget"] = {
            "html": found["widget_html"],
            "meta": found.get("widget") or canvases.check_widget_meta(None),
        }
    return found, _text(package)


def _weigh(head: str, sizes: Optional[List[tuple]]) -> int:
    """What the file weighs with ``sizes``' documents spliced in, before any of them is read."""
    total = len(head.encode("utf-8"))
    if sizes is None:
        return total
    entries = sum(len(_entry_head(c, i).encode("utf-8")) + length + 1 for c, i, length in sizes)
    return total + len(_DATA_OPEN) + entries + max(len(sizes) - 1, 0) + 1


def _refuse(size: int, documents: int, data: bool) -> None:
    if data and documents > MAX_DOCS:
        raise CanvasError(
            f"This canvas holds {documents} documents, and an import takes at most {MAX_DOCS}. "
            "Export it without its data.",
            413,
        )
    if size > MAX_IMPORT_BYTES:
        words = too_big(size)
        raise CanvasError(f"{words} Export it without its data." if data else words, 413)


def export(path: Path, canvas_id: str, data: bool = False) -> bytes:
    """A canvas as the bytes of its file: the version the user sees, its memory and tests, and its
    data if asked.

    The page is the published version, never a build's draft: a draft is work the user hasn't seen.
    A file no import could take is refused here, weighed before a document is read.
    """
    _, head = _head(path, canvas_id)
    sizes = canvases.stored_sizes(path, canvas_id) if data else None
    _refuse(_weigh(head, sizes), len(sizes or []), data)
    if not data:
        return head.encode("utf-8")
    rows = canvases.stored_docs(path, canvas_id)
    entries = ",".join(_entry_head(c, i) + value + "}" for c, i, value in rows)
    body = (head[:-1] + _DATA_OPEN + entries + "]}").encode("utf-8")
    # The documents can move between the weighing and the read; the cap holds the bytes that ship.
    _refuse(len(body), len(rows), data)
    return body


def summary(path: Path, canvas_id: str) -> Dict[str, Any]:
    """What the Export sheet says before the user picks: how many documents, and what the file would
    weigh with them — the number the export refuses on."""
    _, head = _head(path, canvas_id)
    sizes = canvases.stored_sizes(path, canvas_id)
    return {
        "documents": len(sizes),
        "bytes": _weigh(head, sizes),
        "max_bytes": MAX_IMPORT_BYTES,
        "max_docs": MAX_DOCS,
    }


def read(package: Any, plugin_version: str) -> Dict[str, Any]:
    """A package checked whole, and the parts an import writes.

    Every refusal is made here, before anything is written, so an import either makes a canvas or
    leaves no trace.
    """
    if not isinstance(package, dict) or package.get("kind") != KIND:
        raise CanvasError("This file isn't a Gots canvas.")
    made = package.get("format")
    if not isinstance(made, int) or isinstance(made, bool):
        raise CanvasError("This file isn't a Gots canvas: it names no format.")
    if made > FORMAT:
        raise CanvasError(
            "This canvas was exported by a newer Gots than this bot runs. Update the bot's plugin "
            "and import it again."
        )
    requires = package.get("requires") if isinstance(package.get("requires"), dict) else {}
    needed = needs_newer(requires.get("plugin"), plugin_version)
    if needed:
        raise CanvasError(
            f"This canvas needs plugin {needed} or newer, and this bot runs "
            f"{plugin_version}. Update the bot's plugin and import it again."
        )
    canvas = package.get("canvas")
    if not isinstance(canvas, dict) or not isinstance(canvas.get("title"), str) or not canvas["title"].strip():
        raise CanvasError("This canvas has no title.")
    page = package.get("page")
    if not isinstance(page, dict):
        raise CanvasError("This file holds no page.")
    html = page.get("html")
    try:
        canvases.scan(html)
    except CanvasError as error:
        raise CanvasError(f"This canvas's page can't be imported: {error}") from None
    raw_tools = page.get("tools") or []
    if not isinstance(raw_tools, list):
        raise CanvasError("A page's tools are a list of names.")
    tools = json.loads(canvases._tools(raw_tools) or "[]") if raw_tools else []
    mark = canvases.check_mark(canvas["mark"]) if canvas.get("mark") else None
    image = canvases.check_image(canvas["image"]) if canvas.get("image") else None
    memory = package.get("memory") or ""
    if not isinstance(memory, str):
        raise CanvasError("A canvas's memory is text.")
    tests = package.get("tests") or []
    if not isinstance(tests, list) or not all(canvases.is_test(one) for one in tests):
        raise CanvasError("A canvas's tests are named scripts, each a name and a script.")
    docs = package.get("data") or []
    if not isinstance(docs, list):
        raise CanvasError("A canvas's data is a list of documents.")
    if len(docs) > MAX_DOCS:
        raise CanvasError(f"An import carries at most {MAX_DOCS} documents; this one carries {len(docs)}.")
    stored = []
    for one in docs:
        if not isinstance(one, dict) or "doc" not in one:
            raise CanvasError("Each of a canvas's documents is a collection, an id and a doc.")
        stored.append(
            (
                canvases._name(one.get("collection"), "collection"),
                canvases._name(one.get("id"), "id"),
                canvases._json(one["doc"]),
            )
        )
    sound = recordings.read(package.get("recordings"))
    widget_html: Optional[str] = None
    widget_meta: Optional[Dict[str, Any]] = None
    raw_widget = package.get("widget")
    if raw_widget is not None:
        if not isinstance(raw_widget, dict):
            raise CanvasError("A canvas's widget is an object with html and optional meta.")
        raw_whtml = raw_widget.get("html")
        try:
            canvases.scan_widget(raw_whtml)
            widget_meta = canvases.check_widget_meta(raw_widget.get("meta"))
        except CanvasError as error:
            raise CanvasError(f"This canvas's widget can't be imported: {error}") from None
        widget_html = raw_whtml
    return {
        "title": canvases.title_of(canvas["title"]),
        "mark": mark,
        "image": image,
        "html": html,
        "tools": tools,
        "widget_html": widget_html,
        "widget_meta": widget_meta,
        "memory": memory,
        "tests": tests,
        "data": stored,
        "recordings": sound,
    }


def import_(
    path: Path,
    *,
    bot_id: Optional[str],
    package: Any,
    plugin_version: str,
    source: Optional[canvases.GallerySource] = None,
    summary: str = IMPORTED,
) -> Dict[str, Any]:
    """A canvas from a package, marked foreign, at version 1. No run is queued.

    ``source`` is where a Gallery canvas came from (``gallery.install``), kept on its record and on
    its first version so an update can be offered and then undone; a file brought in has none, and
    says so in ``summary``. A cap only the store can judge — the canvas's data, its folder — is
    broken after the canvas is made, so it takes everything back, chat included: a refused import
    leaves no canvas behind.
    """
    parts = read(package, plugin_version)
    found = canvases.admit(
        path,
        bot_id=bot_id,
        title=parts["title"],
        builds=True,
        foreign=True,
        mark=parts["mark"],
        source=source,
    )
    canvas_id, chat = found["id"], (found["chat_id"], found["session_id"])
    try:
        write_kwargs: Dict[str, Any] = {
            "html": parts["html"],
            "tools": parts["tools"],
            "fields": {
                "summary": summary,
                **({"store_version": source["version"]} if source else {}),
            },
            "image": parts["image"],
        }
        if parts["widget_html"]:
            write_kwargs["widget_html"] = parts["widget_html"]
            write_kwargs["widget_meta"] = parts["widget_meta"]
        written = canvases.write(path, canvas_id, **write_kwargs)
        if parts["memory"]:
            canvases.keep(path, canvas_id, canvases.MEMORY, parts["memory"])
        if parts["tests"]:
            canvases.keep(path, canvas_id, canvases.TESTS, json.dumps(parts["tests"]))
        canvases.put_docs(path, canvas_id, parts["recordings"] + parts["data"])
    except CanvasError as error:
        canvases.discard(path, canvas_id, chat)
        raise CanvasError(f"This canvas can't be imported: {error}", error.status) from None
    except Exception:
        canvases.discard(path, canvas_id, chat)
        raise
    events.note("canvas", found["session_id"], path, True)
    return {**written, "documents": len(parts["recordings"]) + len(parts["data"])}


def unmet_tools(tools: List[str], servers: List[str]) -> List[str]:
    """The declared tools whose server this host has no MCP server for, in the page's order."""
    have = set(servers)
    return [tool for tool in tools if tool.split(".", 1)[0] not in have]
