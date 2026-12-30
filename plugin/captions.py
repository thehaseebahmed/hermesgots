"""A media page's captions, read by running yt-dlp as a bounded command of its own.

The shelf hands a link here when the host may be able to hear it. The runner refuses a host that
is not public, finds the yt-dlp this host already has — or installs Hermes's isolated copy on the
first save that needs one — probes the page's caption tracks as JSON, downloads the track it
picked, and gives back its words with the video's title. Every way it can fail is the shelf's own
error saying why not, so the reading worker falls back to the page.

Nothing here is imported from yt-dlp: the tool runs as two subprocesses with no shell, a wall
clock each and a temporary folder that goes away with them. That is what keeps a plugin update
from asking an operator to consent to a Python dependency, and a hung extractor off the shelf's
reading thread.

Every shelf name it needs is imported inside the call that uses it, because the shelf imports this
module at module scope.
"""

from __future__ import annotations

import html
import importlib.util
import json
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import urllib.parse
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

TOOL = "yt-dlp"
# The first save on a host without one installs Hermes's isolated copy of it, into the environment
# under $HERMES_HOME/environments that this module names. The range is the plugin's compatibility
# envelope: a lazy install lands in the versions a declared dependency would have pinned.
TOOL_ENV = "gots-yt-dlp"
TOOL_REQUIREMENT = "yt-dlp>=2026.12.12,<2027"
TRANSCRIPT_FORMATS = "json3/vtt/srt"
CAPTION_FORMATS = ("json3", "vtt", "srt")
# Wall clocks, not the socket timeout: the probe lists a page's tracks, the download writes one
# file of a few kilobytes. Neither may hold the reading thread for longer.
PROBE_TIMEOUT_S = 90
DOWNLOAD_TIMEOUT_S = 180
ERROR_LINE = 200


def _js_runtimes() -> Dict[str, Dict[str, Any]]:
    """The JS runtimes on PATH that yt-dlp may drive, deno first as yt-dlp prefers it."""
    return {name: {} for name in ("deno", "node") if shutil.which(name)}


def _runtime_args() -> List[str]:
    """yt-dlp's runtime flags: the ones this host has, and none it doesn't."""
    args = ["--no-js-runtimes"]
    for name in _js_runtimes():
        args += ["--js-runtimes", name]
    return args


def _managed_tool() -> Optional[str]:
    """The yt-dlp Hermes installed into its isolated environment, if it has one. Never installs."""
    try:
        import pm

        lookup = getattr(pm, "python_tool", None)
        found = lookup(TOOL_ENV, TOOL) if callable(lookup) else None
    except Exception:
        return None
    return str(found) if found else None


def _importable() -> bool:
    try:
        return importlib.util.find_spec("yt_dlp") is not None
    except Exception:
        return False


def _installer() -> Any:
    """Hermes's isolated tool installer, where this build has one."""
    try:
        import pm

        install = getattr(pm, "ensure_python_tool", None)
    except Exception:
        return None
    return install if callable(install) else None


def _lazy_allowed() -> bool:
    """Whether Hermes's policy lets a dependency be installed on demand here. A build with no such
    policy predates the switch, so its own installer is taken at its word."""
    try:
        import pm

        allowed = getattr(pm, "lazy_installs_allowed", None)
    except Exception:
        return False
    if not callable(allowed):
        return _installer() is not None
    try:
        return bool(allowed())
    except Exception:
        return False


def _uvx() -> Optional[str]:
    """The `uvx` launcher, which runs yt-dlp from its own cached environment on older Hermes."""
    return shutil.which("uvx")


def acquirable() -> bool:
    """Whether this host could have yt-dlp at a first save. Installs nothing."""
    if _installer() is not None:
        return _lazy_allowed()
    return _uvx() is not None


def _installed() -> Optional[List[str]]:
    """The command that runs yt-dlp here: the host's own, then Hermes's isolated tool, then this
    interpreter's module. Read-only, so a host info call can ask it on every request."""
    found = shutil.which(TOOL)
    if found:
        return [found]
    managed = _managed_tool()
    if managed:
        return [managed]
    if _importable():
        return [sys.executable, "-m", "yt_dlp"]
    return None


