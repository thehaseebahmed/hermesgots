"""The marketplace: finding skills, MCP servers, Hermes plugins and canvases, and adding them to a bot.

``market_sources.py`` reads the places listings come from; this is what the app asks. Every add goes
through Hermes's own machinery and never round it: a skill through its hub installer (quarantine and
scan), a server through the config writer and validator ``mcp.py`` already uses, a plugin through the
catalogue installer at the commit the catalogue pinned, a canvas through the Gallery's own install
(``gallery.py``: pinned bytes, a foreign canvas that runs locked down). Hermes's verdict stands. A scan that only
warns can be passed by the reader, once they have been shown what it found; a dangerous one can't.

An add runs on a thread of its own, so it finishes with the app closed, and the app reads how it went
from ``jobs``. Its state words:

- ``adding``; ``added``; ``failed`` with Hermes's reason.
- ``scan``: the scan found something to weigh (``findings``). Adding again with ``anyway`` passes it.
- ``refused``: the scan's verdict is dangerous, which nothing passes.
- ``signin``: the server is in the bot's config and waits for the reader to sign in to it
  (``server`` names it for the ``mcp/<name>/access`` routes).
- ``asks``: the plugin is on, and wants more than a plugin gets (``asks``): ``allow`` answers it.
"""

from __future__ import annotations

import io
import json
import logging
import os
import re
import threading
import time
import urllib.parse
from pathlib import Path
from typing import Any, Callable, Dict, Iterator, List, Optional, Tuple

from . import market_kept as kept
from . import market_sources as sources
from . import mcp, skill_catalog, store
from .market_sources import MarketError, load, text
from .profile_scope import thread_scope

logger = logging.getLogger(__name__)

UNAVAILABLE = "This Hermes version can't add from the marketplace."
KINDS = ("skill", "mcp", "plugin", "canvas")
TABS = {"discover": KINDS, "skills": ("skill",), "mcp": ("mcp",), "plugins": ("plugin",),
        "canvases": ("canvas",)}
CANVAS_UNAVAILABLE = "This bot can't hold canvases."
GALLERY_BY = "Gots Gallery"
# A home's shelf holds a few rows, its own page the whole of it up to here, and a search as many.
SHELF_ROWS = 6
MOST_ROWS = 90
# How long a finished add is still told to an app that asks.
JOB_KEPT_S = 24 * 3600
MAX_PICTURE = 4 * 1024 * 1024


def _scope(profile: Optional[str]) -> Any:
    return load("hermes_cli.web_server_profiles", "_config_profile_scope")(profile)


# -------------------------------------------------------------------------------------------- gates

_NEEDS: Dict[str, Tuple[Tuple[str, str], ...]] = {
    "skill": (
        ("hermes_cli.skills_hub", "do_install"),
        ("hermes_cli.skills_hub", "_resolve_source_meta_and_bundle"),
        ("tools.skills_hub", "HubLockFile"),
        ("tools.skills_hub_official", "OptionalSkillSource"),
        ("tools.skills_hub_search", "create_source_router"),
        ("tools.skills_hub_install", "quarantine_bundle"),
        ("tools.skills_hub_install", "discard_quarantine"),
        ("tools.skills_guard", "scan_skill"),
        ("tools.skills_guard", "should_allow_install"),
    ),
    "plugin": (
        ("hermes_cli.plugin_catalog", "load_catalog_live"),
        ("hermes_cli.plugins_cmd", "dashboard_install_plugin"),
        ("hermes_cli.plugins_cmd", "dashboard_remove_user_plugin"),
        ("hermes_cli.plugins_cmd", "dashboard_set_agent_plugin_enabled"),
        ("hermes_cli.plugins_cmd", "_discover_all_plugins"),
        ("hermes_cli.plugins_cmd", "_get_enabled_set"),
        ("hermes_cli.plugins_cmd_catalog", "read_catalog_sidecar"),
        ("hermes_cli.config", "save_env_value"),
    ),
}


def _gate(kind: str) -> Optional[str]:
    if kind == "mcp":
        return mcp.customisable()
    if kind == "canvas":
        # The Gallery's installs are imports, offered where a canvas can be built at all (ADR 0180).
        from . import canvas_guide, canvases

        return None if canvases.ready() and canvas_guide.ready() else CANVAS_UNAVAILABLE
    try:
        load("hermes_cli.web_server_profiles", "_config_profile_scope")
        for module, name in _NEEDS[kind]:
            load(module, name)
    except MarketError as error:
        return str(error)
    return None


def skills_available() -> Optional[str]:
    return _gate("skill")


def servers_available() -> Optional[str]:
    return _gate("mcp")


def plugins_available() -> Optional[str]:
    return _gate("plugin")


def canvases_available() -> Optional[str]:
    return _gate("canvas")


def installed_available() -> Optional[str]:
    """The added list holds every skill and server with the controls this host offers."""
    return None


def available() -> Optional[str]:
    """Why this host has no marketplace, or None when it can add at least one kind of thing."""
    gates = [_gate(kind) for kind in KINDS]
    return gates[0] if all(gates) else None


