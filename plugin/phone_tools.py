"""The ``phone_*`` tools: a bot's Android phone, through DroidPod (``phone.py``).

Each tool is DroidPod 1.x's, by its own name, with the input schema DroidPod publishes. The schemas
are its recorded ``tools/list`` answer (``phone_contract/mcp-tools.json``, copied from the DroidPod
repository's ``contract/`` folder), so an update there is a copy of one file; ``schema_of`` trims
them to what every model provider takes. A call goes to the phone as the bot sent it: DroidPod checks
its own inputs and answers ``invalid_args`` with a hint.

Gots adds ``phone_handoff`` and leaves some out:

- ``phone_handoff`` replaces DroidPod's ``request_control``. That one hands the bot a link for
  the owner and leaves it to the bot to pass it on; ours records what the bot needs, pushes it as a
  question and has the bot end its turn, and the chat is sent on when the user gives the phone back
  in Gots (``phone_view.resume``), however long that took.
- Not offered: updating DroidPod, its saved scripts and its files. Updates and scripts are the
  owner's on the phone; files reach what the user keeps outside the screen.
- A run and a screenshot always target the phone: ``target`` is fixed here and not shown to the bot.

Every tool is refused ``phone_held`` while the user holds the phone in Gots, and a bot with no phone
is not given them at all.
"""

from __future__ import annotations

import json
import logging
from pathlib import Path
from typing import Any, Callable, Dict, Optional

from . import captures, phone, phone_focus
from .tools_common import register_tools, tool_schema, trim_tools, wire_switched

logger = logging.getLogger(__name__)

CONTRACT = Path(__file__).with_name("phone_contract") / "mcp-tools.json"

# The bot's tool name and the DroidPod tool each one calls.
WIRE = {
    "phone_run": "run",
    "phone_help": "help",
    "phone_status": "status",
    "phone_screenshot": "screenshot",
    "phone_release": "release",
}
OFFERED = tuple(WIRE)
DROPPED_INPUTS = frozenset({"name", "target", "task_id", "page", "return_screenshot"})
FORCED = {
    "run": {"target": "phone"},
    "screenshot": {"target": "phone"},
    "release": {"target": "phone"},
}
DESCRIPTIONS = {
    "phone_run": (
        "Checked synchronous TypeScript body run on the phone. Call phone_help for the phone.* API. "
        "Use return. Inputs report sent, not_sent or unknown: never repeat an uncertain step."
    ),
    "phone_help": "List the phone namespaces and workflow guides, or inspect a topic such as phone.click or phone.read.",
    "phone_screenshot": (
        "One screenshot of the phone's screen. Optional grid, centered zoom (center_x/center_y/zoom) "
        "or crop. The picture is kept on this host and its path is answered."
    ),
    "phone_release": (
        "Give up the phone's screen lease when the task is done, so another client can use it at once. "
        "Not needed between steps."
    ),
}
REQUIRED = {"phone_run": ["code"]}
# The parts of a JSON schema every provider reads. DroidPod's carry conditionals (`if`, `allOf`) and
# patterns that some providers refuse outright; it checks those itself.
KEPT_KEYS = frozenset({"type", "description", "enum", "minimum", "maximum", "default", "items", "properties",
                       "required", "minLength", "maxLength", "minItems", "maxItems"})
# A bot often looks once more after asking for help: a look is no sign the ask is settled.
READS = frozenset({"phone_status", "phone_help", "phone_screenshot"})

_REAL = (
    " This is the user's real phone, signed in as them: act only on what the task asks, and never buy, "
    "send, post, delete or change an account setting unless the user asked for that action."
)

HELD = (
    "The user has taken the phone over and is using it. Leave it alone, end your turn, and say what you "
    "were about to do on it: you are sent a message when they give it back."
)
OFF = "This bot has no phone. The user pairs one on the bot's Phone tab."


def _trim(node: Any) -> Any:
    if not isinstance(node, dict):
        return node
    kept = {key: value for key, value in node.items() if key in KEPT_KEYS}
    if isinstance(kept.get("properties"), dict):
        kept["properties"] = {
            name: _trim(value) for name, value in kept["properties"].items() if name not in DROPPED_INPUTS
        }
    if "items" in kept:
        kept["items"] = _trim(kept["items"])
    if isinstance(kept.get("required"), list):
        kept["required"] = [one for one in kept["required"] if one not in DROPPED_INPUTS]
    return kept


def schema_of(name: str, tool: Dict[str, Any]) -> Dict[str, Any]:
    """One DroidPod tool as a function schema a provider takes."""
    inputs = _trim(tool.get("inputSchema") or {})
    properties = inputs.get("properties") if isinstance(inputs.get("properties"), dict) else {}
    description = DESCRIPTIONS.get(name, str(tool.get("description") or ""))
    if name not in READS:
        description += _REAL
    return tool_schema(name, description, properties, REQUIRED.get(name, []))


def _contract() -> Dict[str, Dict[str, Any]]:
    try:
        listed = json.loads(CONTRACT.read_text(encoding="utf-8"))["result"]["tools"]
    except (OSError, ValueError, KeyError, TypeError):
        logger.warning("gots: couldn't read DroidPod's tool list", exc_info=True)
        return {}
    wanted = set(WIRE.values())
    return {tool["name"]: tool for tool in listed if isinstance(tool, dict) and tool.get("name") in wanted}


