"""The Browser screen's routes: what the bot's browser is on, its newest frame, an input, a holder.

The frame is the only one of the four that carries no API key, because a frame is drawn by an
``<img>`` and an element carries no header: the session's own token, minted when the browser starts,
is what admits it. Everything else takes the profile's key like every other route here.
"""

from __future__ import annotations

import asyncio
import hmac
import logging
from pathlib import Path
from typing import Any, Callable, Dict, Optional
from urllib.parse import quote

from . import browser as browsers
from . import browser_gots
from . import browser_sessions

logger = logging.getLogger(__name__)


def frame_url(request: Any, mount: str, token: str) -> str:
    """The signed address of a screen's next frame, beside the route that answered ``request``:
    ``<prefix>/<mount>/frame?token=``, for the built-in screen (``browser``) and the user's Chrome
    (``webbridge``) alike."""
    base = str(request.url.with_path(request.path).with_query(None))
    return f"{base.rsplit('/' + mount, 1)[0]}/{mount}/frame?token={quote(token)}"


def register(
    app: Any,
    *,
    prefix: str,
    web: Any,
    unauthorized: Callable[[Any], Any],
    home: Callable[[], Path],
    profile: Callable[[], Optional[str]],
    refuse: Callable[[str, int], Any],
) -> None:
    """Add the screen's five calls under ``prefix``."""

    def view(request: Any, session: Any) -> Dict[str, Any]:
        """The screen's answer: the page's state with the signed address of its next frame."""
        state = session.state()
        token = state.pop("token", "")
        state["frame_url"] = frame_url(request, "browser", token)
        return state

    def running() -> Optional[Any]:
        found = browsers.existing(home())
        if found is None or not found.alive():
            return None
        return found

    async def open_browser(request: Any) -> Any:
        denied = unauthorized(request)
        if denied is not None:
            return denied
        where = home()
        session = browsers.browser_for(where)
        try:
            await asyncio.to_thread(session.start)
        except browsers.BrowserError as exc:
            return refuse(str(exc), 409)
        # Opening the screen is when the profile agrees to browse in this browser.
        await asyncio.to_thread(browser_gots.ensure_setting, where, profile())
        return web.json_response({"object": "gots.browser", **view(request, session)})

    async def state(request: Any) -> Any:
        denied = unauthorized(request)
        if denied is not None:
            return denied
        session = browsers.browser_for(home())
        return web.json_response({"object": "gots.browser", **view(request, session)})

    async def frame(request: Any) -> Any:
        found = browsers.existing(home())
        token = request.query.get("token") or ""
        if found is None or not token:
            return refuse("That view has run out.", 403)
        if not hmac.compare_digest(token, str(found.state().get("token") or "")):
            return refuse("That view has run out.", 403)
        drawn = await asyncio.to_thread(found.frame)
        if not drawn:
            return refuse("Nothing is drawn yet.", 404)
        found.touch()
        return web.Response(
            body=drawn, content_type="image/jpeg", headers={"Cache-Control": "no-store"}
        )

    async def put(request: Any) -> Any:
        """One input from the phone: a tap, a scroll, text, a key, a step back or a reload."""
        denied = unauthorized(request)
        if denied is not None:
            return denied
        try:
            body = await request.json()
        except Exception:
            return refuse("A body names the action it sends.", 400)
        action = body.get("action") if isinstance(body, dict) else None
        found = running()
        if found is None:
            return refuse("The browser is not running.", 409)
        try:
            answer = await asyncio.to_thread(found.act, action)
        except browsers.BrowserError as exc:
            return refuse(str(exc), 400)
        return web.json_response(
            {
                "object": "gots.browser.input",
                "type": answer.get("type"),
                "control": found.state()["control"],
                # What the tap focused, for the dialog the phone opens on it (ADR 0228).
                "focus": answer.get("focus"),
            }
        )

    async def control(request: Any) -> Any:
        """Who is driving: ``human`` keeps the bot's browser tools out until it is given back."""
        denied = unauthorized(request)
        if denied is not None:
            return denied
        try:
            body = await request.json()
        except Exception:
            return refuse("A body names who holds the browser.", 400)
        holder = body.get("control") if isinstance(body, dict) else None
        found = running()
        if found is None:
            return refuse("The browser is not running.", 409)
        try:
            answer = await asyncio.to_thread(found.control, holder)
        except browsers.BrowserError as exc:
            return refuse(str(exc), 400)
        return web.json_response({"object": "gots.browser.control", **answer})

    async def sessions(request: Any) -> Any:
        """The sessions Hermes has opened this bot a browser for, newest first."""
        denied = unauthorized(request)
        if denied is not None:
            return denied
        rows = await asyncio.to_thread(browser_sessions.recent, home(), 20)
        return web.json_response({"object": "gots.browser.sessions", "sessions": rows})

    async def close_session(request: Any) -> Any:
        """Close the page a session opened, and forget its row: the tab is gone with it (ADR 0228).

        A row whose page the browser no longer holds is still a row a reader asked to be rid of, so
        the answer says whether a page was closed and the row goes either way.
        """
        denied = unauthorized(request)
        if denied is not None:
            return denied
        try:
            body = await request.json()
        except Exception:
            return refuse("A body names the session to close.", 400)
        name = body.get("id") if isinstance(body, dict) else None
        if not isinstance(name, str) or not name:
            return refuse("A body names the session to close.", 400)
        row = await asyncio.to_thread(browser_sessions.find, home(), name)
        if row is None:
            return refuse("That tab isn't in the list.", 404)
        closed = await asyncio.to_thread(
            browsers.close_tab, home(), str(row.get("target") or "")
        )
        await asyncio.to_thread(browser_sessions.forget, home(), name)
        return web.json_response(
            {"object": "gots.browser.session.close", "id": name, "closed": closed}
        )

    app.router.add_post(f"{prefix}/browser/open", open_browser)
    app.router.add_get(f"{prefix}/browser", state)
    app.router.add_get(f"{prefix}/browser/sessions", sessions)
    app.router.add_post(f"{prefix}/browser/sessions/close", close_session)
    app.router.add_get(f"{prefix}/browser/frame", frame)
    app.router.add_post(f"{prefix}/browser/input", put)
    app.router.add_post(f"{prefix}/browser/control", control)
