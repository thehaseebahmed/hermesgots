"""The Gallery: canvases published in the store repository, listed and installed by the host.

The store is a public repository whose CI writes ``index.json`` at its root: one entry a canvas,
each naming the package's path, its version, its size and its SHA-256, and the commit those
bytes were checked at (ADR 0180). The host reads the index from one address — the repository's
raw root, which ``GOTS_GALLERY_ROOT`` in the profile's ``.env`` replaces for a test or a fork —
keeps it an hour, and installs an entry by fetching its package at that pinned commit, refusing
bytes whose size or hash disagree with the index, and handing what is left to the import a
file takes (``canvas_transfer.import_``). So a Gallery canvas is a foreign canvas like any
imported one, and nothing the index says can make a page the hash didn't vouch for.

The store's own rules ride on top of an import's: a published canvas carries no data and
declares no MCP tool, since the Gallery is read by people with none of its author's servers. It may
carry recordings (``recordings.py``, ADR 0355), which are sound and nothing else.

An entry may also name phone screenshots, light and dark, each pinned by its own SHA-256 at the same
commit, and the index names the order its categories are shelved in (ADR 0335). The host fetches a
screenshot for the Marketplace and refuses bytes the index didn't vouch for, as it does a package.
"""

from __future__ import annotations

import hashlib
import json
import logging
import re
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple

from . import canvas_transfer, canvases, credentials, github
from .canvases import CanvasError, check_image, check_mark

logger = logging.getLogger(__name__)

FEATURE = "canvas_gallery"
UPDATES_FEATURE = "canvas_gallery_updates"
ROOT_ENV = "GOTS_GALLERY_ROOT"
DEFAULT_ROOT = "https://raw.githubusercontent.com/thehaseebahmed/gots-canvas-gallery"
BRANCH = "main"
INDEX_FORMAT = 1
INDEX_TTL_S = 3600
FAILURE_TTL_S = 30
# An index read is a hint, not a package: it is capped well under the package timeout so a store
# that hangs cannot hold one of github's three egress slots for the whole of TIMEOUT_S.
INDEX_TIMEOUT_S = 10
# How old a held index may be when a press reads it. It does not repeat the read the check just
# made, and it does not write a page pinned to a commit the notice never saw.
PRESS_INDEX_AGE_S = 30
MAX_INDEX_BYTES = 2 * 1024 * 1024
TIMEOUT_S = 20
SLUG = re.compile(r"^[a-z0-9]+(-[a-z0-9]+)*$")
COMMIT = re.compile(r"^[0-9a-f]{40}$")
SHA256 = re.compile(r"^[0-9a-f]{64}$")
UNREACHABLE = "The Gallery couldn't be reached"
MOST_SCREENS = 4
MAX_SCREEN_BYTES = 300 * 1024
THEMES = ("light", "dark")
MOST_CATEGORIES = 20
# A screenshot's bytes by their hash, since the hash is what the index pins: a new commit that keeps
# a picture keeps its place here, and the few dozen the store has stay well under a few MB.
_screens: Dict[str, bytes] = {}
MOST_HELD_SCREENS = 64

_lock = threading.Lock()
# One read of a store's index at a time: a cold cache is filled by whoever asks first.
_flights: Dict[str, threading.Lock] = {}
# A store's last answer: when it landed, the index or the refusal it was read in.
_cache: Dict[str, Tuple[float, Optional[Dict[str, Any]], Optional[CanvasError]]] = {}


def root() -> str:
    value = None
    try:
        value = credentials.env_lookup()(ROOT_ENV)
    except ImportError:
        logger.warning("gots: no credential pool, so %s is not honoured", ROOT_ENV)
    if isinstance(value, str) and value.strip().startswith(("https://", "http://")):
        return value.strip().rstrip("/")
    return DEFAULT_ROOT


def package_path(slug: str) -> str:
    return f"canvases/{slug}/package{canvas_transfer.SUFFIX}"


def screen_path(slug: str, number: int, theme: str) -> str:
    return f"canvases/{slug}/screens/{number}-{theme}.webp"


