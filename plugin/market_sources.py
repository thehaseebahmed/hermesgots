"""Where the marketplace's listings come from, each read by the host and answered in one shape.

- **Skills.** Hermes's own skills index (its optional skills and the repositories it trusts), read
  through Hermes, which keeps the copy; and skills.sh, read here. Hermes retired skills.sh as a source
  it installs from (``_UNSEARCHED_REGISTRIES`` in its ``tools/skills_hub_search.py``), so this takes
  only names, repositories and install counts from it. The skill itself always comes from its GitHub
  repository through Hermes's ``github`` source, with Hermes's scan.
- **MCP servers.** The official MCP Registry (``/v0.1/servers``), which is in preview, takes no key,
  and proves who owns a server's name and nothing about the server.
- **Plugins.** Hermes's plugin catalogue, live, through Hermes.

A listing is a plain dict: ``id``, ``kind``, ``name``, ``does`` (one line), ``by`` and, where the
source has them, ``vouched``, ``installs``, ``mark``, ``tags``, ``picture`` and ``cover`` (whether the
host can fetch one; ``market.picture`` does) and ``logo`` (the picture is a product's it works with,
``market_icons.py``). Every word in one was written by a stranger: it is shown
and never followed. A detail adds what a listing's page draws.
"""

from __future__ import annotations

import importlib
import html
import json
import logging
import re
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from typing import Any, Callable, Dict, Iterator, List, Optional, Tuple

from . import market_icons as icons
from . import market_kept as kept

logger = logging.getLogger(__name__)

REGISTRY = "https://registry.modelcontextprotocol.io/v0.1/servers"
SKILLS_SH = "https://skills.sh"
TIMEOUT_S = 15
MAX_BYTES = 6 * 1024 * 1024
# How long an answer from a source stands before it is asked again.
KEPT_S = 30 * 60
MAX_KEPT = 200
MAX_TEXT = 120_000


class MarketError(Exception):
    """A refusal the route answers with ``status``, in words the app can show."""

    def __init__(self, message: str, status: int = 400):
        super().__init__(message)
        self.status = status


def load(module: str, *names: str) -> Any:
    """Hermes's own built-in, or a ``MarketError`` 501 on a host that doesn't have it."""
    try:
        found = importlib.import_module(module)
        return getattr(found, names[0]) if len(names) == 1 else [getattr(found, n) for n in names]
    except (ImportError, AttributeError) as error:
        raise MarketError("This Hermes version can't add from the marketplace.", 501) from error


# ------------------------------------------------------------------------------------------ requests

_answers: Dict[str, Tuple[float, Any]] = {}
_answers_lock = threading.Lock()


def remembered(key: str, read: Callable[[], Any], ttl: float = KEPT_S) -> Any:
    """A source's answer, kept for ``ttl``; when a later read fails, the last good answer stands."""
    with _answers_lock:
        held = _answers.get(key)
    if held and time.monotonic() - held[0] < ttl:
        return held[1]
    try:
        value = read()
    except MarketError:
        if held:
            return held[1]
        raise
    with _answers_lock:
        _answers.pop(key, None)
        _answers[key] = (time.monotonic(), value)
        while len(_answers) > MAX_KEPT:
            _answers.pop(next(iter(_answers)))
    return value


def forget() -> None:
    with _answers_lock:
        _answers.clear()


def get(url: str, source: str) -> bytes:
    """One answer from a source's own fixed address, or a MarketError naming the source."""
    request = urllib.request.Request(url, headers={"User-Agent": "Gots marketplace"})
    try:
        with urllib.request.urlopen(request, timeout=TIMEOUT_S) as response:
            body = response.read(MAX_BYTES + 1)
    except urllib.error.HTTPError as error:
        status = 404 if error.code == 404 else 502
        raise MarketError(f"{source} answered {error.code}.", status) from None
    except (urllib.error.URLError, OSError, ValueError):
        raise MarketError(f"{source} couldn't be reached.", 502) from None
    if len(body) > MAX_BYTES:
        raise MarketError(f"{source} sent more than Gots reads.", 502)
    return body


def get_json(url: str, source: str) -> Any:
    try:
        return json.loads(get(url, source))
    except ValueError:
        raise MarketError(f"{source} sent something Gots can't read.", 502) from None


# --------------------------------------------------------------------------------------------- words


def text(value: Any) -> str:
    return value.strip() if isinstance(value, str) else ""


def one_line(value: Any, most: int = 160) -> str:
    """The first sentence of a description, with no full stop, for a row's second line."""
    words = " ".join(text(value).split())
    first = re.split(r"(?<=[a-z0-9)\]])\.(?:\s|$)", words, maxsplit=1)[0].rstrip(".")
    return first if len(first) <= most else first[: most - 1].rstrip() + "…"


_SMALL = {"ai": "AI", "api": "API", "mcp": "MCP", "pdf": "PDF", "ui": "UI", "ux": "UX", "css": "CSS",
          "seo": "SEO", "sql": "SQL", "github": "GitHub", "llm": "LLM", "rss": "RSS", "aws": "AWS"}


def spoken(slug: str) -> str:
    """A slug as a name: ``find-skills`` is Find skills, ``pdf`` is PDF."""
    words = [w for w in re.split(r"[-_\s]+", slug) if w]
    said = [_SMALL.get(w.lower(), w) for w in words]
    return " ".join([said[0][:1].upper() + said[0][1:], *said[1:]]) if said else slug