FEATURES: Tuple[Tuple[str, Callable[[], Optional[str]]], ...] = (
    ("market", available),
    ("market_installed", installed_available),
    ("market_skills", skills_available),
    ("market_mcp", servers_available),
    ("market_plugins", plugins_available),
    ("market_canvases", canvases_available),
)


# ------------------------------------------------------------------------------------------ browsing


def _shown(row: Dict[str, Any], page: bool = False) -> Dict[str, Any]:
    """A listing as the app reads it: nothing this module keeps for itself, and a row's few facts."""
    said = {k: v for k, v in row.items() if not k.startswith("_") and v not in ("", None, [])}
    if not page:
        said.pop("about", None)
    elif said.get("about") == said.get("does"):
        said.pop("about", None)
    return said


def _kinds(tab: Any) -> Tuple[str, ...]:
    if tab not in TABS:
        raise MarketError("There is no such tab.", 400)
    return tuple(kind for kind in TABS[tab] if _gate(kind) is None)


def _kept(ids: List[str], kinds: Tuple[str, ...]) -> List[Dict[str, Any]]:
    """The listings a shelf of Gots's own names, without the ones their source no longer has."""
    rows = []
    for one in ids:
        kind, _, key = one.partition(":")
        if kind not in kinds:
            continue
        try:
            row = (
                sources.kept_server(key) if kind == "mcp"
                else sources.skill_row(key) if kind == "skill"
                else sources.plugin_row(key)
            )
        except MarketError:
            continue
        if row:
            rows.append(row)
    return rows


Shelf = Tuple[str, str, Callable[[], List[Dict[str, Any]]]]
# Hermes's own skill folders, the ones a person browses first, first.
_FOLDER_ORDER = ("creative", "productivity", "research", "health", "finance", "communication", "media",
                 "software-development", "web-development", "devops")
_FOLDER_NAMES = {"software-development": "Coding", "mlops": "Machine learning", "devops": "Servers",
                 "web-development": "Web development", "autonomous-ai-agents": "Other agents"}


def _own_shelves(shelves: List[kept.Shelf], kinds: Tuple[str, ...]) -> List[Shelf]:
    return [(f"{name}", title, lambda ids=ids: _kept(ids, kinds)) for name, title, ids in shelves]


def _skill_shelves() -> List[Shelf]:
    folders: Dict[str, List[Dict[str, Any]]] = {}
    for row in sources.skills_index().values():
        if row["_shelf"]:
            folders.setdefault(row["_shelf"], []).append(row)
    order = [f for f in _FOLDER_ORDER if f in folders]
    order += sorted(f for f in folders if f not in order and len(folders[f]) > 2)

    def of(folder: str) -> List[Dict[str, Any]]:
        # The ones Gots has plain words for lead, then the rest by name.
        return sorted(folders[folder], key=lambda r: (r["id"] not in kept.KEPT, r["name"].lower()))

    return [("popular", "Popular", sources.popular)] + [
        (f"folder-{f}", _FOLDER_NAMES.get(f, sources.spoken(f)), lambda f=f: of(f)) for f in order
    ]


def _plugin_shelves() -> List[Shelf]:
    rows = list(sources.plugins().values())

    def of(category: str) -> List[Dict[str, Any]]:
        found = [r for r in rows if category in r.get("tags", [])]
        return sorted(found, key=lambda r: (r["id"] not in kept.KEPT, not r.get("vouched")))

    return [(f"category-{key}", title, lambda key=key: of(key)) for key, title in sources.CATEGORIES]


# ------------------------------------------------------------------------------------------- canvases


def _plugin_version() -> str:
    from . import VERSION

    return VERSION


def _canvas_row(entry: Dict[str, Any]) -> Dict[str, Any]:
    """A Gallery entry as a listing. Its mark is the canvas's own, which the app draws as a canvas's."""
    summary = text(entry.get("summary"))
    row = {
        "id": f"canvas:{entry['slug']}", "kind": "canvas", "name": entry["title"],
        "does": sources.one_line(summary), "about": summary, "by": GALLERY_BY,
        "version": entry["version"], "canvasMark": text(entry.get("mark")),
        "tags": [text(entry.get("category")).lower()] if entry.get("category") else [],
        "category": text(entry.get("category")), "screens": entry.get("screens") or None,
    }
    return {k: v for k, v in row.items() if v not in ("", None, [])}


def _gallery() -> Dict[str, Any]:
    from . import gallery
    from .canvases import CanvasError

    try:
        return gallery.listing(_plugin_version())
    except CanvasError as error:
        raise MarketError(str(error), error.status) from error


def _canvas_rows() -> List[Dict[str, Any]]:
    """The Gallery's canvases this host can install, as listings. One that needs a newer plugin is
    left out, as the Gallery's own sheet left it out, since adding it could only be refused."""
    return [_canvas_row(entry) for entry in _gallery()["canvases"] if not entry.get("needs")]


OTHER_CANVASES = "More canvases"