def _get(
    url: str, cap: int, timeout: float = TIMEOUT_S, *, received: Optional[Callable[[int], None]] = None
) -> bytes:
    """One file of the store, at most ``cap`` bytes, or a CanvasError in words a sheet can show."""
    request = urllib.request.Request(url, headers={"User-Agent": "Gots gallery"})
    try:
        with github.outbound(min(timeout, github.READ_TIMEOUT_S)):
            with urllib.request.urlopen(request, timeout=timeout) as response:
                if received is None:
                    raw = response.read(cap + 1)
                else:
                    chunks = bytearray()
                    while len(chunks) <= cap:
                        chunk = response.read(min(64 * 1024, cap + 1 - len(chunks)))
                        if not chunk:
                            break
                        chunks.extend(chunk)
                        received(len(chunks))
                    raw = bytes(chunks)
    except github.GitHubBusy as busy:
        raise CanvasError(str(busy), busy.status) from None
    except urllib.error.HTTPError as error:
        if error.code == 404:
            raise CanvasError("The Gallery doesn't have that file any more.", 404) from None
        raise CanvasError(f"{UNREACHABLE}: it answered {error.code}.", 502) from None
    except (urllib.error.URLError, OSError, ValueError) as error:
        raise CanvasError(f"{UNREACHABLE}: {getattr(error, 'reason', error)}.", 502) from None
    if len(raw) > cap:
        raise CanvasError(f"A Gallery file is at most {cap // (1024 * 1024)} MB.", 502)
    return raw


def _picture(check, raw: Any) -> Optional[str]:
    """``raw`` where the store's own rule for a canvas's picture or mark takes it, else None."""
    if not isinstance(raw, str) or not raw:
        return None
    try:
        return check(raw)
    except CanvasError:
        return None


Pin = Tuple[str, int]


def _screen_pins(slug: str, raw: Any) -> List[Dict[str, Pin]]:
    """An entry's screenshots as each theme's hash and size, in order. One whose path, hash or size
    the store's rules wouldn't write ends the list there, so a number always means the same picture."""
    pins: List[Dict[str, Pin]] = []
    for number, one in enumerate(raw if isinstance(raw, list) else [], start=1):
        if number > MOST_SCREENS or not isinstance(one, dict):
            break
        held: Dict[str, Pin] = {}
        for theme in THEMES:
            pin = one.get(theme)
            if not isinstance(pin, dict):
                continue
            sha, size = pin.get("sha256"), pin.get("size")
            if (
                pin.get("path") == screen_path(slug, number, theme)
                and isinstance(sha, str) and SHA256.match(sha)
                and isinstance(size, int) and not isinstance(size, bool) and 0 < size <= MAX_SCREEN_BYTES
            ):
                held[theme] = (sha, size)
        if "light" not in held:
            break
        pins.append(held)
    return pins


def _entry(raw: Any) -> Optional[Tuple[Dict[str, Any], str, List[Dict[str, Pin]]]]:
    """One index entry as the app lists it with the hashes it is pinned by, or None if untrusted."""
    if not isinstance(raw, dict):
        return None
    slug, path, sha = raw.get("slug"), raw.get("path"), raw.get("sha256")
    size, version, title = raw.get("size"), raw.get("version"), raw.get("title")
    if not (isinstance(slug, str) and SLUG.match(slug)):
        return None
    if path != package_path(slug):
        return None
    if not (isinstance(sha, str) and SHA256.match(sha)):
        return None
    if not isinstance(size, int) or isinstance(size, bool) or not 0 < size <= canvas_transfer.MAX_IMPORT_BYTES:
        return None
    if not (isinstance(version, str) and version.strip()) or not (isinstance(title, str) and title.strip()):
        return None

    def text(key: str, most: int) -> str:
        value = raw.get(key)
        return value.strip()[:most] if isinstance(value, str) else ""

    requires = raw.get("requires") if isinstance(raw.get("requires"), dict) else {}
    plugin = requires.get("plugin") if isinstance(requires.get("plugin"), str) else None
    screens = _screen_pins(slug, raw.get("screens"))
    return (
        {
            "slug": slug,
            "size": size,
            "version": version.strip()[:40],
            "title": title.strip()[:120],
            "summary": text("summary", 400),
            "category": text("category", 40),
            "mark": _picture(check_mark, raw.get("mark")),
            "image": _picture(check_image, raw.get("image")),
            "requires": {"plugin": plugin} if plugin else {},
            "screens": len(screens),
        },
        sha,
        screens,
    )


