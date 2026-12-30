"""One system-prompt section registered on a host that may not take it: the one rule every section shares.

This Hermes may predate ``register_system_prompt_section`` (the plugin ships ahead of the host it
runs on) or refuse a section, and neither may take a route down with it: a host without it answers
False and runs as it did.
"""

from __future__ import annotations

import logging
from typing import Any, Callable

logger = logging.getLogger(__name__)


def register(ctx: Any, section: str, content: Callable[..., str], what: str) -> bool:
    """Registers ``section`` after memory, or answers False. ``what`` ends the warning's sentence."""
    add = getattr(ctx, "register_system_prompt_section", None)
    if not callable(add):
        return False
    try:
        add(section, content, position="after_memory")
    except Exception:
        logger.warning(f"gots: couldn't tell the model {what}", exc_info=True)
        return False
    return True
