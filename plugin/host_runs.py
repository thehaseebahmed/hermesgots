"""A run this plugin posts for its own work, rather than for a chat: followed, stopped and tidied away."""

from __future__ import annotations

import logging
from typing import Any, Dict, Optional

from . import outbox

logger = logging.getLogger(__name__)

TERMINAL = ("completed", "failed", "cancelled", "interrupted")


def status(adapter: Any, run_id: str) -> Optional[Dict[str, Any]]:
    statuses = getattr(adapter, "_run_statuses", None)
    if not isinstance(statuses, dict):
        return None
    status = statuses.get(run_id)
    return status if isinstance(status, dict) else None


async def stop(adapter: Any, profile: Optional[str], run_id: str, authorization: Optional[str]) -> None:
    try:
        await outbox.post(adapter, profile, f"/v1/runs/{run_id}/stop", {}, authorization=authorization)
    except Exception:
        logger.debug("gots: couldn't stop run %s", run_id, exc_info=True)


async def forget_session(adapter: Any, profile: Optional[str], session_id: str, authorization: Optional[str]) -> None:
    """Deletes the session through Hermes's own ``DELETE /api/sessions/{id}``, best effort: the
    route scopes the profile, refuses a session mid-turn and drops its routing, so the caller leaves no
    chats behind without this module knowing how Hermes keeps them."""
    import aiohttp

    if not authorization:
        return
    try:
        timeout = aiohttp.ClientTimeout(total=outbox.POST_TIMEOUT_SECONDS)
        async with aiohttp.ClientSession(timeout=timeout) as client:
            url = f"{outbox.loopback(adapter, profile)}/api/sessions/{session_id}"
            async with client.delete(url, headers={"Authorization": authorization}) as resp:
                if resp.status >= 300:
                    logger.debug("gots: Hermes kept session %s (%s)", session_id, resp.status)
    except Exception:
        logger.debug("gots: couldn't delete session %s", session_id, exc_info=True)