def parse_index(raw: bytes) -> Dict[str, Any]:
    """The index's entries this host can install, the commit their bytes are pinned at, the order
    its categories are shelved in, and each entry's hashes, which stay here and are never listed."""
    try:
        body = json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, ValueError):
        raise CanvasError("The Gallery's index isn't JSON.", 502) from None
    if not isinstance(body, dict) or body.get("format") != INDEX_FORMAT:
        raise CanvasError("The Gallery's index is a format this plugin doesn't read.", 502)
    commit = body.get("commit")
    if not (isinstance(commit, str) and COMMIT.match(commit)):
        raise CanvasError("The Gallery's index names no commit.", 502)
    rows = body.get("canvases") if isinstance(body.get("canvases"), list) else []
    pins: Dict[str, str] = {}
    screens: Dict[str, List[Dict[str, Pin]]] = {}
    entries = []
    for row in rows:
        found = _entry(row)
        if found and found[0]["slug"] not in pins:
            pins[found[0]["slug"]] = found[1]
            screens[found[0]["slug"]] = found[2]
            entries.append(found[0])
    named = body.get("categories") if isinstance(body.get("categories"), list) else []
    categories: List[str] = []
    for one in named:
        if isinstance(one, str) and one.strip() and one.strip()[:40] not in categories:
            categories.append(one.strip()[:40])
    return {
        "commit": commit,
        "canvases": entries,
        "categories": categories[:MOST_CATEGORIES],
        "pins": pins,
        "screens": screens,
    }


def index(fresh: bool = False, max_age: Optional[float] = None) -> Dict[str, Any]:
    """The store's index, from the hour's cache unless ``fresh`` asks for it read again.

    ``max_age`` is the oldest a held index may be, in seconds, for a caller that needs it newer than
    the hour's without paying for a read the last one just made; a held failure stands for its own
    short while, which ``fresh`` is the one way past.
    """
    base = root()
    with _lock:
        flight = _flights.setdefault(base, threading.Lock())
    with flight:
        with _lock:
            held = _cache.get(base)
        if held and not fresh:
            age = time.monotonic() - held[0]
            if held[1] is not None and age < (INDEX_TTL_S if max_age is None else max_age):
                return {**held[1], "base": base}
            if held[2] is not None and age < FAILURE_TTL_S:
                raise held[2]
        try:
            found = parse_index(
                _get(f"{base}/{BRANCH}/index.json", MAX_INDEX_BYTES, INDEX_TIMEOUT_S)
            )
        except CanvasError as error:
            with _lock:
                _cache[base] = (time.monotonic(), None, error)
            raise
        with _lock:
            _cache[base] = (time.monotonic(), found, None)
    return {**found, "base": base}


def is_newer(latest: str, current: str) -> bool:
    """Whether the store's ``latest`` is past ``current``: by number where both read as one, and
    otherwise wherever they differ, since the store refuses a changed package that keeps its version.

    The store's policy, not the package's: a requirement (``needs_newer``) that isn't a number is
    never newer, where a republished version that isn't one is.
    """
    ahead = canvas_transfer.version_tuple(latest)
    held = canvas_transfer.version_tuple(current)
    return latest != current if not (ahead and held) else ahead > held


def listing(plugin_version: str) -> Dict[str, Any]:
    held = index()
    rows = []
    for entry in held["canvases"]:
        needs = _needs(entry, plugin_version)
        rows.append({**entry, **({"needs": needs} if needs else {})})
    return {"canvases": rows, "categories": held.get("categories", [])}