def page_text(source: str) -> str:
    """A SKILL.md or README as a page draws it: no front matter, first heading, pictures or HTML.

    The page has the name above it already, and a picture in it would have the reader's phone call a
    stranger's server.
    """
    words = source.lstrip("\ufeff").replace("\r\n", "\n")
    front = re.match(r"\A---\n.*?\n---\s*(?:\n|\Z)", words, re.DOTALL)
    if front:
        words = words[front.end():]
    parts = re.split(r"(^```.*?^```[^\n]*$)", words, flags=re.DOTALL | re.MULTILINE)
    for at in range(0, len(parts), 2):
        part = re.sub(r"<!--.*?-->", "", parts[at], flags=re.DOTALL)
        part = re.sub(r"\[?!\[[^\]]*\]\([^)]*\)(?:\]\([^)]*\))?", "", part)
        part = re.sub(r"</?(?:p|div|img|a|br|h[1-6]|picture|source|table|tbody|thead|tr|td|th|center|"
                      r"details|summary|sub|sup|kbd|b|i|em|strong|video|span)\b[^>]*>", "", part)
        parts[at] = part
    words = "".join(parts).lstrip()
    words = re.sub(r"\A#\s+[^\n]*\n+", "", words)
    return re.sub(r"\n{3,}", "\n\n", words).strip()[:MAX_TEXT]


def listing(kind: str, key: str, name: str, does: str, by: str, **more: Any) -> Dict[str, Any]:
    """One listing, under Gots's own words for it where it keeps some."""
    row = {"id": f"{kind}:{key}", "kind": kind, "name": name, "does": does, "by": by}
    row.update({k: v for k, v in more.items() if v})
    own = kept.KEPT.get(row["id"])
    if own:
        row.update({k: own[k] for k in ("name", "does", "mark") if own.get(k)})
    # The logo of what it works with, where it has no mark and no icon of its own.
    if not row.get("mark") and (own or not row.get("icon")) and icons.product(row["name"]):
        row.update(logo=True, picture=True)
    row.pop("icon", None)
    return row


def _holds(row: Dict[str, Any], words: List[str]) -> bool:
    hay = " ".join([row["name"], row["does"], row["by"], row["id"], *row.get("tags", [])]).lower()
    return all(word in hay for word in words)


def rank(rows: List[Dict[str, Any]], query: str) -> List[Dict[str, Any]]:
    """Found listings, the likeliest first: an exact name, a vouched or kept one, then the rest.

    A registry's search answers every server with the word anywhere in its name, lookalikes included,
    so what Gots or Hermes vouches for goes above what merely shares the name.
    """
    q = " ".join(query.lower().split())

    def key(row: Dict[str, Any]) -> Tuple[int, int, int, int]:
        name = row["name"].lower()
        known = row["id"] in kept.KEPT or bool(row.get("vouched"))
        return (
            0 if known and name.startswith(q) else 1,
            0 if name == q else 1 if name.startswith(q) else 2 if q in name else 3,
            0 if known else 1,
            -int(row.get("installs") or 0),
        )

    return sorted(rows, key=key)


# -------------------------------------------------------------------------------------------- skills

_SLUG = re.compile(r"^[A-Za-z0-9][\w.-]*$")
VOUCHED = {"builtin": "Official", "trusted": "Trusted"}


def skill_key(identifier: str) -> str:
    """One name for a skill whichever source lists it: ``owner/repo/skill``, or Hermes's own id.

    The index names a skill by its path in the repository (``anthropics/skills/skills/pdf``) and
    skills.sh by its last segment (``anthropics/skills/pdf``); they are the same skill, and a bot that
    added one has the other.
    """
    parts = [p for p in identifier.strip("/").split("/") if p]
    if parts and parts[0] in ("skills-sh", "skills.sh", "github"):
        parts = parts[1:]
    if not parts or parts[0] == "official" or len(parts) <= 3:
        return "/".join(parts)
    return "/".join([parts[0], parts[1], parts[-1]])


def _index() -> Dict[str, Dict[str, Any]]:
    """Every skill Hermes lists itself, by ``skill_key``; its own optional ones even with no index."""
    rows: Dict[str, Dict[str, Any]] = {}

    def take(meta: Any) -> None:
        value = meta.get if isinstance(meta, dict) else lambda k, d=None: getattr(meta, k, d)
        source, identifier = text(value("source")), text(value("identifier"))
        if source not in ("official", "github") or not identifier:
            return
        key = skill_key(identifier)
        if key.count("/") < 1:
            return
        official = key.startswith("official/")
        slug = key.rsplit("/", 1)[-1]
        tags = [t for t in (value("tags") or []) if isinstance(t, str)][:6]
        rows.setdefault(key, {
            **listing(
                "skill", key, spoken(text(value("name")) or slug), one_line(value("description")),
                "Hermes" if official else key.split("/")[0],
                vouched=VOUCHED.get(text(value("trust_level"))), tags=tags,
                picture=not official,
            ),
            "about": text(value("description")),
            "_identifier": identifier,
            "_shelf": key.split("/")[1] if official and key.count("/") > 1 else "",
        })

    source = load("tools.skills_hub_official", "OptionalSkillSource")
    for meta in source().list_local():
        take(meta)
    try:
        index = load("tools.skills_hub_search", "_load_hermes_index")()
    except MarketError:
        index = None
    except Exception:  # noqa: BLE001 - the host's own skills still stand without the index
        logger.debug("gots: couldn't read Hermes's skills index", exc_info=True)
        index = None
    for meta in (index or {}).get("skills") or []:
        if isinstance(meta, dict):
            take(meta)
    return rows


