"""The Webapp's half of a Hermes sign-in: what ``signin.html`` asks behind Hermes's own sign-in.

Hermes loads this file by its path, outside the plugin package. The package's modules are imported
through a stand-in that runs none of ``__init__.py``, so none of the gateway's imports come with them.
"""

from __future__ import annotations

import asyncio
import importlib
import sys
import types
from pathlib import Path
from typing import Any, Callable, Dict

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from hermes_constants import get_hermes_home

_PACKAGE = "gots_dashboard"

# An updated plugin runs this file again in a live process, so its modules are read again too.
for _loaded in [name for name in sys.modules if name.split(".")[0] == _PACKAGE]:
    del sys.modules[_loaded]
_package = types.ModuleType(_PACKAGE)
_package.__path__ = [str(Path(__file__).resolve().parents[1])]
sys.modules[_PACKAGE] = _package
signin = importlib.import_module(f"{_PACKAGE}.signin")

router = APIRouter()


def _password_session(state: Any) -> bool:
    """Whether the person's session is one a password made, which they typed themselves."""
    try:
        from hermes_cli.dashboard_auth.registry import get_provider

        return get_provider(state.session.provider).supports_password is True
    except Exception:
        return False


async def _answer(request: Request, make: Callable[[Path], Dict[str, Any]]) -> JSONResponse:
    """``make``'s answer for a person Hermes admitted, its file and config work off the loop."""
    state = request.state
    names_profile = "profile" in request.query_params
    webapp_home = getattr(request.app.state, "webapp_home", None)

    def admitted() -> Dict[str, Any]:
        signin.require_admitted(state)
        home = Path(get_hermes_home())
        # Which profile's Webapp a named one came from can't be told, so none that names one grants.
        if names_profile:
            raise signin.not_default_profile()
        signin.require_default_profile(home, webapp_home)
        return make(home)

    try:
        body, status = await asyncio.to_thread(admitted), 200
    except signin.Refused as refusal:
        body = {"error": {"message": str(refusal), "code": refusal.code}}
        status = refusal.status
    return JSONResponse(body, status_code=status, headers={"Cache-Control": "no-store"})


@router.get("/signin/grant")
async def check_grant(request: Request) -> JSONResponse:
    """What the page asks before it draws its button. Saves nothing."""

    query = request.query_params

    def make(home: Path) -> Dict[str, Any]:
        asked = {}
        for name in ("return_to", "state", "challenge", "host"):
            if len(query.getlist(name)) > 1:
                raise signin.Refused(400, "bad_request", f"Invalid {name}.")
            asked[name] = query.get(name)
        signin.check(home, **asked, webapp=request.url.hostname or "")
        skip = (
            signin.skipped_press(asked["return_to"], _password_session(request.state))
            if signin.knows_address(home, asked["host"])
            else "never"
        )
        # An app older than `host` sends none, and the page posts back only what it was given.
        return {**{name: value for name, value in asked.items() if value is not None}, "skip": skip}

    return await _answer(request, make)


@router.post("/signin/grant")
async def grant(request: Request) -> JSONResponse:
    declared = int(request.headers.get("content-length") or 0)
    # An over-long body is left unread, and refused as any bad one is.
    raw = b"" if declared > signin.MAX_BODY_BYTES else await request.body()

    def make(home: Path) -> Dict[str, Any]:
        body = signin.read_body(raw)
        location = signin.grant(
            home, body.get("return_to"), body.get("state"), body.get("challenge"),
            body.get("host"), request.url.hostname or "",
        )
        return {"location": location}

    return await _answer(request, make)