def _canvas_shelves() -> List[Shelf]:
    """One shelf a category, in the order the store names them, then any it doesn't name by name,
    and the ones with no category last. A store that can't be read is one shelf whose read fails,
    so the tab says so as it did before it had shelves (ADR 0335)."""
    try:
        held = _gallery()
    except MarketError:
        return [("gallery", "Gallery", _canvas_rows)]
    rows = _canvas_rows()
    found = {row.get("category", "") for row in rows}
    order = [one for one in held.get("categories", []) if one in found]
    order += sorted(one for one in found if one and one not in order)
    order += [""] if "" in found else []

    def of(category: str) -> List[Dict[str, Any]]:
        return [row for row in rows if row.get("category", "") == category]

    return [
        (f"category-{one.lower() or 'other'}", one or OTHER_CANVASES, lambda one=one: of(one))
        for one in order
    ]


def search_canvases(query: str) -> List[Dict[str, Any]]:
    words = query.lower().split()
    return [row for row in _canvas_rows()
            if all(word in " ".join([row["name"], row.get("about", ""), *row.get("tags", [])]).lower()
                   for word in words)]


def _canvas_detail(key: str) -> Dict[str, Any]:
    found = next((row for row in _canvas_rows() if row["id"] == f"canvas:{key}"), None)
    if found is None:
        raise MarketError("That canvas isn't in the Gallery any more.", 404)
    return found


def _shelves(tab: str, kinds: Tuple[str, ...]) -> List[Shelf]:
    if tab == "discover":
        # The Gallery is the one source of canvases, so it is one shelf after Gots's own.
        return _own_shelves(kept.DISCOVER, kinds) + (
            [("canvases", "Canvases", _canvas_rows)] if "canvas" in kinds else []
        )
    if tab == "canvases":
        return _canvas_shelves() if kinds else []
    if tab == "mcp":
        # A server that comes inside a plugin is added as that plugin, where the host can.
        return _own_shelves(kept.MCP, tuple({*kinds, *(["plugin"] if _gate("plugin") is None else [])}))
    if not kinds:
        return []
    return _skill_shelves() if tab == "skills" else _plugin_shelves()


def home(_profile: Optional[str], tab: Any) -> Dict[str, Any]:
    """One tab's shelves, a few rows each, and on Discover the covers over them. Blocking."""
    kinds = _kinds(tab)
    covers = _kept(kept.COVERS, kinds) if tab == "discover" else []
    shelves = []
    for name, title, rows in _shelves(tab, kinds):
        try:
            found = rows()
        except MarketError:
            # A source that didn't answer costs its own shelves and nothing else.
            if tab != "discover":
                raise
            continue
        if found:
            shelves.append({"id": name, "title": title, "count": min(len(found), MOST_ROWS),
                            "items": [_shown(row) for row in found[:SHELF_ROWS]]})
    # An empty store, or one whose canvases all need a newer plugin, is a tab with nothing in it yet,
    # not a read that failed: Canvases still has its import.
    if not shelves and not covers and tab != "canvases":
        raise MarketError("The marketplace couldn't be read.", 502)
    return {"covers": [_shown(row) for row in covers if row.get("cover")], "shelves": shelves}


def shelf(_profile: Optional[str], tab: Any, name: Any) -> Dict[str, Any]:
    """The whole of one shelf. Blocking."""
    for one, title, rows in _shelves(tab, _kinds(tab)):
        if one == name:
            found = rows()[:MOST_ROWS]
            if name == "popular":
                found = sources.described_all(found, 30)
            return {"id": one, "title": title, "items": [_shown(row) for row in found]}
    raise MarketError("That shelf isn't in the marketplace any more.", 404)


def search(_profile: Optional[str], tab: Any, words: Any) -> Dict[str, Any]:
    """Every listing with the words, the likeliest first. One source that is down is left out, and
    named in ``missing``; when none answered, that is the refusal. Blocking."""
    query = " ".join(text(words).split())[:80]
    kinds = _kinds(tab)
    if not query:
        return {"items": [], "missing": []}
    look = {"skill": sources.search_skills, "mcp": sources.search_servers, "plugin": sources.search_plugins,
            "canvas": search_canvases}
    found: List[Dict[str, Any]] = []
    missing: List[str] = []
    reason: Optional[MarketError] = None
    for kind in kinds:
        try:
            found += look[kind](query)
        except MarketError as error:
            missing.append(kind)
            reason = error
    if reason and len(missing) == len(kinds):
        raise reason
    ranked = sources.described_all(sources.rank(found, query)[:MOST_ROWS], 12)
    return {"items": [_shown(row) for row in ranked], "missing": missing}


def _split(listing_id: Any) -> Tuple[str, str]:
    kind, _, key = text(listing_id).partition(":")
    if kind not in KINDS or not key or len(key) > 300 or not re.match(r"^[\w@./-]+$", key) or ".." in key:
        raise MarketError("That isn't a listing in the marketplace.", 400)
    return kind, key


def _detail(kind: str, key: str) -> Dict[str, Any]:
    refusal = _gate(kind)
    if refusal:
        raise MarketError(refusal, 501)
    return {"skill": sources.skill_detail, "mcp": sources.server_detail, "plugin": sources.plugin_detail,
            "canvas": _canvas_detail}[kind](key)