def skills_index() -> Dict[str, Dict[str, Any]]:
    return remembered("skills", _index)


def _from_skills_sh(item: Any) -> Optional[Dict[str, Any]]:
    """A listing from one of skills.sh's rows, or None for one that names no GitHub skill."""
    if not isinstance(item, dict):
        return None
    repo, slug = text(item.get("source")), text(item.get("skillId"))
    key = skill_key(text(item.get("id")) or f"{repo}/{slug}")
    parts = key.split("/")
    if len(parts) != 3 or not all(_SLUG.match(p) for p in parts):
        return None
    installs = item.get("installs")
    known = skills_index().get(key)
    row = dict(known) if known else {
        **listing("skill", key, spoken(text(item.get("name")) or parts[-1]), "", parts[0], picture=True),
        "about": "", "_identifier": key, "_shelf": "",
    }
    if isinstance(installs, int) and not isinstance(installs, bool) and installs > 0:
        row["installs"] = installs
    return row


def _skills_sh_search(query: str) -> List[Dict[str, Any]]:
    where = f"{SKILLS_SH}/api/search?" + urllib.parse.urlencode({"q": query, "limit": 40})
    answer = remembered(f"sh:{query}", lambda: get_json(where, "skills.sh"))
    found = answer.get("skills") if isinstance(answer, dict) else None
    return [row for row in map(_from_skills_sh, found if isinstance(found, list) else []) if row]


_LEADER = re.compile(
    r'\{\\?"source\\?":\\?"(?P<source>[^"\\]+)\\?",\\?"skillId\\?":\\?"(?P<skillId>[^"\\]+)\\?",'
    r'\\?"name\\?":\\?"(?P<name>[^"\\]+)\\?",\\?"installs\\?":(?P<installs>\d+)'
)
_LINK = re.compile(r'href="/(?P<id>(?!agents/|_next/|api/)[\w.-]+/[\w.-]+/[\w.-]+)"')


def _popular() -> List[Dict[str, Any]]:
    """skills.sh's front page, most installed first: the rows it draws from, else its links."""
    page = get(f"{SKILLS_SH}/", "skills.sh").decode("utf-8", "replace")
    found = [{**m.groupdict(), "installs": int(m["installs"])} for m in _LEADER.finditer(page)]
    if not found:
        found = [{"id": m["id"]} for m in _LINK.finditer(page)]
    rows: Dict[str, Dict[str, Any]] = {}
    for item in found:
        row = _from_skills_sh(item)
        if row:
            rows.setdefault(row["id"], row)
        if len(rows) >= 60:
            break
    return described_all(list(rows.values()), 12)


def popular() -> List[Dict[str, Any]]:
    """The most installed skills, or the ones Gots keeps when skills.sh doesn't answer."""
    try:
        rows = remembered("popular", _popular, 6 * 3600)
    except MarketError:
        rows = []
    return rows or [r for r in (skill_row(k) for k in kept.SKILLS if not k.startswith("official/")) if r]


_HEAD_LINE = re.compile(r'<meta name="description" content="([^"]*)"')
_FOLDERS = ("skills/{0}", "{0}", ".agents/skills/{0}", ".claude/skills/{0}")


def raw_skill(key: str) -> Optional[str]:
    """A GitHub skill's own file from GitHub's raw host, or None where it isn't in a usual folder."""
    owner, repo, slug = key.split("/")
    for folder in _FOLDERS:
        where = f"https://raw.githubusercontent.com/{owner}/{repo}/HEAD/{folder.format(slug)}/SKILL.md"
        try:
            return get(where, "GitHub").decode("utf-8", "replace")
        except MarketError as error:
            if error.status != 404:
                return None
    return None


def described(row: Dict[str, Any]) -> Dict[str, Any]:
    """A skills.sh row with the line it lacks, from the skill's own file; the row as it is if not.

    skills.sh's lists give no description. The file is read from GitHub's raw host, which costs none of the
    sixty API calls an hour a host with no token has.
    """
    if row["does"]:
        return row
    key = row["id"].partition(":")[2]

    def read() -> str:
        body = raw_skill(key)
        if body is not None:
            return front_matter(body).get("description", "")
        # A repository can keep its skills in folders of its own; skills.sh's page heads with the line.
        try:
            page = get(f"{SKILLS_SH}/{key}", "skills.sh").decode("utf-8", "replace")
        except MarketError:
            return ""
        said = _HEAD_LINE.search(page)
        return html.unescape(said.group(1)) if said else ""

    about = remembered(f"about:{row['id']}", read, 24 * 3600)
    return {**row, "does": one_line(about), "about": about} if about else row


