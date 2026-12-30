"""Gots propagates itself into every profile the host serves.

Hermes discovers and loads plugins per profile: it reads ``<profile_home>/plugins/<name>`` and gates
it on that profile's own ``plugins.enabled``. So a multiplexed host that installs Gots on ``default``
serves its routes for every ``/p/<profile>`` bot while routine delivery, the hooks, the tools and the
prompt sections only run where that profile itself loaded it (ADR 0289).

This module is what closes that gap, from ``default`` outwards: link the profile's plugin directory
to ``default``'s (one version on the host, updated everywhere at once), add the name to its allow-list,
turn its delivery platform on and give it the home channel a bare ``deliver: gots`` resolves to. A host
that refuses symlinks gets an atomic copy instead, re-copied when ``default``'s manifest moves.

Nothing here writes a profile that lists Gots in ``plugins.disabled``: that is an operator's opt-out,
and it outranks every entry point below.
"""

from __future__ import annotations

import logging
import re
import shutil
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional

from . import host_env, platform_gots

logger = logging.getLogger(__name__)

MANIFEST = "plugin.yaml"
# What a copy never carries: bytecode this interpreter made, and the clone's own history.
SKIP = ("__pycache__", ".git")

# What a propagation did to one profile's copy of the plugin.
LINKED = "linked"          # a symlink to `default` was made
COPIED = "copied"          # the OS refused a symlink, so the tree was copied
REPLACED = "replaced"      # an older copy was swapped for a symlink
UNCHANGED = "unchanged"    # already as it should be


def manifest_version(directory: Path) -> Optional[str]:
    """The ``version:`` a plugin directory's manifest carries, or None where it has no manifest.

    Read with the pattern ``plugin._version`` reads this plugin's own manifest with: the file is ours
    and flat, so a YAML parser is not owed for one key.
    """
    try:
        text = (directory / MANIFEST).read_text(encoding="utf-8")
    except OSError:
        return None
    match = re.search(r"^version:\s*[\"']?([^\"'\s]+)", text, re.M)
    return match.group(1) if match else ""


def plugin_dir(home: Path) -> Path:
    """Where a profile's copy of Gots lives — the directory Hermes reads a plugin from."""
    return home / "plugins" / host_env.PLUGIN_NAME


def work_dir(home: Path) -> Path:
    """Where a run builds its stage for this profile: the plugin's own data, never `plugins/`.

    Hermes reads every directory under ``plugins/`` that holds a manifest, so a stage or a replaced
    tree left beside the real one by a run that died is a second Gots on the next boot. The plugin's
    data folder is not scanned for plugins, and a rename into ``plugins/gots`` from here stays on the
    same filesystem.
    """
    return home / "plugin-data" / host_env.PLUGIN_NAME


def _same(left: Path, right: Path) -> bool:
    try:
        return left.resolve() == right.resolve()
    except OSError:
        return False


def _remove(path: Path) -> None:
    """Takes away a directory, a symlink or a file, whichever stands there."""
    if path.is_symlink() or path.is_file():
        path.unlink()
    elif path.is_dir():
        shutil.rmtree(path)


def _clean(path: Path) -> None:
    """Takes away a half-made stage a run that died left beside the profile."""
    if path.is_symlink() or path.exists():
        _remove(path)


def _swap(staged: Path, target: Path) -> None:
    """Puts ``staged`` where ``target`` stands, and never deletes the old tree before that lands.

    Deleting a copy takes everything in it, and one file an operator made read-only is enough for the
    delete to stop halfway — which leaves the profile with no plugin at all. So the old tree is moved
    aside first (a rename, which needs only the parent directory writable), the stage takes its place,
    and only then is the leftover swept: a tree that still refuses to go is parked in the plugin's own
    data folder, where nothing reads it, rather than beside the real plugin.
    """
    if not (target.exists() or target.is_symlink()):
        staged.rename(target)
        return
    aside = staged.parent / "old"
    _clean(aside)
    target.rename(aside)
    try:
        staged.rename(target)
    except OSError:
        aside.rename(target)
        raise
    try:
        _clean(aside)
    except OSError:
        logger.debug("gots: couldn't sweep the copy moved aside from %s", target, exc_info=True)


def point_at(source_dir: Path, target_dir: Path) -> str:
    """Makes ``target_dir`` this profile's copy of Gots, from ``source_dir``; answers what it did.

    A symlink is the shape that keeps one source of truth: an update on ``default`` reaches every
    profile at once. A host that refuses to make one (a filesystem without symlinks, a permission)
    gets a copy instead, staged beside the profile's directory and renamed into place so an
    interrupted copy is no copy at all. That copy is re-made only when ``default``'s manifest has
    moved on, since an equal copy there is already the version the host runs.
    """
    if _same(target_dir, source_dir):
        # A symlink this module made, or a bind mount of the same tree: either way it is already
        # `default`'s plugin, and removing it would take `default`'s copy away with it.
        return UNCHANGED
    existing_copy = target_dir.is_dir() and not target_dir.is_symlink()
    same_version = existing_copy and manifest_version(target_dir) == manifest_version(source_dir)
    target_dir.parent.mkdir(parents=True, exist_ok=True)
    staged = work_dir(target_dir.parent.parent) / "stage"
    staged.parent.mkdir(parents=True, exist_ok=True)
    _clean(staged)
    try:
        staged.symlink_to(source_dir, target_is_directory=True)
    except OSError:
        logger.info(
            "gots: this host refuses a symlink at %s, so the plugin is copied there instead",
            target_dir,
        )
        if same_version:
            return UNCHANGED
        _clean(staged)
        shutil.copytree(source_dir, staged, ignore=shutil.ignore_patterns(*SKIP), symlinks=True)
        _swap(staged, target_dir)
        return COPIED
    _swap(staged, target_dir)
    return REPLACED if existing_copy else LINKED