def reads_transcript() -> bool:
    """Whether this host can read a media page's captions, now or at a first save: a JS runtime
    yt-dlp drives, and a yt-dlp it has or can acquire. This is what `info` asks on every request,
    so it spawns nothing and installs nothing."""
    if not _js_runtimes():
        return False
    return _installed() is not None or acquirable()


_install_lock = threading.Lock()


def _acquire() -> Optional[List[str]]:
    """The command for a yt-dlp this call may install, or None when this host has no way to get one.

    One install however many saves arrive at once: the lock is taken before the second look, so a
    save that waited finds the tool the first one installed. A host whose operator switched lazy
    installs off is never routed around through `uvx` — its items read their page instead.
    """
    from . import shelf

    with _install_lock:
        found = _installed()
        if found:
            return found
        install = _installer()
        if install is not None:
            if not _lazy_allowed():
                return None
            try:
                tool = install(TOOL_ENV, [TOOL_REQUIREMENT], TOOL)
            except Exception as error:
                raise shelf.ShelfError(f"This host couldn't install yt-dlp: {error}", 502) from None
            return [str(tool)]
        uvx = _uvx()
        if uvx:
            return [uvx, "--from", TOOL_REQUIREMENT, TOOL]
    return None


def _run(argv: List[str], timeout: int, cwd: Optional[Path] = None) -> subprocess.CompletedProcess:
    """One yt-dlp step, bounded: an argument list and never a shell, its output captured."""
    return subprocess.run(
        argv,
        cwd=None if cwd is None else str(cwd),
        stdin=subprocess.DEVNULL,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        timeout=timeout,
        check=False,
        shell=False,
        text=True,
        encoding="utf-8",
        errors="replace",
    )


def _reason(completed: subprocess.CompletedProcess) -> str:
    """What yt-dlp said last, in one line: the shelf's log records it, and the item keeps the
    page-only note, so this text never reaches the app."""
    lines = [line.strip() for line in (completed.stderr or "").splitlines() if line.strip()]
    said = lines[-1] if lines else f"yt-dlp exited {completed.returncode}."
    return " ".join(said.split())[:ERROR_LINE]


def _shared_args(url: str) -> List[str]:
    return [
        # The host's own yt-dlp config is not this plugin's to apply: `--exec` would run a command
        # on every save and `--proxy` would move the fetch off the address the shelf just checked.
        "--ignore-config",
        "--skip-download",
        "--no-playlist",
        "--no-warnings",
        "--no-progress",
        "--socket-timeout",
        str(_socket_timeout()),
        "--retries",
        "0",
        *_runtime_args(),
        "--",
        url,
    ]


def _socket_timeout() -> int:
    """The bound every read from a link shares, taken from the shelf rather than copied here: a
    page fetch and a caption probe wait on the same site for the same length of time."""
    from . import shelf

    return shelf.FETCH_TIMEOUT_S


def _probe_argv(tool: List[str], url: str) -> List[str]:
    return [*tool, "--dump-single-json", *_shared_args(url)]


def _download_argv(tool: List[str], url: str, lang: str, automatic: bool, template: Path) -> List[str]:
    return [
        *tool,
        "--write-auto-subs" if automatic else "--write-subs",
        "--sub-langs",
        lang,
        "--sub-format",
        TRANSCRIPT_FORMATS,
        "--output",
        str(template),
        *_shared_args(url),
    ]


def _probe(tool: List[str], url: str) -> Any:
    """The page's metadata, its caption tracks included, or ShelfError saying why not."""
    from . import shelf

    try:
        completed = _run(_probe_argv(tool, url), PROBE_TIMEOUT_S)
    except subprocess.TimeoutExpired:
        raise shelf.ShelfError("The video's captions took too long to read.", 504) from None
    except OSError as error:
        raise shelf.ShelfError(f"The video's captions couldn't be read: {error}", 502) from None
    if completed.returncode != 0:
        raise shelf.ShelfError(f"The video's captions couldn't be read: {_reason(completed)}", 502)
    try:
        return json.loads(completed.stdout or "")
    except ValueError:
        raise shelf.ShelfError("The video's captions couldn't be read: yt-dlp said nothing.", 502) from None