def described_all(rows: List[Dict[str, Any]], most: int) -> List[Dict[str, Any]]:
    """The first ``most`` rows with the line skills.sh leaves out, read side by side, then the rest."""
    first = rows[:most]
    if not any(row["kind"] == "skill" and not row["does"] for row in first):
        return rows
    with ThreadPoolExecutor(max_workers=8) as pool:
        return [*pool.map(lambda r: described(r) if r["kind"] == "skill" else r, first), *rows[most:]]


def front_matter(source: str) -> Dict[str, str]:
    """The plain ``key: value`` lines of a SKILL.md's front matter, block values joined."""
    found = re.match(r"\A\ufeff?---\r?\n(.*?)\r?\n---", source, re.DOTALL)
    values: Dict[str, str] = {}
    key = ""
    for line in found.group(1).splitlines() if found else []:
        top = re.match(r"^([A-Za-z_-]+):\s*(.*)$", line)
        if top:
            key, value = top.group(1), top.group(2).strip()
            values[key] = "" if re.fullmatch(r"[>|][+-]?", value) else value
        elif key and line.startswith((" ", "\t")):
            values[key] = f"{values[key]} {line.strip()}".strip()
    return {k: v[1:-1] if len(v) > 1 and v[0] == v[-1] and v[0] in "\"'" else v for k, v in values.items()}


def skill_row(key: str) -> Optional[Dict[str, Any]]:
    """One skill by its key: Hermes's own row, or a bare one for a GitHub skill Hermes doesn't list."""
    known = skills_index().get(key)
    if known:
        return known
    parts = key.split("/")
    if parts[0] == "official" or len(parts) != 3 or not all(_SLUG.match(p) for p in parts):
        return None
    return {**listing("skill", key, spoken(parts[-1]), "", parts[0], picture=True),
            "about": "", "_identifier": key, "_shelf": ""}


def search_skills(query: str) -> List[Dict[str, Any]]:
    words = query.lower().split()
    rows = {row["id"]: row for row in skills_index().values() if _holds(row, words)}
    try:
        for row in _skills_sh_search(query):
            rows[row["id"]] = row
    except MarketError:
        if not rows:
            raise
    return list(rows.values())


# An auditor's word is before the next auditor's link, so one is never read as another's or skipped.
_AUDIT = re.compile(
    r"/security/(?P<who>agent-trust-hub|socket|snyk)\b(?P<rest>(?:(?!/security/).){0,1200})", re.DOTALL
)
_AUDITORS = {"agent-trust-hub": "Gen Agent Trust Hub", "socket": "Socket", "snyk": "Snyk"}


def audits(key: str) -> List[Dict[str, str]]:
    """What skills.sh's own page says its auditors found, or nothing where it says nothing."""
    if key.startswith("official/"):
        return []
    try:
        page = remembered(
            f"audits:{key}",
            lambda: get(f"{SKILLS_SH}/{urllib.parse.quote(key)}", "skills.sh").decode("utf-8", "replace"),
        )
    except MarketError:
        return []
    said: Dict[str, str] = {}
    for match in _AUDIT.finditer(page):
        word = re.search(r">\s*(Pass|Warn|Fail)\s*<", match["rest"])
        if word:
            said.setdefault(match["who"], word.group(1).lower())
    return [{"provider": name, "status": said[who]} for who, name in _AUDITORS.items() if who in said]


def adapter_of(key: str) -> str:
    """The one Hermes adapter a skill may come from.

    Hermes tries its own optional skills first and matches them by a name's last word, so with no
    adapter named, ``mattpocock/skills/grill-me`` is answered with Hermes's own ``grill-me``.
    """
    return "official" if key.startswith("official/") else "github"


def resolve_skill(key: str) -> Tuple[Any, Any, Any, str]:
    """``(meta, bundle, source, identifier)`` for a skill, through Hermes's own resolver.

    Call it inside the profile's scope: the sources read that profile's GitHub access. A skill Hermes
    revoked is refused here, before anything of it is shown or written.
    """
    row = skill_row(key)
    if row is None:
        raise MarketError("That skill isn't in the marketplace any more.", 404)
    identifier = row["_identifier"]
    create = load("tools.skills_hub_search", "create_source_router")
    resolve = load("hermes_cli.skills_hub", "_resolve_source_meta_and_bundle")
    refuse: Optional[Callable[..., None]]
    try:
        refuse = load("tools.skill_revocation", "refuse_resolved")
    except MarketError:
        refuse = None  # a Hermes from before revocations
    try:
        if refuse:
            refuse(identifier)
        mine = [adapter for adapter in create() if adapter.source_id() == adapter_of(key)]
        meta, bundle, source = resolve(identifier, mine)
        if refuse:
            refuse(identifier, meta, bundle)
    except Exception as error:  # noqa: BLE001 - a revoked skill, or whatever a source raised
        raise MarketError(str(error) or "That skill couldn't be read.", 409) from error
    if bundle is None:
        raise MarketError("That skill couldn't be read from its repository. Try again in a while.", 502)
    return meta, bundle, source, identifier


