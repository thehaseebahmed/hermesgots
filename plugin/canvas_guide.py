"""A canvas's design guide, as a system-prompt section, and the skills it sends a session to.

``canvas/prompt.txt`` is the guide (ADR 0113), told only to a canvas's session. Hermes freezes a
section at session start, so a canvas keeps the guide it was created with.

The skills under ``skills/`` — the canvas's craft and the three design skills — are registered in the
same ``register`` call, so a canvas's session loads one with ``skill_view`` and the guide that names
them is telling it about skills the host really holds.
"""

from __future__ import annotations

import logging
import re
from pathlib import Path
from typing import Any, Dict, Mapping, Optional

logger = logging.getLogger(__name__)

POSITION = "after_memory"
SECTION = "canvas"
ARTIFACT = Path(__file__).parent / "canvas" / "prompt.txt"
# The skills a canvas's session may load, bundled under `plugin/skills/` and registered with Hermes
# so `skill_view` finds them. `canvas-craft` carries the how of building a page, which the guide
# names and no longer repeats; the other three are the design skills. The guide names these, so the
# names here are the names it names: renaming one is renaming it in both places.
SKILLS = ("canvas-craft", "impeccable", "web-design-guidelines", "transitions-dev")
SKILLS_ROOT = Path(__file__).parent / "skills"
# Hermes's automatic memory/skill review can edit profile skills; the four above are versioned
# plugin content, so an automatic skill review keeps to memory (ADR 0300). The hook takes that
# decision once per automatic review, not per skill.
REVIEW_HOOK = "pre_background_review"
# A skill's own description, as its frontmatter writes it — the line Hermes lists it by.
_DESCRIPTION = re.compile(r"^description:\s*(.+)$", re.M)
# The Hermes release's DEFAULT_SYSTEM_PROMPT_SECTION_MAX_CHARS, and the cap the generator writes
# under. A section past it is dropped whole at render, so registering one would advertise a guide
# the model is never told. The sections also share 8,000 characters. Hermes main has only
# a shared limit, 8,000 or more by default, so the release's cap is the one to keep under.
LIMIT = 4_000


def _read(artifact: Path) -> str:
    """An artifact's words, or "" when it can't be read: a missing file must not break the plugin."""
    try:
        return artifact.read_text(encoding="utf-8")
    except OSError:
        logger.warning("gots: couldn't read the %s artifact", artifact.name, exc_info=True)
        return ""


TEXT = _read(ARTIFACT)

# Why the section isn't registered, or None where it is: `ready` reads it for `info`.
_refusal: Optional[str] = "The canvas section isn't registered."


def _profile(session: Optional[Mapping[str, Any]]) -> Optional[str]:
    """The profile a session runs as, as Hermes hands it to a section: None when it doesn't say."""
    try:
        value = (session or {}).get("profile_name")
    except AttributeError:
        return None
    return value if isinstance(value, str) and value else None


def path_for(profile_name: Optional[str] = None) -> Optional[Path]:
    """The store holding that profile's canvases, or None when the profile's home can't be worked out.

    The section is rendered where a thread may have lost the ambient ``HERMES_HOME``, so the profile
    the session names is the one asked for its home; with no name, this process's own home is right.
    """
    try:
        if profile_name:
            from hermes_cli.profiles import get_profile_dir

            home = Path(get_profile_dir(profile_name))
        else:
            from hermes_constants import get_hermes_home

            home = Path(get_hermes_home())
        # Imported here: `plugin/canvas_guide.py` is also loaded by file path in a test, where the package
        # its relative imports need isn't there, and a missing store must not break the import.
        from .store import db_path
    except Exception:
        logger.debug("gots: couldn't resolve the session's profile", exc_info=True)
        return None
    return db_path(home)


def content(session: Optional[Mapping[str, Any]] = None) -> str:
    """The guide for a canvas's session, and "" for any other, which the host drops silently.

    An empty section is the only way to withhold one.
    """
    if not TEXT:
        return ""
    return TEXT if is_canvas_session(session, path_for(_profile(session))) else ""


def is_canvas_session(session: Optional[Mapping[str, Any]], path: Optional[Path]) -> bool:
    """Whether the session Hermes is rendering for belongs to a canvas (``canvases.py``).

    A session that can't be resolved — no id, no store, a profile home this can't work out — is not
    a canvas: a chat told a canvas's guide is worse than a canvas told none.
    """
    if path is None:
        return False
    try:
        from .canvases import canvas_of_session
        from .store import home_of

        session_id = (session or {}).get("session_id")
        return canvas_of_session(path, home_of(path), session_id) is not None
    except Exception:
        logger.debug("gots: couldn't tell whether a session is a canvas's", exc_info=True)
        return False


