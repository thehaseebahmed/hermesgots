"""Hermes's own modules, read by the names its current release ships and the old ones beside them.

Hermes moves modules between releases: ``tools.transcription_common`` became
``speech.transcription.settings``, and the old names are aliased only where its compat finder is
installed. Naming the current module first keeps Gots working in a fresh process, while the old name
keeps hosts from before the move working.
"""

from __future__ import annotations

import importlib
from typing import Any, Optional


def module(*names: str) -> Optional[Any]:
    """The first of ``names`` this host ships, or ``None`` where it ships none of them."""
    for name in names:
        try:
            return importlib.import_module(name)
        except ImportError:
            continue
    return None


def attr(attr_name: str, *modules: str) -> Any:
    """``attr_name`` from the first module that carries it, or ``None`` where none does."""
    for module_name in modules:
        held = module(module_name)
        if held is None:
            continue
        value = getattr(held, attr_name, None)
        if value is not None:
            return value
    return None