def screen(slug: Any, number: Any, theme: Any) -> bytes:
    """One of a canvas's screenshots, as WebP bytes the index pinned. A dark one the canvas lacks is
    its light one, since a picture of the page beats none. Blocking."""
    if not (isinstance(slug, str) and SLUG.match(slug)):
        raise CanvasError("Name a Gallery canvas by its slug.")
    try:
        number = int(number)
    except (TypeError, ValueError):
        raise CanvasError("Name a screenshot by its number.") from None
    held = index()
    pins = held.get("screens", {}).get(slug)
    if pins is None:
        raise CanvasError("The Gallery has no canvas by that name.", 404)
    if not 1 <= number <= len(pins):
        raise CanvasError("This canvas has no such screenshot.", 404)
    shown = theme if theme in pins[number - 1] else "light"
    sha, size = pins[number - 1][shown]
    with _lock:
        kept = _screens.get(sha)
    if kept is not None:
        return kept
    raw = _get(f"{held['base']}/{held['commit']}/{screen_path(slug, number, shown)}", MAX_SCREEN_BYTES)
    if len(raw) != size or hashlib.sha256(raw).hexdigest() != sha:
        raise CanvasError("This screenshot doesn't match the Gallery's index.", 502)
    if raw[:4] != b"RIFF" or raw[8:12] != b"WEBP":
        raise CanvasError("This screenshot isn't a WebP.", 502)
    with _lock:
        if len(_screens) >= MOST_HELD_SCREENS:
            _screens.pop(next(iter(_screens)))
        _screens[sha] = raw
    return raw


def package_of(entry: Dict[str, Any], sha256: str, raw: bytes) -> Any:
    if len(raw) != entry["size"] or hashlib.sha256(raw).hexdigest() != sha256:
        raise CanvasError(
            "This canvas's file doesn't match the Gallery's index, so it wasn't installed.", 502
        )
    try:
        package = json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, ValueError):
        raise CanvasError("This canvas's file isn't JSON.", 502) from None
    if isinstance(package, dict):
        if package.get("data"):
            raise CanvasError("A Gallery canvas carries no data, and this one does.", 502)
        page = package.get("page") if isinstance(package.get("page"), dict) else {}
        if page.get("tools"):
            raise CanvasError("A Gallery canvas declares no tools, and this one does.", 502)
    return package


def _find(held: Dict[str, Any], slug: str) -> Optional[Dict[str, Any]]:
    return next((one for one in held["canvases"] if one["slug"] == slug), None)


def _needs(entry: Dict[str, Any], plugin_version: str) -> Optional[str]:
    return canvas_transfer.needs_newer(entry["requires"].get("plugin"), plugin_version)


def _refuse_newer(entry: Dict[str, Any], plugin_version: str) -> None:
    needs = _needs(entry, plugin_version)
    if needs:
        raise CanvasError(
            f"This canvas needs plugin {needs} or newer, and this bot runs {plugin_version}. "
            "Update the bot's plugin, then try again."
        )


def _package(
    held: Dict[str, Any], entry: Dict[str, Any], progress: Optional[Callable[..., None]] = None
) -> Any:
    slug = entry["slug"]
    url = f"{held['base']}/{held['commit']}/{package_path(slug)}"
    if progress is None:
        raw = _get(url, canvas_transfer.MAX_IMPORT_BYTES)
    else:
        size = entry["size"]
        progress("downloading", received=0)
        raw = _get(url, canvas_transfer.MAX_IMPORT_BYTES,
                   received=lambda count: progress("downloading", received=min(count, size)))
        progress("verifying")
    return package_of(entry, held["pins"][slug], raw)


def _source(held: Dict[str, Any], entry: Dict[str, Any]) -> canvases.GallerySource:
    return {
        "store": held["base"],
        "slug": entry["slug"],
        "version": entry["version"],
        "commit": held["commit"],
    }


def install(
    path: Path, *, bot_id: Optional[str], slug: Any, plugin_version: str,
    progress: Optional[Callable[..., None]] = None,
) -> Dict[str, Any]:
    """Installs one Gallery canvas as a foreign canvas of this bot's, from its pinned bytes.

    The index is read afresh, so an install is at most two fetches and a slug the store has added
    since the hour's cache is found.
    """
    if not (isinstance(slug, str) and SLUG.match(slug)):
        raise CanvasError("Name a Gallery canvas by its slug.")
    held = index(fresh=True)
    entry = _find(held, slug)
    if entry is None:
        raise CanvasError("The Gallery has no canvas by that name.", 404)
    _refuse_newer(entry, plugin_version)
    if progress is not None:
        progress("checking", title=entry["title"], mark=entry["mark"], total=entry["size"])
    package = _package(held, entry, progress)
    if progress is not None:
        progress("installing")
    return canvas_transfer.import_(
        path,
        bot_id=bot_id,
        package=package,
        plugin_version=plugin_version,
        source=_source(held, entry),
        summary=canvas_transfer.INSTALLED,
    )


