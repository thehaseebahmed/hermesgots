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
from hermes_cli.config import load_config_readonly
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


def _isolation() -> str:
    """This profile's ``plugins.isolation``, read from its config: inside a plugin host Hermes's own
    ``isolation_mode`` always answers in-process."""
    plugins = (load_config_readonly() or {}).get("plugins") or {}
    return str(plugins.get("isolation") or "").strip().lower()


async def _answer(request: Request, make: Callable[[Path], Dict[str, Any]]) -> JSONResponse:
    """``make``'s answer for a person Hermes admitted, its file and config work off the loop."""
    state = request.state
    names_profile = "profile" in request.query_params
    webapp_home = getattr(request.app.state, "webapp_home", None)

    def admitted() -> Dict[str, Any]:
        signin.require_admitted(state, _isolation())
        home = Path(get_hermes_home())
        # A plugin host serves whichever profile a request names and cannot see whose Webapp
        # forwarded it, so a request that names one at all is refused.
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
        return_to = query.get("return_to")
        signin.check(home, return_to, query.get("state"), query.get("challenge"))
        return {"return_to": return_to}

    return await _answer(request, make)


@router.post("/signin/grant")
async def grant(request: Request) -> JSONResponse:
    """The Link press."""
    raw = await request.body()

    def make(home: Path) -> Dict[str, Any]:
        body = signin.read_body(raw)
        location = signin.grant(
            home, body.get("return_to"), body.get("state"), body.get("challenge")
        )
        return {"location": location}

    return await _answer(request, make)