def _caption_tracks(info: Any, key: str) -> List[str]:
    tracks = info.get(key) if isinstance(info, dict) else None
    if not isinstance(tracks, dict):
        return []
    return [
        str(lang)
        for lang, formats in tracks.items()
        if isinstance(formats, list)
        and any(isinstance(fmt, dict) and fmt.get("ext") in CAPTION_FORMATS for fmt in formats)
    ]


def caption_language(info: Any) -> Optional[Tuple[str, bool]]:
    """The caption track to read: (language, automatic). English and manual tracks come first."""
    candidates = [(lang, False) for lang in _caption_tracks(info, "subtitles")]
    candidates += [(lang, True) for lang in _caption_tracks(info, "automatic_captions")]
    if not candidates:
        return None

    def order(item: Tuple[str, bool]) -> Tuple[int, bool, str]:
        lang, automatic = item
        rank = 0 if lang == "en" else 1 if lang.startswith("en-") else 2
        return rank, automatic, lang

    return sorted(candidates, key=order)[0]


def caption_text(raw: str, ext: str = "json3") -> str:
    """A caption track's words: YouTube's json3 events or WebVTT/SubRip cues, timestamps dropped."""
    if ext == "json3":
        try:
            payload = json.loads(raw)
        except ValueError:
            return ""
        events = payload.get("events") if isinstance(payload, dict) else None
        lines = []
        for event in events or []:
            if not isinstance(event, dict) or not event.get("segs"):
                continue
            line = "".join(
                str(segment.get("utf8") or "") for segment in event["segs"] if isinstance(segment, dict)
            )
            if line.strip():
                lines.append(line.strip())
        return " ".join(" ".join(lines).split())
    if ext in ("vtt", "srt"):
        lines = []
        for raw_line in raw.splitlines():
            line = raw_line.strip()
            if not line or line.startswith(("WEBVTT", "NOTE", "Kind:", "Language:")):
                continue
            if "-->" in line or line.isdigit():
                continue
            line = html.unescape(re.sub(r"<[^>]+>", "", line)).strip()
            if line and (not lines or lines[-1] != line):
                lines.append(line)
        return " ".join(" ".join(lines).split())
    return ""


def transcript(url: str) -> Tuple[str, str]:
    """A media link's caption text and title from the yt-dlp CLI, or ShelfError saying why not."""
    from . import shelf

    shelf._public(urllib.parse.urlsplit(url).hostname or "")
    tool = _installed() or _acquire()
    if tool is None:
        raise shelf.ShelfError("This host can't read video transcripts: it has no yt-dlp, and can't install one.", 501)
    info = _probe(tool, url)
    choice = caption_language(info)
    if choice is None:
        raise shelf.ShelfError("This video has no captions to read.", 415)
    lang, automatic = choice
    with tempfile.TemporaryDirectory(prefix="gots-shelf-") as folder:
        place = Path(folder)
        argv = _download_argv(tool, url, lang, automatic, place / "%(id)s.%(ext)s")
        try:
            completed = _run(argv, DOWNLOAD_TIMEOUT_S, place)
        except subprocess.TimeoutExpired:
            raise shelf.ShelfError("The video's captions took too long to download.", 504) from None
        except OSError as error:
            raise shelf.ShelfError(f"The video's subtitles couldn't be downloaded: {error}", 502) from None
        if completed.returncode != 0:
            raise shelf.ShelfError(f"The video's subtitles couldn't be downloaded: {_reason(completed)}", 502)
        files = [file for ext in CAPTION_FORMATS for file in sorted(place.glob(f"*.{ext}"))]
        for file in files:
            text = caption_text(file.read_text(encoding="utf-8", errors="replace"), file.suffix.lstrip("."))
            if len(text.split()) >= 5:
                title = info.get("title") if isinstance(info, dict) else ""
                return text, shelf._line(title, shelf.MAX_TITLE)
    raise shelf.ShelfError("This video has no captions to read.", 415)