def item(profile: Optional[str], listing_id: Any) -> Dict[str, Any]:
    """One listing's page: its own words, its facts, and what adding it asks for. Blocking."""
    kind, key = _split(listing_id)
    with _scope(profile):
        return _shown(_detail(kind, key), page=True)


# ------------------------------------------------------------------------------------------ pictures

_MAGIC: Tuple[Tuple[bytes, str], ...] = (
    (b"\x89PNG", "image/png"), (b"\xff\xd8\xff", "image/jpeg"), (b"GIF8", "image/gif"),
    (b"\x00\x00\x01\x00", "image/x-icon"),
)


def _picture_type(body: bytes) -> Optional[str]:
    """What a picture is by its own bytes: the type a stranger's server claims is never repeated."""
    for start, kind in _MAGIC:
        if body.startswith(start):
            return kind
    if body[:4] == b"RIFF" and body[8:12] == b"WEBP":
        return "image/webp"
    if body[4:12] in (b"ftypavif", b"ftypavis"):
        return "image/avif"
    head = body[:600].lstrip(b"\xef\xbb\xbf \r\n\t").lower()
    if head.startswith((b"<svg", b"<?xml", b"<!--")) and b"<svg" in body[:4000].lower():
        return "image/svg+xml"
    return None


def _own_picture(profile: Optional[str], name: str) -> Iterator[str]:
    """Where the picture of a server the reader typed may be: its product's logo, or its site's icon."""
    try:
        block = mcp.blocks(profile).get(name)
    except mcp.McpError as error:
        raise MarketError("There is no picture for that.", 404) from error
    url = text(block.get("url")) if isinstance(block, dict) else ""
    site = sources.icons.own_site(f"https://{sources.site(url)}/") if url else ""
    return sources.icons.addresses("", sources.icons.product(name), site, "")


def picture(profile: Optional[str], listing_id: Any, cover: Any = None) -> Tuple[bytes, str]:
    """A listing's picture, fetched by the host so a phone never calls a stranger's server.

    Only a picture a listing names is fetched, never an address the app sends, and only from a public
    one (``shelf.fetch``). The address that answered is remembered, not the picture. Blocking.
    """
    from . import shelf as reader

    if text(listing_id).startswith("own:"):
        found = _own_picture(profile, text(listing_id)[len("own:"):])
    else:
        kind, key = _split(listing_id)
        if kind == "canvas":
            # A canvas wears its own mark, which the app draws; there is nothing to fetch.
            raise MarketError("There is no picture for that.", 404)
        row = (
            sources.server_row(key) if kind == "mcp"
            else sources.plugin_row(key) if kind == "plugin"
            else sources.skill_row(key)
        )
        found = sources.picture_urls(row, bool(cover)) if row else iter(())
    held: List[Tuple[bytes, str]] = []

    def look() -> str:
        for url in found:
            got = _fetched(reader, url)
            if got:
                held.append(got)
                return url
        return ""

    url = sources.remembered(f"picture:{profile}:{listing_id}:{bool(cover)}", look)
    got = held[0] if held else _fetched(reader, url)
    if got is None:
        raise MarketError("There is no picture for that.", 404)
    return got


def _fetched(reader: Any, url: str) -> Optional[Tuple[bytes, str]]:
    """The picture at an address, or None where there is none a phone could draw."""
    if not url.startswith("https://"):
        return None
    try:
        body, _claimed = reader.fetch(url)
    except reader.ShelfError:
        return None
    kind = _picture_type(body)
    return (body, kind) if kind and len(body) <= MAX_PICTURE else None


def screen(_profile: Optional[str], listing_id: Any, number: Any, theme: Any) -> bytes:
    """One of a Gallery canvas's screenshots, fetched by the host at the commit the index pins. Blocking."""
    from . import gallery
    from .canvases import CanvasError

    kind, key = _split(listing_id)
    if kind != "canvas":
        raise MarketError("Only a canvas has screenshots.", 404)
    try:
        return gallery.screen(key, number, text(theme))
    except CanvasError as error:
        raise MarketError(str(error), error.status) from error


# ---------------------------------------------------------------------------------------- what's added


def _record_path() -> Path:
    return store.data_dir(Path(load("hermes_constants", "get_hermes_home")())) / "market.json"


def _record() -> Dict[str, Any]:
    """The listing each server in the config was added from, by the server's name there.

    A config block holds an address and nothing about where it came from, so the listing's name and
    words are kept beside it. Losing the file costs a server its picture and its words, no more.
    """
    try:
        held = json.loads(_record_path().read_text(encoding="utf-8"))
    except (OSError, ValueError, MarketError):
        return {}
    return held if isinstance(held, dict) else {}


_record_lock = threading.Lock()


def _remember(server: str, row: Optional[Dict[str, Any]]) -> None:
    with _record_lock:
        held = _record()
        if row is None:
            held.pop(server, None)
        else:
            held[server] = _shown(row)
        path = _record_path()
        try:
            path.parent.mkdir(parents=True, exist_ok=True)
            temp = path.with_suffix(".tmp")
            temp.write_text(json.dumps(held, indent=2), encoding="utf-8")
            os.replace(temp, path)
        except OSError:
            logger.warning("gots: couldn't keep which listing %s came from", server, exc_info=True)