def skill_detail(key: str) -> Dict[str, Any]:
    row = skill_row(key)
    if row is None:
        raise MarketError("That skill isn't in the marketplace any more.", 404)

    def read() -> Dict[str, Any]:
        try:
            files = dict(resolve_skill(key)[1].files or {})
        except MarketError as error:
            # A host out of GitHub calls for the hour can still show the file; adding it waits.
            raw = raw_skill(key) if error.status == 502 and adapter_of(key) == "github" else None
            if raw is None:
                raise
            return {"about": front_matter(raw).get("description", ""), "text": page_text(raw)}
        body = files.get("SKILL.md") or ""
        words = body.decode("utf-8", "replace") if isinstance(body, bytes) else body
        return {"about": front_matter(words).get("description", ""), "text": page_text(words),
                "files": sorted(files, key=lambda f: (f != "SKILL.md", f))[:200]}

    try:
        more = remembered(f"skill:{key}", read)
    except MarketError as error:
        if error.status != 502:
            raise
        row, more = described(row), {}  # what it is can still be said without its file
    found = {**row, **{k: v for k, v in more.items() if v}}
    if not found["does"]:
        found["does"] = one_line(found.get("about"))
    seen = audits(key)
    if "installs" not in found and not key.startswith("official/"):
        try:
            same = [r for r in _skills_sh_search(key.rsplit("/", 1)[-1]) if r["id"] == row["id"]]
            found.update({"installs": same[0]["installs"]} if same and same[0].get("installs") else {})
        except MarketError:
            pass
    return {**found, **({"audits": seen} if seen else {})}


# ------------------------------------------------------------------------------------------- servers

_PLAIN = {"mcp", "server", "mcp-server", "mcp_server"}


def publisher(name: str) -> str:
    """Who the registry proved owns a server's name: a GitHub account, or a domain read forwards."""
    space = name.split("/", 1)[0]
    if space.startswith("io.github."):
        return space[len("io.github."):]
    return ".".join(reversed(space.split(".")))


def _server_name(server: Dict[str, Any]) -> str:
    title = text(server.get("title"))
    if title:
        return title
    name = text(server.get("name"))
    last = name.split("/")[-1]
    if last.lower() in _PLAIN:
        space = name.split("/", 1)[0].split(".")
        words = [w for w in space if w not in ("io", "github", "com", "mcp", "ai", "app", "net", "dev", "co")]
        return spoken(words[-1] if words else last)
    return spoken(re.sub(r"(?:^mcp[-_](?:server[-_])?|[-_]mcp(?:[-_]server)?$)", "", last) or last)


def _icon(server: Dict[str, Any]) -> str:
    """The picture a server gives itself, a PNG before an SVG."""
    icons = [i for i in server.get("icons") or [] if isinstance(i, dict) and text(i.get("src")).startswith("https://")]
    icons.sort(key=lambda i: "svg" in text(i.get("mimeType")) or text(i["src"]).endswith(".svg"))
    return icons[0]["src"] if icons else ""


def _owner(server: Dict[str, Any]) -> str:
    repo = server.get("repository") if isinstance(server.get("repository"), dict) else {}
    found = re.match(r"https://github\.com/([A-Za-z0-9-]+)/", text(repo.get("url")) + "/")
    return found.group(1) if found else ""