def _register(ctx: Any) -> Optional[str]:
    """Registers the section and answers why it couldn't, or None where it took.

    This Hermes may predate `register_system_prompt_section` (the plugin ships ahead of the host it
    runs on), and the call raises for anything it doesn't like, so it is guarded: a raise here
    would take every route of the plugin down with it. An artifact over ``LIMIT`` is not registered
    at all, since the host would drop it whole.
    """
    register_section = getattr(ctx, "register_system_prompt_section", None)
    if not callable(register_section):
        return "This Hermes can't add a system-prompt section."
    if not TEXT:
        return "The canvas prompt artifact didn't load."
    if len(TEXT) > LIMIT:
        return "The canvas prompt artifact is over the host's section limit."
    try:
        register_section(SECTION, content, position=POSITION)
    except Exception:
        logger.warning("gots: couldn't register the canvas section", exc_info=True)
        return "This Hermes refused the canvas section."
    return None


def _skill_description(path: Path) -> str:
    """A bundled skill's own description, read from its frontmatter for the host's listing.

    Hermes lists a registered skill by what it was registered with rather than by what its file
    says, so a name handed over without a description is a row with nothing under it — and this
    guide points a session at these three by name, so that listing is where it first meets them.
    The frontmatter's own line is enough: these are the plugin's files, not a stranger's.
    """
    try:
        text = path.read_text(encoding="utf-8")
    except OSError:
        return ""
    parts = text.split("---", 2)
    if len(parts) < 3:
        return ""
    found = _DESCRIPTION.search(parts[1])
    return found.group(1).strip().strip("\"'") if found else ""


def _register_skills(ctx: Any) -> list:
    """Hands each bundled design skill to this Hermes, and answers the names it took.

    This Hermes may predate `register_skill` (the plugin ships ahead of the host it runs on), and a
    folder may be missing from an install that pruned it, so every call stands on its own: the skill
    that can't be registered is logged, and the others — and every route — carry on. A skill is
    registered by the folder's own name, since that is the name the canvas guide tells a session to
    load.
    """
    register_skill = getattr(ctx, "register_skill", None)
    if not callable(register_skill):
        return []
    took = []
    for name in SKILLS:
        path = SKILLS_ROOT / name / "SKILL.md"
        if not path.is_file():
            logger.warning("gots: the %s skill is missing from %s", name, SKILLS_ROOT)
            continue
        try:
            register_skill(name, str(path), description=_skill_description(path))
        except Exception:
            logger.warning("gots: couldn't register the %s skill", name, exc_info=True)
            continue
        took.append(name)
    return took


def bundled_skills_present() -> bool:
    """Whether any bundled skill is installed beside the plugin — what the review hook protects."""
    try:
        return any((SKILLS_ROOT / name / "SKILL.md").is_file() for name in SKILLS)
    except Exception:
        logger.debug("gots: couldn't look for the bundled skills", exc_info=True)
        return False


def skip_skill_review(**_kwargs: Any) -> Optional[Dict[str, str]]:
    """Hermes's `pre_background_review` hook: keep automatic reviews off the bundled skills.

    Hermes's automatic memory/skill review may edit profile skills, while the four under ``skills/``
    are versioned plugin content refreshed by the plugin. The payload names no skills and says only
    whether memory is in scope, so the answer holds for the whole review: ``skip_skills`` skips a
    skill-only review outright and runs a combined one memory-only; a memory-only review runs as
    before. A profile without a bundled skill is left alone. Never raises: the host fails open, and
    this keeps it quiet.
    """
    return {"action": "skip_skills"} if bundled_skills_present() else None


def host_takes_review_hook() -> bool:
    """Whether this Hermes's own allow-list names the review hook.

    An older host stores an unknown hook name and logs a warning, so the name is only handed over
    where the host knows it — leaving an old host's behaviour and ``errors.log`` unchanged.
    """
    try:
        from hermes_cli.plugins import VALID_HOOKS
    except Exception:
        return False
    try:
        return REVIEW_HOOK in VALID_HOOKS
    except Exception:
        return False


def register_review_hook(register_hook: Any) -> bool:
    """Registers the automatic-review hook where this Hermes knows it; answers whether it took.

    Guarded because registration runs inside the plugin's load: a refusal or a raise must leave
    every route and section of the plugin serving.
    """
    if not callable(register_hook) or not host_takes_review_hook():
        return False
    try:
        register_hook(REVIEW_HOOK, skip_skill_review)
    except Exception:
        logger.debug("gots: this Hermes refused the %s hook", REVIEW_HOOK, exc_info=True)
        return False
    return True


def register(ctx: Any) -> bool:
    """Registers the guide and its skills, or leaves the plugin running without them."""
    global _refusal
    _refusal = _register(ctx)
    if _refusal is None:
        logger.info("gots: telling a canvas the design guide")
    took = _register_skills(ctx)
    if took:
        logger.info("gots: bundled the %s skills", ", ".join(took))
    return _refusal is None


def ready() -> bool:
    """Whether a canvas's session is told its guide, which is what `info` advertises as `canvas`."""
    return _refusal is None