def _installed(path: Path, canvas_id: str) -> Dict[str, Any]:
    source = canvases.source(path, canvas_id)
    if source is None:
        raise CanvasError("There is no such canvas.", 404)
    if not source:
        raise CanvasError("This canvas didn't come from the Gallery.", 409)
    return source


def _installed(path: Path, canvas_id: str) -> canvases.GallerySource:
    """The provenance an update is judged against, or the refusal that stops it where there is
    none. ``canvases.source`` answers 404 for a canvas this store doesn't have."""
    source = canvases.source(path, canvas_id)
    if source is None:
        raise CanvasError("This canvas didn't come from the Gallery.", 409)
    return source


def check(path: Path, canvas_id: str, plugin_version: str) -> Dict[str, Any]:
    """Whether the store holds a newer version of this canvas, from the index the list keeps.

    Answers the version installed and, where the store has moved past it, the one it would take and
    the plugin that one needs. A canvas from another store — and a slug the store no longer lists —
    says ``listed`` false rather than offering nothing.
    """
    source = _installed(path, canvas_id)
    # The store's own root first: another store's canvas is not listed here whatever this host's
    # index holds, and asking for the index would be a read whose answer cannot depend on it.
    if source.get("store") != root():
        return {"current": source["version"], "listed": False}
    entry = _find(index(), source["slug"])
    answer: Dict[str, Any] = {"current": source["version"], "listed": entry is not None}
    if entry and is_newer(entry["version"], source["version"]):
        answer["latest"] = entry["version"]
        needs = _needs(entry, plugin_version)
        if needs:
            answer["needs"] = needs
    return answer


def update(path: Path, canvas_id: str, plugin_version: str) -> Dict[str, Any]:
    """Writes the store's newer page as this canvas's next version, from its pinned bytes.

    The new page goes through the import's own reader and the store's rules, as an install does.
    The package's recordings go in with it, each group over the one of its name. Nothing else of the
    canvas moves: its title, picture, data, memory and tests stay as they are, and Undo takes the page
    back with the record's source, so the update can be offered again (ADR 0181). A build working on the canvas refuses the press before any bytes are fetched.
    """
    source = _installed(path, canvas_id)
    if source.get("store") != root():
        raise CanvasError(
            "This canvas came from another Gallery store than this host reads.",
            409,
            "canvas_update_foreign_store",
        )
    if canvases.open_build(path, canvas_id):
        raise CanvasError(
            "A build is working on this canvas. Update it once the build has finished.", 409
        )
    held = index(max_age=PRESS_INDEX_AGE_S)
    entry = _find(held, source["slug"])
    if entry is None:
        raise CanvasError(
            "The Gallery no longer lists this canvas.", 404, "canvas_update_unlisted"
        )
    if not is_newer(entry["version"], source["version"]):
        raise CanvasError(
            f"This canvas is already version {source['version']}.", 409, "canvas_update_latest"
        )
    _refuse_newer(entry, plugin_version)
    parts = canvas_transfer.read(_package(held, entry), plugin_version)
    return canvases.take_update(
        path,
        canvas_id,
        html=parts["html"],
        tools=parts["tools"],
        source=_source(held, entry),
        expected=source,
        widget_html=parts["widget_html"],
        widget_meta=parts["widget_meta"],
        recordings=parts["recordings"],
    )


def forget() -> None:
    with _lock:
        _cache.clear()
        _screens.clear()


__all__: List[str] = [
    "FEATURE",
    "UPDATES_FEATURE",
    "index",
    "listing",
    "screen",
    "install",
    "check",
    "update",
    "is_newer",
    "parse_index",
    "package_of",
    "forget",
]