def _added_skills(profile: Optional[str]) -> List[Dict[str, Any]]:
    """Every skill the profile has, with the controls this host can offer for each one."""
    found = skill_catalog.read(profile)
    if not found:
        return []
    lock = load("tools.skills_hub", "HubLockFile")
    with _scope(profile):
        held = [entry for entry in lock().list_installed() if isinstance(entry, dict)]
    installed = {text(entry.get("name")): entry for entry in held if text(entry.get("name"))}
    writable = skill_catalog.writable() is None
    removable = skill_catalog.removable() is None
    rows = []
    for have in found:
        name = text(have.get("name"))
        if not name:
            continue
        does = sources.one_line(text(have.get("description")))
        switchable = writable and have.get("switchable") is not False
        can_remove = removable and have.get("origin") in skill_catalog.REMOVABLE
        entry = installed.get(name)
        if entry:
            key = sources.skill_key(text(entry.get("identifier")) or name)
            listed = sources.skill_row(key) or sources.listing(
                "skill", key, sources.spoken(name), "", ""
            )
            row = {
                **_shown(listed),
                "does": listed.get("does") or does,
                "local": name,
            }
        else:
            row = {
                "id": f"own:skill/{name}",
                "kind": "skill",
                "name": name,
                "does": does,
                "local": name,
            }
        row.update({
            "on": have.get("enabled") is not False,
            "switchable": switchable,
            "removable": can_remove,
        })
        rows.append(_shown(row))
    return rows


def _kept_address(url: str) -> Optional[str]:
    return next((name for name, row in kept.SERVERS.items() if row.get("url") == url), None)


def _added_servers(profile: Optional[str]) -> List[Dict[str, Any]]:
    """Every MCP server the profile has, including the ones a Hermes plugin provides."""
    states = {text(row.get("name")): row for row in mcp.read(profile) if text(row.get("name"))}
    if not states:
        return []
    blocks = mcp.blocks(profile)
    with _scope(profile):
        record = _record()
    writable = mcp.writable() is None
    removable = mcp.removable() is None
    rows = []
    for name, state in states.items():
        plugin = state.get("source") == "plugin"
        block = blocks.get(name) if isinstance(blocks.get(name), dict) else {}
        url = text(block.get("url")) if not plugin else ""
        if plugin:
            listed = {
                "id": f"own:{name}",
                "kind": "mcp",
                "name": name,
                "does": "From a Hermes plugin",
                "by": "",
            }
        else:
            listed = record.get(name) if isinstance(record.get(name), dict) else None
            known = _kept_address(url) if url else None
            if known:
                listed = _shown(sources.kept_server(known))
            if not listed or not listed.get("id"):
                where = urllib.parse.urlsplit(url).hostname or "" if url else text(block.get("command"))
                logo = bool(sources.icons.product(name))
                listed = {"id": f"own:{name}", "kind": "mcp", "name": name, "does": where, "by": "",
                          **({"picture": True} if url or logo else {}), **({"logo": True} if logo else {})}
        rows.append({
            **listed,
            "local": name,
            "on": state["enabled"],
            "state": state["state"],
            "switchable": writable and not plugin,
            "removable": removable and not plugin,
            **({"reason": state["reason"]} if state.get("reason") else {}),
            "access": state.get("access") is True,
        })
    return rows


def _installed_plugins() -> Dict[str, Tuple[str, bool]]:
    """The catalogue plugins this profile has: catalogue name to its key here and whether it's on."""
    discover, enabled_set = load("hermes_cli.plugins_cmd", "_discover_all_plugins", "_get_enabled_set")
    sidecar = load("hermes_cli.plugins_cmd_catalog", "read_catalog_sidecar")
    enabled = enabled_set() or set()
    found = {}
    for name, _version, _about, origin, where, key in discover():
        if origin not in ("user", "git"):
            continue
        try:
            record = sidecar(where, linked=True)
        except TypeError:
            record = sidecar(where)
        listed = text((record or {}).get("catalog_name"))
        if listed and listed != sources.SELF:
            found[listed] = (key, key in enabled or name in enabled)
    return found


def _added_plugins(profile: Optional[str]) -> List[Dict[str, Any]]:
    with _scope(profile):
        held = _installed_plugins()
        config = load("hermes_cli.config", "load_config")() or {}
    # The ones Hermes puts on every install aren't something anyone added to this bot.
    came_with = config.get("_default_plugins_installed")
    came_with = set(came_with) if isinstance(came_with, list) else set()
    rows = []
    for name, (key, on) in sorted(held.items()):
        if key in came_with:
            continue
        try:
            listed = sources.plugin_row(name)
        except MarketError:
            listed = sources.listing("plugin", name, sources.spoken(name), "", "")
        rows.append({**_shown(listed), "local": key, "on": on})
    return rows