def _schemas() -> Dict[str, Dict[str, Any]]:
    found = _contract()
    schemas = {name: schema_of(name, found[wire]) for name, wire in WIRE.items() if wire in found}
    schemas["phone_handoff"] = tool_schema(
        "phone_handoff",
        "Ask the user to do something on the phone that only they can do: unlock it, sign in, a two-factor "
        "code, a passkey, a captcha, a payment, or anything in an app the phone keeps from you. Their Gots "
        "app is told, and they can use the phone from there. Call it as soon as you are blocked rather than "
        "guess or ask for a password in the chat, then end your turn: you are sent a message when they are done.",
        {"message": {"type": "string", "description": "What to do, in one plain sentence, like: Sign in to the bank app."}},
        ["message"],
    )
    return schemas


SCHEMAS: Dict[str, Dict[str, Any]] = _schemas()
TOOLS = frozenset(SCHEMAS)


def _home() -> Path:
    from hermes_constants import get_hermes_home

    return Path(get_hermes_home())


def _path() -> Path:
    from .store import current_path

    return current_path()


def chat_of(path: Path, home: Path, session: Optional[str]) -> Optional[str]:
    from .browse_tools import chat_of as browse_chat

    return browse_chat(path, home, session)


def _handoff(path: Path, home: Path, args: Dict[str, Any], session: Optional[str]) -> Dict[str, Any]:
    message = args.get("message")
    message = " ".join(message.split())[: phone.MESSAGE_MAX] if isinstance(message, str) else ""
    if not message:
        raise phone.Refused("Say what the user should do.", "bad_request")
    chat = chat_of(path, home, session)
    if chat is None:
        raise phone.Refused("Only a Gots chat can hand the phone over. Say in your answer what the user has to do.",
                            "no_chat")
    phone.wait(path, chat, message)
    from . import notice, push

    push.notify("question", chat, path, body=notice.question_body(message))
    return {
        "waiting": True,
        "message": message,
        "next": "End your turn now, telling the user in one sentence what you need. You are sent a message "
        "when they are done.",
    }


def _settles(name: str, found: phone.Result) -> bool:
    """Whether this call moved the bot's work on, so a waiting handoff ask is settled."""
    if found.failed:
        return False
    if name == "phone_run":
        return bool(found.data.get("mutating_calls")) or found.data.get("outcome") == "sent"
    return name not in READS


def _run(name: str, args: Dict[str, Any], session: Optional[str]) -> Any:
    path, home = _path(), _home()
    if not phone.paired(path):
        raise phone.Refused(OFF, phone.NOT_PAIRED)
    if phone.held(path):
        chat = chat_of(path, home, session)
        if chat:
            phone.stopped(path, chat)
        raise phone.Refused(HELD, "phone_held")
    if name == "phone_handoff":
        return _handoff(path, home, args, session)
    wire = WIRE.get(name)
    if wire is None or name not in SCHEMAS:
        raise phone.Refused(f"{name} isn't a phone tool.", "bad_request")
    sent = {key: value for key, value in args.items() if key not in DROPPED_INPUTS}
    sent.update(FORCED.get(wire, {}))
    phone_focus.aim(path, name, sent)
    found = phone.call(path, home, wire, sent)
    phone_focus.seen(path, sent, found.data, found.text)
    answer: Dict[str, Any] = dict(found.data)
    if found.image is not None:
        answer["path"] = captures.keep(home, "phone", found.image)
        if answer["path"] is None:
            raise phone.Refused("The phone sent no picture.", "bad_capture")
    if found.text:
        answer["screen"] = found.text
    if _settles(name, found):
        chat = chat_of(path, home, session)
        if chat:
            phone.moved_on(path, chat)
    return answer


def handler(name: str) -> Callable[..., str]:
    def handle(args: Any, task_id: Optional[str] = None, session_id: Optional[str] = None, **_: Any) -> str:
        try:
            answer = _run(name, args if isinstance(args, dict) else {}, session_id or task_id)
        except phone.Refused as refused:
            return json.dumps({"error": str(refused), "code": refused.code})
        except OSError:
            logger.warning("gots: couldn't keep a phone capture", exc_info=True)
            return json.dumps({"error": "This host couldn't keep the capture.", "code": "capture_unwritable"})
        return json.dumps(answer, ensure_ascii=False)

    return handle


def switched_off() -> frozenset:
    """A bot with no phone is given none of the tools."""
    return frozenset() if phone.paired(_path()) else TOOLS


def before_tool(tool_name: str, **_kwargs: Any) -> Optional[Dict[str, Any]]:
    """The ``pre_tool_call`` hook: a phone tool on a bot with no phone is refused on every surface."""
    if tool_name not in TOOLS or tool_name not in switched_off():
        return None
    return {"action": "block", "message": OFF, "code": phone.NOT_PAIRED}


def trim_agent(agent: Any) -> None:
    trim_tools(agent, switched_off())


def register(ctx: Any) -> bool:
    return register_tools(ctx, SCHEMAS, handler, "📱")


def wire(adapter: Any) -> bool:
    return wire_switched(adapter, SCHEMAS, trim_agent, "phone")
