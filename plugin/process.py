"""One copy of Gots per process, whichever profiles the process serves (ADR 0341).

Hermes loads a plugin per profile, and a host that serves several profiles imports a copy of Gots
for each one — the first as ``hermes_plugins.gots``, the rest as ``hermes_plugins.gots__home_<digest>``
— each with module state of its own. Only the launch profile's copy wires the API server, so its
routes and background workers run there, while every other profile's hooks and tools ran in that
profile's copy. Anything a hook told a worker or a route through memory — a queued turn's watch, a
run's end, a build still being checked, the adapter an approval is announced on — was told to a copy
nobody read.

So the first copy that registers claims the process, and every later copy of the same version hands
its ``register(ctx)`` to that one: each profile's manager still holds its own registrations, and a
hook still runs in its own profile's scope, but the code and the memory behind it are the one copy's.
Copies are shared by version: one of another version (a profile with a stale non-symlinked install)
runs on its own, as every copy did before, and says so, without keeping the others from sharing.

The claim lives in ``sys.modules`` under a name Hermes never evicts, so it outlives a reload; a claim
whose copy has since been evicted is taken by the next copy that registers.
"""

from __future__ import annotations

import logging
import sys
import threading
import types
from typing import Any

logger = logging.getLogger(__name__)

SLOT = "_gots_process"


def _slot() -> types.ModuleType:
    slot = sys.modules.get(SLOT)
    if slot is None:
        # setdefault is atomic, so two copies loading at once still share one slot.
        slot = sys.modules.setdefault(SLOT, types.ModuleType(SLOT))
    if not hasattr(slot, "lock"):
        slot.__dict__.setdefault("lock", threading.Lock())
    return slot


def _loaded(module: Any) -> bool:
    return sys.modules.get(getattr(module, "__name__", "")) is module


def shared(name: str, factory: Any) -> Any:
    """One value per ``name`` for every copy of Gots in this process, built by ``factory`` once."""
    slot = _slot()
    with slot.lock:
        values = slot.__dict__.setdefault("shared", {})
        if name not in values:
            values[name] = factory()
        return values[name]


def primary(module: types.ModuleType, version: str) -> types.ModuleType:
    """The copy of Gots this process runs for ``version``: ``module``, or the one that claimed it first."""
    slot = _slot()
    with slot.lock:
        claims = slot.__dict__.setdefault("claims", {})
        held = claims.get(version)
        if held is not None and held is not module and _loaded(held):
            return held
        others = sorted(v for v, one in claims.items() if v != version and _loaded(one))
        if others:
            logger.warning(
                "gots: %s is version %s but this process also runs %s; they don't share memory",
                module.__name__,
                version,
                ", ".join(others),
            )
        claims[version] = module
        return module


class Kept:
    """A plugin context one module keeps for every profile: the first profile's.

    Every profile registers through the one copy, so a module that keeps ``ctx`` for later calls is
    handed one per profile. ``ctx.llm`` answers in whichever scope calls it, so the first serves all
    of them; ``ctx.media`` belongs to its own profile, which is why the first is kept rather than the
    last (ADR 0332). The same profile registering again — Hermes reloading it — replaces its own.
    """

    def __init__(self) -> None:
        self.ctx: Any = None
        self.home: Any = None

    def offer(self, ctx: Any) -> bool:
        """Keeps ``ctx`` where nothing is kept yet or it is the kept profile's own; answers whether."""
        from .profile_scope import same_home

        here = _home()
        if self.ctx is not None and self.home is not None and here is not None:
            if not same_home(here, self.home):
                return False
        self.ctx, self.home = ctx, here
        return True


def _home() -> Any:
    try:
        from hermes_constants import get_hermes_home

        return get_hermes_home()
    except Exception:
        return None