def _added_canvases(profile: Optional[str]) -> List[Dict[str, Any]]:
    """The bot's canvases from this host's Gallery, one row a canvas: two installs of one are two."""
    from . import canvases, gallery

    with _scope(profile):
        held = canvases.gallery_sources(store.current_path())
    if not held:
        return []
    base = gallery.root()
    try:
        listed = {row["id"]: row for row in _canvas_rows()}
    except MarketError:
        listed = {}
    rows = []
    for canvas_id, source in held:
        if source.get("store") != base:
            continue
        key = f"canvas:{source['slug']}"
        row = listed.get(key) or {"id": key, "kind": "canvas", "name": sources.spoken(source["slug"]),
                                  "does": "", "by": GALLERY_BY}
        rows.append({**row, "local": canvas_id, "on": True})
    return rows


def added(profile: Optional[str]) -> Dict[str, Any]:
    """What the bot has that the marketplace could have given it, and how any add stands. Blocking."""
    read = {"skill": _added_skills, "mcp": _added_servers, "plugin": _added_plugins,
            "canvas": _added_canvases}
    items: List[Dict[str, Any]] = []
    missing = []
    for kind in KINDS:
        if _gate(kind):
            continue
        try:
            items += read[kind](profile)
        except (MarketError, mcp.McpError, skill_catalog.SkillError):
            logger.warning("gots: couldn't read the bot's added %s listings", kind, exc_info=True)
            missing.append(kind)
    return {"items": items, "missing": missing, "jobs": jobs(profile)}


def _held(profile: Optional[str], listing_id: Any, local: Any) -> Tuple[str, str]:
    """The kind and the bot's own name for something it has, or a 404."""
    name = text(local)
    wanted = text(listing_id)
    if wanted.startswith("own:skill/"):
        kind = "skill"
    elif wanted.startswith("own:"):
        kind = "mcp"
    else:
        kind = _split(wanted)[0]
    read = {"skill": _added_skills, "mcp": _added_servers, "plugin": _added_plugins,
            "canvas": _added_canvases}[kind]
    if not name or not any(row["local"] == name and row["id"] == listing_id for row in read(profile)):
        raise MarketError("The bot doesn't have that any more.", 404)
    return kind, name


def _said(call: Callable[[], Any]) -> Any:
    try:
        return call()
    except (mcp.McpError, skill_catalog.SkillError) as error:
        raise MarketError(str(error), error.status) from error


def switch(profile: Optional[str], listing_id: Any, local: Any, on: bool) -> Dict[str, Any]:
    """Turn something the bot has on or off, and answer everything it has. Blocking."""
    kind, name = _held(profile, listing_id, local)
    if kind == "canvas":
        raise MarketError("A canvas has no switch. Delete it from Canvas.", 400)
    if kind == "skill":
        _said(lambda: skill_catalog.set_enabled(profile, name, on))
    elif kind == "mcp":
        _said(lambda: mcp.set_enabled(profile, name, on))
    else:
        with _scope(profile):
            done = load("hermes_cli.plugins_cmd", "dashboard_set_agent_plugin_enabled")(name, enabled=on)
        if not done.get("ok"):
            raise MarketError(text(done.get("error")) or "Hermes couldn't switch that plugin.", 409)
    return added(profile)


def remove(profile: Optional[str], listing_id: Any, local: Any) -> Dict[str, Any]:
    """Take something off the bot, and answer everything it has left. Blocking."""
    kind, name = _held(profile, listing_id, local)
    if kind == "canvas":
        # Deleting a canvas ends its chat and Hermes session too, which is Canvas's own Delete.
        raise MarketError("Delete a canvas from Canvas.", 400)
    if kind == "skill":
        _said(lambda: skill_catalog.remove(profile, name))
    elif kind == "mcp":
        _said(lambda: mcp.remove(profile, name))
        with _scope(profile):
            _remember(name, None)
    else:
        with _scope(profile):
            done = load("hermes_cli.plugins_cmd", "dashboard_remove_user_plugin")(name)
        if not done.get("ok"):
            raise MarketError(text(done.get("error")) or "Hermes couldn't remove that plugin.", 409)
    with _jobs_lock:
        _jobs.pop((profile or "", text(listing_id)), None)
    return added(profile)


# --------------------------------------------------------------------------------------------- adding

_jobs: Dict[Tuple[str, str], Dict[str, Any]] = {}
_jobs_lock = threading.Lock()


def jobs(profile: Optional[str]) -> List[Dict[str, Any]]:
    """How each add this bot was asked for stands, newest first."""
    now = time.time()
    with _jobs_lock:
        for key in [k for k, job in _jobs.items() if job["state"] != "adding" and now - job["at"] > JOB_KEPT_S]:
            del _jobs[key]
        held = [dict(job) for (who, _), job in _jobs.items() if who == (profile or "")]
    return sorted(held, key=lambda job: -job["at"])


def _settle(profile: Optional[str], listing_id: str, state: str, **more: Any) -> None:
    with _jobs_lock:
        key = (profile or "", listing_id)
        download = _jobs.get(key, {}).get("download")
        _jobs[key] = {"id": listing_id, "state": state, "at": time.time(), **more}
        if download is not None:
            _jobs[key]["download"] = download


def _download_progress(profile: Optional[str], listing_id: str, phase: str, **facts: Any) -> None:
    with _jobs_lock:
        job = _jobs.get((profile or "", listing_id))
        if job is not None and job["state"] == "adding":
            # Replace rather than mutate the object returned by jobs().
            job["download"] = {**job.get("download", {}), "phase": phase, **facts}