def converge(target: Path, source: Path) -> Dict[str, Any]:
    """Arms one profile with Gots from the ``default`` home ``source``; answers what it took.

    Every check that can stop the work runs before the first write: a source with no manifest, the
    same directory twice, and a profile that lists Gots in ``plugins.disabled``. What remains is the
    link, the allow-list, the delivery platform and the home channel — each reported in ``took``, so a
    caller can tell a profile it armed from one that was already armed.
    """
    name = host_env.profile_name(target)
    source_dir = plugin_dir(source)
    target_dir = plugin_dir(target)
    if manifest_version(source_dir) is None:
        return {"name": name, "outcome": "refused", "reason": f"{source_dir} holds no {MANIFEST}"}
    if target.resolve() == source.resolve():
        return {"name": name, "outcome": "skipped", "reason": "same directory"}
    if host_env.plugin_disabled(target):
        return {"name": name, "outcome": "skipped", "reason": "disabled"}
    took: List[str] = []
    shape = point_at(source_dir, target_dir)
    if shape != UNCHANGED:
        took.append(shape)
    if host_env.enable_plugin(target):
        took.append(host_env.PLUGIN_ENABLED_KEY)
    if host_env.enable_platform(target):
        took.append(host_env.PLATFORM_KEY)
    if host_env.read_env(target).get(platform_gots.HOME_ENV_VAR) != platform_gots.HOME_CHANNEL:
        if target in platform_gots.name_channel([target]):
            # Hermes refuses a bare `deliver: gots` without this line, so the profile is not armed:
            # reporting it unchanged would have every boot call an unwritable .env already armed.
            return {
                "name": name,
                "outcome": "failed",
                "reason": f"couldn't write {platform_gots.HOME_ENV_VAR}",
                "took": took,
                "plugin": shape,
            }
        took.append(platform_gots.HOME_ENV_VAR)
    return {"name": name, "outcome": "changed" if took else UNCHANGED, "took": took, "plugin": shape}


def propagate(homes: Iterable[Path], source: Optional[Path] = None) -> Dict[str, Any]:
    """Arms every profile the host serves but ``default`` with Gots, and summarises the work.

    ``source`` is the ``default`` home to propagate from, and defaults to the profile this process
    runs as. Only ``default`` propagates: a named profile must never arm its neighbours or overwrite
    the host's own copy, so a source that is not ``default`` is refused whole rather than partly.

    One profile's trouble is that profile's: an unreadable or unwritable home is reported under
    ``failed`` and the rest are still taken, since a host that arms eight of nine profiles is worth
    more than one that gives up on the first.
    """
    if source is None:
        from hermes_constants import get_hermes_home

        source = Path(get_hermes_home())
    summary: Dict[str, Any] = {
        "object": "gots.propagation",
        "source": str(source),
        "changed": [],
        "unchanged": [],
        "skipped": {},
        "failed": {},
    }
    if host_env.profile_name(source) != "default":
        summary["refused"] = "only the default profile propagates Gots"
        return summary
    for home in homes:
        home = Path(home)
        if host_env.profile_name(home) == "default":
            continue
        try:
            result = converge(home, source)
        except Exception as error:
            logger.warning("gots: couldn't arm %s with Gots", home, exc_info=True)
            summary["failed"][host_env.profile_name(home)] = str(error) or error.__class__.__name__
            continue
        name = result["name"]
        if result["outcome"] == "changed":
            summary["changed"].append(name)
        elif result["outcome"] == UNCHANGED:
            summary["unchanged"].append(name)
        elif result["outcome"] == "failed":
            logger.warning("gots: %s is not armed: %s", name, result.get("reason", ""))
            summary["failed"][name] = result.get("reason", result["outcome"])
        else:
            summary["skipped"][name] = result.get("reason", result["outcome"])
    return summary


def describe(summary: Dict[str, Any]) -> str:
    """What a propagation left alone or already done, for a line that has named what it armed."""
    if summary.get("refused"):
        return summary["refused"]
    parts: List[str] = []
    if summary["unchanged"]:
        parts.append(f"{len(summary['unchanged'])} already armed")
    if summary["skipped"]:
        parts.append(f"skipped {', '.join(sorted(summary['skipped']))}")
    if summary["failed"]:
        parts.append(f"failed {', '.join(sorted(summary['failed']))}")
    return ", ".join(parts)