def _server_row(server: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    name = text(server.get("name"))
    if name.count("/") != 1:
        return None
    return {
        **listing("mcp", name, _server_name(server), one_line(server.get("description")), publisher(name),
                  icon=_icon(server), picture=True),
        "about": text(server.get("description")),
        "_server": server,
    }


def _live(entry: Any) -> Optional[Dict[str, Any]]:
    """The server in one registry entry, or None for one its publisher or the registry took down."""
    if not isinstance(entry, dict) or not isinstance(entry.get("server"), dict):
        return None
    meta = (entry.get("_meta") or {}).get("io.modelcontextprotocol.registry/official") or {}
    return entry["server"] if meta.get("status", "active") == "active" else None


def server_row(name: str) -> Dict[str, Any]:
    """One server as the registry has it now."""
    where = f"{REGISTRY}/{urllib.parse.quote(name, safe='')}/versions/latest"
    try:
        server = _live(remembered(f"mcp:{name}", lambda: get_json(where, "The MCP Registry")))
    except MarketError as error:
        if error.status == 404:
            raise MarketError("That server isn't in the marketplace any more.", 404) from None
        raise
    row = _server_row(server) if server else None
    if row is None:
        raise MarketError("That server isn't in the marketplace any more.", 404)
    return row


def kept_server(name: str) -> Dict[str, Any]:
    """A kept server's row, with no request: its words are Gots's own."""
    return listing("mcp", name, "", "", publisher(name), picture=True)


def search_servers(query: str) -> List[Dict[str, Any]]:
    where = f"{REGISTRY}?" + urllib.parse.urlencode(
        {"search": "-".join(query.lower().split()), "version": "latest", "limit": 60}
    )
    words = query.lower().split()
    rows = {}
    for name in kept.SERVERS:
        row = kept_server(name)
        if _holds(row, words):
            rows[row["id"]] = row
    try:
        answer = remembered(f"mcp?{where}", lambda: get_json(where, "The MCP Registry"))
        for server in map(_live, answer.get("servers") or [] if isinstance(answer, dict) else []):
            row = _server_row(server) if server else None
            if row and (_connection(row["_server"]) is not None):
                rows.setdefault(row["id"], row)
    except MarketError:
        if not rows:
            raise
    return list(rows.values())


def _inputs(rows: Any) -> List[Dict[str, Any]]:
    return [r for r in rows if isinstance(r, dict)] if isinstance(rows, list) else []


def _connection(server: Dict[str, Any]) -> Optional[Tuple[str, Dict[str, Any]]]:
    """How a server is reached: its address, else a package the host can run, else nothing.

    A package from npm or PyPI runs through ``npx`` or ``uvx``. A container image or a bundle needs
    more of the host than this can promise, so a server with only those is not listed.
    """
    remotes = [r for r in _inputs(server.get("remotes")) if text(r.get("url")).startswith("https://")]
    for wanted in ("streamable-http", "sse"):
        for remote in remotes:
            if remote.get("type") == wanted:
                return "remote", remote
        if wanted == "streamable-http":
            for package in _inputs(server.get("packages")):
                transport = package.get("transport") if isinstance(package.get("transport"), dict) else {}
                if package.get("registryType") in ("npm", "pypi") and transport.get("type", "stdio") == "stdio":
                    if re.match(r"^[@A-Za-z0-9][\w@./-]*$", text(package.get("identifier"))):
                        return "package", package
    return None


_VARIABLE = re.compile(r"\{([A-Za-z_][\w-]*)\}")


class Draft:
    """A server's config block while it is built, and the values the reader has to give for it."""

    def __init__(self, slug: str):
        self.prefix = re.sub(r"[^A-Z0-9]+", "_", slug.upper()).strip("_") or "SERVER"
        self.needs: List[Dict[str, Any]] = []

    def ask(self, name: str, spec: Dict[str, Any], env: str, label: str = "") -> str:
        """Asks for one value and answers the ``${NAME}`` the block holds in its place."""
        if not any(need["name"] == env for need in self.needs):
            choices = [c for c in spec.get("choices") or [] if isinstance(c, str)][:20]
            self.needs.append({
                "name": env,
                "label": label or spoken(name),
                "about": one_line(spec.get("description"), 200),
                "secret": spec.get("isSecret") is True,
                "optional": spec.get("isRequired") is not True,
                **({"placeholder": text(spec.get("placeholder"))} if text(spec.get("placeholder")) else {}),
                **({"default": text(spec.get("default"))} if text(spec.get("default")) and not spec.get("isSecret") else {}),
                **({"choices": choices} if choices else {}),
            })
        return "${%s}" % env

    def env(self, name: str) -> str:
        return f"{self.prefix}_{re.sub(r'[^A-Z0-9]+', '_', name.upper()).strip('_')}"

    def fill(self, template: str, spec: Dict[str, Any]) -> str:
        """A template with each ``{variable}`` asked for, or left as its fixed value."""
        variables = spec.get("variables") if isinstance(spec.get("variables"), dict) else {}

        def one(match: "re.Match[str]") -> str:
            about = variables.get(match.group(1))
            about = about if isinstance(about, dict) else {"isRequired": True}
            if text(about.get("value")):
                return text(about["value"])
            # A template can't stand with a hole in it, so what it names is needed.
            return self.ask(match.group(1), {**about, "isRequired": True}, self.env(match.group(1)))

        return _VARIABLE.sub(one, template)


def server_block(row: Dict[str, Any], answers: Optional[str] = None) -> Tuple[Dict[str, Any], List[Dict[str, Any]]]:
    """The Hermes config a server is added as, and the values it asks for first.

    ``answers`` is how its address answered with nobody signed in (``sign_in``): ``oauth``, ``key`` or
    None. A server that wants a key gets one asked for even when its listing calls it optional.
    """
    name = row["id"].partition(":")[2]
    found = _connection(row["_server"])
    if found is None:
        raise MarketError("This server can only run in ways this host can't.", 409)
    how, spec = found
    draft = Draft(slug_for(row))
    if how == "package":
        return _package_block(draft, spec), draft.needs
    block: Dict[str, Any] = {"url": draft.fill(text(spec["url"]), spec)}
    if spec.get("type") == "sse":
        block["transport"] = "sse"
    if answers == "oauth":
        block["auth"] = "oauth"
        return block, draft.needs
    own = kept.SERVERS.get(name, {})
    headers = {}
    for header in _inputs(spec.get("headers")):
        said = text(header.get("name"))
        if not re.match(r"^[A-Za-z0-9-]+$", said):
            continue
        lead = said.lower() in ("authorization", "authentication")
        value = text(header.get("value"))
        if value:
            headers[said] = draft.fill(value, header)
        elif header.get("isRequired") is True or lead:
            asked = {**header, "isRequired": header.get("isRequired") is True or (lead and answers == "key"),
                     "isSecret": True if lead else header.get("isSecret")}
            ref = draft.ask(said, asked, draft.env(said if not lead else "token"),
                            own.get("key") or ("Key" if lead else ""))
            headers[said] = f"Bearer {ref}" if lead else ref
    if answers == "key" and not headers:
        ref = draft.ask("Authorization", {"isRequired": True, "isSecret": True}, draft.env("token"), own.get("key") or "Key")
        headers["Authorization"] = f"Bearer {ref}"
    if headers:
        block["headers"] = headers
    return block, draft.needs


def _package_block(draft: Draft, spec: Dict[str, Any]) -> Dict[str, Any]:
    identifier, version = text(spec["identifier"]), text(spec.get("version"))
    pinned = version if re.match(r"^\d[\w.+-]*$", version) else ""
    if spec["registryType"] == "npm":
        block: Dict[str, Any] = {"command": "npx", "args": ["-y", f"{identifier}@{pinned}" if pinned else identifier]}
    else:
        block = {"command": "uvx", "args": [f"{identifier}=={pinned}" if pinned else identifier]}
    for argument in _inputs(spec.get("packageArguments")):
        flag, value = text(argument.get("name")), text(argument.get("value"))
        if value:
            value = draft.fill(value, argument)
        elif argument.get("isRequired") is True:
            said = flag.lstrip("-") or text(argument.get("valueHint")) or "value"
            value = draft.ask(said, argument, draft.env(said))
        elif not (flag and argument.get("format") == "boolean" and text(argument.get("default")) == "true"):
            continue
        block["args"] += [part for part in (flag if argument.get("type") == "named" else "", value) if part]
    env = {}
    for variable in _inputs(spec.get("environmentVariables")):
        said, value = text(variable.get("name")), text(variable.get("value"))
        if not re.match(r"^[A-Z_][A-Z0-9_]*$", said):
            continue
        if value:
            env[said] = draft.fill(value, variable)
        elif variable.get("isRequired") is True or variable.get("isSecret") is True:
            env[said] = draft.ask(said, variable, said)
    if env:
        block["env"] = env
    return block


def slug_for(row: Dict[str, Any]) -> str:
    """The name a server goes by in the bot's config: plain, short and from its listing's name."""
    slug = re.sub(r"[^a-z0-9]+", "-", row["name"].lower()).strip("-")[:40].strip("-")
    return slug or "server"


def sign_in(url: str) -> Optional[str]:
    """How an address answers with nobody signed in: ``oauth``, ``key``, or None when it just works.

    The registry says nothing about a server's own sign-in, so the address is asked the first thing
    any client asks. A 401 that names where to sign in (RFC 9728) is OAuth; one that doesn't wants a
    key. An address that can't be asked is a MarketError, so the miss is never remembered as an answer.
    """
    from . import shelf

    if "${" in url or "{" in url:
        return None
    body = json.dumps({
        "jsonrpc": "2.0", "id": 1, "method": "initialize",
        "params": {"protocolVersion": "2025-06-18", "capabilities": {},
                   "clientInfo": {"name": "gots", "version": "1"}},
    }).encode()
    request = urllib.request.Request(url, data=body, method="POST", headers={
        "User-Agent": "Gots marketplace", "Content-Type": "application/json",
        "Accept": "application/json, text/event-stream"})
    try:
        with shelf.public_opener(url).open(request, timeout=TIMEOUT_S):
            return None
    except urllib.error.HTTPError as error:
        if error.code not in (401, 403):
            return None
        said = error.headers.get("WWW-Authenticate") or ""
        return "oauth" if "resource_metadata" in said or _signs_in(url) else "key"
    except (shelf.ShelfError, urllib.error.URLError, OSError, ValueError):
        raise MarketError("That server couldn't be reached.", 502) from None


def _signs_in(url: str) -> bool:
    """Whether an address's site publishes where to sign in, for a server whose 401 doesn't say."""
    from . import shelf

    parts = urllib.parse.urlsplit(url)
    for path in ("/.well-known/oauth-protected-resource", "/.well-known/oauth-authorization-server"):
        try:
            body, _kind = shelf.fetch(f"{parts.scheme}://{parts.netloc}{path}")
            if isinstance(json.loads(body), dict):
                return True
        except (shelf.ShelfError, ValueError):
            continue
    return False


def site(url: str) -> str:
    """An address's own site, for "Sign in to": ``mcp.linear.app`` is linear.app."""
    host = urllib.parse.urlsplit(url).hostname or ""
    parts = host.split(".")
    while len(parts) > 2 and parts[0] in ("mcp", "api", "ai", "www", "docs"):
        parts = parts[1:]
    return ".".join(parts)


def server_detail(name: str) -> Dict[str, Any]:
    row = server_row(name)
    found = _connection(row["_server"])
    if found is None:
        raise MarketError("This server can only run in ways this host can't.", 409)
    how, spec = found
    more: Dict[str, Any] = {"version": text(row["_server"].get("version"))}
    answers = None
    if how == "remote":
        url = text(spec["url"])
        more["address"] = urllib.parse.urlsplit(url).hostname or url
        if kept.SERVERS.get(name, {}).get("key"):
            answers = "key"
        else:
            try:
                answers = remembered(f"signin:{url}", lambda: sign_in(url))
            except MarketError:
                answers = None  # its page still reads; adding asks again
        if answers == "oauth":
            more["signIn"] = site(url)
    else:
        more["runs"] = f"{'npx' if spec['registryType'] == 'npm' else 'uvx'} {text(spec['identifier'])}"
    _block, needs = server_block(row, answers)
    return {**row, **{k: v for k, v in more.items() if v}, **({"needs": needs} if needs else {}), "_answers": answers}


# ------------------------------------------------------------------------------------------- plugins

# The marketplace never lists the plugin it is part of.
SELF = "gots"
CATEGORIES: List[Tuple[str, str]] = [
    ("tools", "Tools"),
    ("platform", "Messaging"),
    ("voice", "Voice and calls"),
    ("automation", "Automation"),
    ("web", "Web"),
    ("memory", "Memory"),
    ("models", "Models"),
    ("desktop", "Desktop"),
    ("general", "Everything else"),
]


def _plugin_row(entry: Any) -> Dict[str, Any]:
    about = text(entry.description)
    owner = re.match(r"https://github\.com/([A-Za-z0-9-]+)/", text(entry.repo) + "/")
    official = entry.tier == "official"
    return {
        **listing(
            "plugin", entry.name, text(getattr(entry, "title", "")) or spoken(entry.name),
            one_line(about), text(entry.maintainer) or (owner.group(1) if owner else ""),
            vouched={"official": "Official", "verified": "Verified"}.get(entry.tier),
            tags=[entry.category], cover=bool(text(getattr(entry, "image", ""))),
            picture=bool(owner) and not official,
        ),
        "about": about,
        "_entry": entry,
        "_owner": owner.group(1) if owner else "",
    }


def _plugins() -> Dict[str, Dict[str, Any]]:
    try:
        entries = load("hermes_cli.plugin_catalog", "load_catalog_live")()
    except MarketError:
        raise
    except Exception as error:  # noqa: BLE001 - whatever Hermes's own reader raised
        raise MarketError("Hermes's plugin catalogue couldn't be read.", 502) from error
    rank_of = {"official": 0, "verified": 1}
    rows = {e.name: _plugin_row(e) for e in sorted(entries, key=lambda e: (rank_of.get(e.tier, 2), e.name))
            if e.name != SELF and _runs_here(e)}
    return rows


def _runs_here(entry: Any) -> bool:
    """Whether a plugin says it runs on this host's system; one that says nothing runs anywhere."""
    import sys

    here = {"darwin": "macos", "win32": "windows"}.get(sys.platform, "linux")
    named = [text(p).lower() for p in getattr(entry, "platforms", None) or []]
    return not named or here in named or (here == "macos" and "darwin" in named)


def plugins() -> Dict[str, Dict[str, Any]]:
    return remembered("plugins", _plugins)


def plugin_row(name: str) -> Dict[str, Any]:
    row = plugins().get(name)
    if row is None:
        raise MarketError("That plugin isn't in the marketplace any more.", 404)
    return row


def search_plugins(query: str) -> List[Dict[str, Any]]:
    words = query.lower().split()
    return [row for row in plugins().values() if _holds({**row, "does": row["about"]}, words)]


def _env_needs(names: List[Any]) -> List[Dict[str, Any]]:
    """The values a plugin declares, each asked for only where the profile has none."""
    held = load("hermes_cli.config", "get_env_value")
    needs = []
    for one in names:
        name = text(one)
        if not re.match(r"^[A-Z_][A-Z0-9_]*$", name) or held(name):
            continue
        secret = not re.search(r"(URL|HOST|PORT|REGION|MODEL|USER|USERNAME|EMAIL|PATH|DIR)$", name)
        needs.append({"name": name, "label": spoken(name.lower()), "secret": secret, "optional": False})
    return needs


def plugin_detail(name: str) -> Dict[str, Any]:
    """A plugin's page. Call it inside the profile's scope: it asks only for what the bot lacks."""
    row = plugin_row(name)
    entry = row["_entry"]
    caps = entry.capabilities
    more: Dict[str, Any] = {
        "version": text(getattr(entry, "version", "")),
        "requires": text(getattr(entry, "requires_hermes", "")).lstrip(">= "),
        "tools": list(caps.provides_tools)[:100],
        "issues": [text(i) for i in getattr(entry, "known_issues", None) or [] if text(i)][:5],
        "needs": _env_needs(list(caps.requires_env)),
        "text": _readme(entry),
    }
    return {**row, **{k: v for k, v in more.items() if v}}


def _readme(entry: Any) -> str:
    """The README at the commit the catalogue pinned, or nothing when there isn't one."""
    found = re.match(r"https://github\.com/([\w.-]+)/([\w.-]+?)(?:\.git)?/?$", text(entry.repo))
    if not found:
        return ""
    folder = f"{entry.subdir.strip('/')}/" if text(getattr(entry, "subdir", "")) else ""
    where = f"https://raw.githubusercontent.com/{found[1]}/{found[2]}/{entry.sha}/{urllib.parse.quote(folder)}README.md"

    def read() -> str:
        try:
            return page_text(get(where, "GitHub").decode("utf-8", "replace"))
        except MarketError as error:
            if error.status == 404:
                return ""
            raise

    try:
        return remembered(f"readme:{where}", read)
    except MarketError:
        return ""


# ------------------------------------------------------------------------------------------ pictures


def picture_urls(row: Dict[str, Any], cover: bool) -> Iterator[str]:
    """Where a listing's own picture may be, which only the host ever asks for, the best first."""
    if cover:
        yield text(getattr(row.get("_entry"), "image", ""))
        return
    server = row.get("_server") or {}
    logo = icons.product(row["name"]) if row.get("logo") else ""
    site = ""
    if server:
        owner = _owner(server)
        by = publisher(text(server.get("name")))
        site = icons.own_site(text(server.get("websiteUrl")), f"https://{by}/" if "." in by else "")
    elif row["kind"] == "skill":
        key = row["id"].partition(":")[2]
        owner = "" if key.startswith("official/") else key.split("/")[0]
    else:
        owner = row.get("_owner", "")
    yield from icons.addresses(_icon(server), logo, site, owner)