def add(
    profile: Optional[str],
    listing_id: Any,
    values: Dict[str, str],
    anyway: bool = False,
    bot_id: Optional[str] = None,
) -> Dict[str, Any]:
    """Start adding a listing, and answer how it stands. The work goes on without the app.

    ``values`` are what the listing asks for, by name. ``anyway`` passes a scan's warning, and only
    where this bot's last try at this listing was stopped by one, so nothing is waved through unseen.
    ``bot_id`` is the app's name for the bot, which a canvas keeps as its Gallery install does.
    """
    kind, key = _split(listing_id)
    refusal = _gate(kind)
    if refusal:
        raise MarketError(refusal, 501)
    name = f"{kind}:{key}"
    slot = (profile or "", name)
    with _jobs_lock:
        held = _jobs.get(slot)
        if held and held["state"] == "adding":
            return dict(held)
        warned = bool(held and held["state"] == "scan")
        _jobs[slot] = {"id": name, "state": "adding", "at": time.time()}
        if kind == "canvas":
            _jobs[slot]["download"] = {"phase": "checking"}
        job = dict(_jobs[slot])
    work = {"skill": _add_skill, "mcp": _add_server, "plugin": _add_plugin,
            "canvas": lambda *args: _add_canvas(*args, bot_id=bot_id)}[kind]

    def run() -> None:
        try:
            state, more = work(profile, key, values, anyway and warned)
        except (MarketError, mcp.McpError) as error:
            state, more = "failed", {"reason": str(error)}
        except Exception as error:  # noqa: BLE001 - Hermes raises whatever its installer did
            logger.warning("gots: couldn't add %s", name, exc_info=True)
            state, more = "failed", {"reason": f"Hermes couldn't add it: {type(error).__name__}"}
        _settle(profile, name, state, **more)

    threading.Thread(target=thread_scope().run, args=(run,), daemon=True, name=f"market-add-{kind}").start()
    return job


Outcome = Tuple[str, Dict[str, Any]]
_SEVERITY = {"critical": 0, "high": 1, "medium": 2, "low": 3}


def _findings(found: List[Any]) -> List[Dict[str, str]]:
    """What a scan found, worst first, one row for each thing in each file."""
    rows: Dict[Tuple[str, str], Dict[str, str]] = {}
    read = [f if isinstance(f, dict) else vars(f) for f in found]
    for one in sorted(read, key=lambda f: _SEVERITY.get(text(f.get("severity")), 4)):
        what, where = text(one.get("description")), text(one.get("file"))
        rows.setdefault((what, where), {"what": what[:1].upper() + what[1:], "where": where})
    return list(rows.values())[:20]


_SAID = re.compile(r"^\s*(?:Error|Not installed|Blocked):?\s*(.+)$", re.IGNORECASE | re.MULTILINE)


def _add_skill(profile: Optional[str], key: str, _values: Dict[str, str], anyway: bool) -> Outcome:
    install = load("hermes_cli.skills_hub", "do_install")
    from rich.console import Console

    row = sources.skill_row(key)
    if row is None:
        raise MarketError("That skill isn't in the marketplace any more.", 404)
    heard = io.StringIO()
    with _scope(profile):
        done = install(
            row["_identifier"], force=anyway, skip_confirm=True, source_id=sources.adapter_of(key),
            console=Console(file=heard, width=400, color_system=None, force_terminal=False),
        )
        if done is False:
            blocked = _scan_skill(key)
            if blocked:
                return blocked
    skill_catalog._clear_caches()
    if done is False:
        said = _SAID.search(heard.getvalue())
        raise MarketError(said.group(1).strip()[:400] if said else "Hermes couldn't add that skill.", 502)
    # Hermes keeps a skill's name on its off list after a removal, so one added back starts off.
    for held in _added_skills(profile):
        if held["id"] == f"skill:{key}" and not held["on"]:
            _said(lambda: skill_catalog.set_enabled(profile, held["local"], True))
    return "added", {}


def _scan_skill(key: str) -> Optional[Outcome]:
    """Why Hermes's scan stopped a skill, by scanning it the way the install did, or None if it didn't.

    The installer only prints its verdict, so the findings a reader has to weigh are read by running
    its own scan over its own quarantine once more, only after a refusal.
    """
    quarantine, discard = load("tools.skills_hub_install", "quarantine_bundle", "discard_quarantine")
    scan, allow = load("tools.skills_guard", "scan_skill", "should_allow_install")
    try:
        meta, bundle, source, identifier = sources.resolve_skill(key)
    except MarketError:
        return None
    try:
        where, trust = load("hermes_cli.skills_hub", "_scan_source_for_install")(bundle, meta, identifier, source)
        how = {"source": where, "trust_level": trust}
    except MarketError:
        how = {"source": getattr(bundle, "identifier", "") or identifier}  # before scan sources had trust tiers
    held = quarantine(bundle)
    try:
        result = scan(held, **how)
    finally:
        discard(held)
    if allow(result, force=False)[0]:
        return None
    passable = allow(result, force=True)[0] is True
    return ("scan" if passable else "refused"), {"findings": _findings(list(result.findings))}


def _wanted(needs: List[Dict[str, Any]], values: Dict[str, str]) -> Dict[str, str]:
    """The values a listing asked for, and only those; a needed one left out is the refusal."""
    given = {}
    for need in needs:
        value = text(values.get(need["name"])) or text(need.get("default"))
        if value:
            given[need["name"]] = value
        elif not need.get("optional"):
            raise MarketError(f"{need['label']} is needed to add this.", 400)
    return given


def _without(value: Any, missing: set) -> Any:
    """A block with every part that stands on a value nobody gave taken out."""
    names = lambda one: isinstance(one, str) and any("${%s}" % m in one for m in missing)  # noqa: E731
    if isinstance(value, dict):
        kept_parts = {k: _without(v, missing) for k, v in value.items() if not names(v)}
        return {k: v for k, v in kept_parts.items() if v != {}}
    if isinstance(value, list):
        return [v for v in value if not names(v)]
    return value


def _add_server(profile: Optional[str], key: str, values: Dict[str, str], _anyway: bool) -> Outcome:
    row = sources.server_detail(key)
    block, needs = sources.server_block(row, row["_answers"])
    given = _wanted(needs, values)
    block = _without(block, {need["name"] for need in needs} - set(given))
    for name, value in given.items():
        # The block already says Bearer; a key pasted with the word would say it twice.
        if block.get("headers") and f"Bearer ${{{name}}}" in block["headers"].values():
            given[name] = re.sub(r"^bearer\s+", "", value, flags=re.IGNORECASE)
    named = mcp.add_block(profile, sources.slug_for(row), block, given)
    with _scope(profile):
        _remember(named, row)
    if block.get("auth") == "oauth":
        return "signin", {"server": named}
    return "added", {"server": named}


def _add_plugin(profile: Optional[str], key: str, values: Dict[str, str], anyway: bool) -> Outcome:
    install = load("hermes_cli.plugins_cmd", "dashboard_install_plugin")
    save, check = load("hermes_cli.config", "save_env_value", "validate_env_var_name_for_write")
    with _scope(profile):
        given = _wanted(sources.plugin_detail(key).get("needs", []), values)
        for name in given:
            check(name)
        # Before the install, which loads the plugin and reads them; a try a scan stopped then has them.
        for name, value in given.items():
            save(name, value)
        # Pressing Add is the consent Hermes's own Install button gives for a plugin's packages.
        done = install("", force=anyway, enable=True, catalog_name=key, assume_deps_consent=True)
        if not done.get("ok"):
            if done.get("scan_blocked"):
                state = "scan" if done.get("scan_verdict") == "caution" else "refused"
                return state, {"findings": _findings(done.get("scan_findings") or [])}
            raise MarketError(text(done.get("error")) or "Hermes couldn't add that plugin.", 502)
        asks = _asks(text(done.get("plugin_name")) or key)
    more: Dict[str, Any] = {"restart": True} if done.get("restart_required") else {}
    return ("asks", {**more, "asks": asks}) if asks else ("added", more)


def _add_canvas(
    profile: Optional[str], key: str, _values: Dict[str, str], _anyway: bool, *, bot_id: Optional[str]
) -> Outcome:
    """One Gallery canvas installed as a foreign canvas of this bot's, from its pinned bytes."""
    from . import gallery
    from .canvases import CanvasError

    try:
        with _scope(profile):
            made = gallery.install(
                store.current_path(), bot_id=bot_id, slug=key, plugin_version=_plugin_version(),
                progress=lambda phase, **facts: _download_progress(profile, f"canvas:{key}", phase, **facts),
            )
    except CanvasError as error:
        raise MarketError(str(error), error.status) from error
    return "added", {"canvas": text(made.get("id"))}


def _declared(plugin: str) -> Tuple[List[str], List[str]]:
    """What a plugin's manifest asks for beyond a plugin's own, and what of it isn't granted yet."""
    declared = load("hermes_cli.plugins_cmd_capabilities", "_declared_capabilities_for_key")(plugin)
    return declared, load("hermes_cli.plugin_capabilities", "pending_capabilities")(plugin, declared)


def _asks(plugin: str) -> List[str]:
    try:
        registry = load("hermes_cli.plugin_capabilities", "CAPABILITY_REGISTRY")
        return [registry[one].description for one in _declared(plugin)[1] if one in registry]
    except MarketError:
        return []


def allow(profile: Optional[str], listing_id: Any, yes: bool) -> Dict[str, Any]:
    """Answer what a plugin asks for (``asks``), as Hermes's own consent screen records it. Blocking.

    A no is kept too: the plugin stays on without them, and isn't asked about again.
    """
    kind, key = _split(listing_id)
    if kind != "plugin":
        raise MarketError("That listing asks for nothing.", 400)
    with _scope(profile):
        held = _installed_plugins().get(key)
        if held is None:
            raise MarketError("The bot doesn't have that any more.", 404)
        declared, pending = _declared(held[0])
        record = load("hermes_cli.plugin_capabilities", "record_consent")
        record(held[0], pending if yes else [], declared)
    _settle(profile, f"plugin:{key}", "added")
    return added(profile)
