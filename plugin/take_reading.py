"""The bot's reading of a take: one model call, and a shape held to in code.

A take is read by the profile's own model — the call ``meetings.py`` writes its notes with, never a
run with tools — and the answer is a title, a gist and at most three acts. Validation is code, not
trust: an act of a kind this plugin cannot start is dropped, an act whose field is past its bound is
refused, and an answer that isn't the shape is no reading at all. The plan's rule is why: a prompt
cannot stop a bot with a shell from spending, while a shape this module checks can.

Three acts are free — a user to-do, a note, a message drafted into one of the bot's chats and left
unsent — because each costs nothing and can be undone. A bot to-do and a mission are not: each is
held as one proposal with its words, marked ``waiting``, and only the reader's tap starts it (step
9). Capability decides which to-do a reading names: what the bot can do itself is its own to-do, and
what needs the reader's hands, presence or accounts is the reader's. At most one act that waits is
kept per reading, of either kind.

The same client writes the day's own header: two plain sentences over a day's entries, asked for by
the reader and never asked twice for a day that has not changed (``takes.header``, step 10). It is
prose rather than a reading: no title, no acts, and nothing kept when the answer is unusable.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from typing import Any, Dict, Mapping, Optional, Sequence, Tuple

from . import model_timeout, process

logger = logging.getLogger(__name__)

MAX_TITLE = 120
MAX_GIST = 400
MAX_ACT = 500
MAX_NOTE_TITLE = 120
MAX_ACTS = 3
# Two sentences over a day, drawn above its timeline: long enough to say what the day was, short
# enough to read at a glance.
MAX_HEADER = 320

# The kinds of act a reading may name: one row of ``KINDS`` each. The plain ``todo`` a reading
# carried before the kinds split is no kind at all now: the app still draws the card a stored row
# names, and no new reading can.
USER_TODO = "user_todo"
NOTE = "note"
DRAFT = "draft"
BOT_TODO = "bot_todo"
MISSION = "mission"


@dataclass(frozen=True)
class Kind:
    """One kind of act: the fields it carries besides its kind and text, and whether it waits.

    ``fields`` names an act's own fields, each read in ``_act`` by the name it is given; ``waits``
    says the act is held as one proposal until the reader's tap rather than done as the reading
    lands.
    """

    fields: Tuple[str, ...] = ()
    waits: bool = False


# One row per kind. A kind with no row is not an act, so an answer naming one files nothing.
KINDS: Dict[str, Kind] = {
    USER_TODO: Kind(),
    NOTE: Kind(fields=("title",)),
    DRAFT: Kind(fields=("chat",)),
    BOT_TODO: Kind(waits=True),
    MISSION: Kind(waits=True),
}
ACTS = tuple(KINDS)

# Every act's own fields, as the model is asked for them: the two every act carries, then each field
# a kind's row names — so a field is written once, in the row that reads it, and here only as one
# more string the answer may hold.
_ACT_SCHEMA: Dict[str, Any] = {
    "type": "object",
    "properties": {
        "kind": {"type": "string", "enum": list(ACTS)},
        "text": {"type": "string"},
        **{
            field: {"type": "string"}
            for row in KINDS.values()
            for field in row.fields
        },
    },
    "required": ["kind", "text"],
    "additionalProperties": False,
}
READING_SCHEMA: Dict[str, Any] = {
    "type": "object",
    "properties": {
        "title": {"type": "string"},
        "gist": {"type": "string"},
        "acts": {"type": "array", "items": _ACT_SCHEMA},
    },
    "required": ["title", "gist", "acts"],
    "additionalProperties": False,
}
# The day's header is one string and no acts: prose the day note draws as it stands.
HEADER_SCHEMA: Dict[str, Any] = {
    "type": "object",
    "properties": {"header": {"type": "string"}},
    "required": ["header"],
    "additionalProperties": False,
}

SYSTEM = (
    "You read one short take a person spoke into their charm, and say what you made of it. Use "
    "only what the take and the day's earlier entries say: never invent a name, a time, a place or "
    "a fact, and never guess who said something. Answer with a title (one short line, at most "
    f"{MAX_TITLE} characters), a gist (two or three plain sentences, at most {MAX_GIST} "
    f"characters), and at most {MAX_ACTS} acts.\n\n"
    "The acts you may name:\n"
    "- user_todo: one thing only the person can do, as one short sentence; it needs their hands, "
    "their presence or one of their accounts.\n"
    "- bot_todo: one thing this bot can do itself, as one short sentence. It is a proposal and waits "
    "for one tap.\n"
    "- note: a note to file, with a short title and its text.\n"
    "- draft: a message to leave unsent in one of this bot's chats, naming the chat's id from the "
    "list below.\n"
    "- mission: a research question worth looking into. It is a proposal and waits for one tap, so "
    "name it only when the take asks for something worth finding out.\n\n"
    "Capability decides which to-do you name: what the bot can do itself — finding, checking, "
    "writing — is a bot_todo; what needs the reader's hands, presence or accounts is a user_todo; a "
    "question worth researching is a mission. Name at most one act that waits, of either kind.\n\n"
    "A kind that is not in that list is not an act. Use fewer acts when the take asks for less, and "
    "no act at all when it asks for nothing.\n\n"
    "The chats a draft may be left in:\n{chats}"
)

HEADER_SYSTEM = (
    "You write the two sentences that open a day note: one person's day, in their bot's own voice. "
    "The entries below are what they said into their charm that day, oldest first, each with the "
    f"clock it was said at. Say what the day was about, in plain prose — at most {MAX_HEADER} "
    "characters, second person, no markdown, no lists, no headings and no code. Use only what the "
    "entries say: never invent a name, a time, a place or a fact, and never guess who said something. "
    "One topic that runs through the day is worth more than a list of what was said."
)

# The plugin context, kept by register() for ctx.llm.
ctx: Any = None
_context = process.Kept()


def register(plugin_ctx: Any) -> None:
    global ctx
    # The first profile's context serves every profile (process.Kept, ADR 0341).
    if _context.offer(plugin_ctx):
        ctx = plugin_ctx


def _line(value: Any, limit: int) -> Optional[str]:
    """One line of the model's words, tidied, or None when it is empty or past its bound."""
    text = " ".join(str(value or "").split())
    if not text or len(text) > limit:
        return None
    return text


def _cut(value: Any, limit: int) -> str:
    """One line of the model's words, tidied and cut to its bound."""
    return " ".join(str(value or "").split())[:limit].rstrip()


def _heading(value: Any) -> Optional[str]:
    """A note's title, tidied, or None when it is past its bound; an absent one is empty."""
    text = " ".join(str(value or "").split())
    return text if len(text) <= MAX_NOTE_TITLE else None


def _act(
    kind: str, text: str, answer: Mapping[str, Any], held: Mapping[str, str]
) -> Optional[Dict[str, Any]]:
    """One act as the reading holds it: its kind, its words, its own fields, and its wait.

    None when a field the kind carries is missing or names something this plugin can't hold: a draft
    into a chat the bot doesn't have is a message nowhere, and a note title past its bound is no
    title at all. Each field's reader is named where it is read, so a field cannot be declared with
    a rule that never runs.
    """
    row = KINDS[kind]
    act: Dict[str, Any] = {"kind": kind, "text": text}
    for field in row.fields:
        value: Any = answer.get(field)
        if field == "title":
            value = _heading(value)
        elif field == "chat":
            value = value if isinstance(value, str) and value in held else None
        else:
            # A row naming a field nothing reads is a bug in the table, never an answer to refuse.
            raise KeyError(f"{kind} names {field}, which nothing here reads.")
        if value is None:
            return None
        if value:
            act[field] = value
    if row.waits:
        act["waiting"] = True
    return act


def check(raw: Any, chats: Optional[Mapping[str, str]] = None) -> Optional[Dict[str, Any]]:
    """The model's answer held to the shape: unknown kinds dropped, an act past a bound refused.

    A title or gist past its bound is cut to it rather than refused: a long sentence about the
    right take is a reading, and dropping it would void every act the model proposed with it. A
    reading that isn't the shape at all — not an object, no title or gist, no list of acts — is
    ``None``: the entry still files, with its words and no reading. A draft is kept only for a chat
    this bot holds, since one it doesn't name is a message nowhere.
    """
    if not isinstance(raw, dict):
        return None
    title = _cut(raw.get("title"), MAX_TITLE)
    gist = _cut(raw.get("gist"), MAX_GIST)
    answers = raw.get("acts")
    if not title or not gist or not isinstance(answers, list):
        return None
    held = chats or {}
    acts = []
    proposed = False
    adding = False
    for answer in answers:
        if len(acts) >= MAX_ACTS:
            break
        if not isinstance(answer, dict):
            continue
        kind = answer.get("kind")
        row = KINDS.get(kind)
        if row is None:
            continue
        text = _line(answer.get("text"), MAX_ACT)
        if text is None:
            continue
        # One act that waits per reading: a second proposal is a second question nobody asked, so
        # the first proposal is the one held, whichever kind it is.
        if row.waits and proposed:
            continue
        # One user to-do per reading, for the same reason at the other end: the take is added by one
        # run under the take's id, and `report` finds the act that run is for by that one key — so a
        # second would never be added, and its card would say `adding` until the deadline failed it.
        if kind == USER_TODO and adding:
            continue
        act = _act(kind, text, answer, held)
        if act is None:
            continue
        if row.waits:
            proposed = True
        if kind == USER_TODO:
            adding = True
        acts.append(act)
    return {"title": title, "gist": gist, "acts": acts}


def _header(value: Any) -> Optional[str]:
    """Two sentences of plain prose, tidied onto one line, or None when the answer isn't that."""
    text = " ".join(str(value or "").split())
    if not text or len(text) > MAX_HEADER or "```" in text:
        return None
    return text


def check_header(raw: Any) -> Optional[str]:
    """The model's answer held to a header's shape: one string of plain prose, or no header at all."""
    if not isinstance(raw, dict):
        return None
    return _header(raw.get("header"))


def _system(chats: Mapping[str, str]) -> str:
    if chats:
        listed = "\n".join(f"- {title or 'Untitled'} (id: {chat_id})" for chat_id, title in chats.items())
    else:
        listed = "- none: this bot has no chat a message could wait in."
    return SYSTEM.replace("{chats}", listed)


def _entry_line(entry: Any) -> str:
    """One entry of a day as the model reads it: its clock and what was said, or the words alone."""
    if isinstance(entry, dict):
        clock = str(entry.get("clock") or "")
        text = str(entry.get("text") or "").strip()
        return f"[{clock}] {text}" if clock else text
    return str(entry)


def _payload(transcript: str, earlier: Sequence[Any], spoken: str) -> str:
    lines = [f"The take, spoken at {spoken}:", transcript.strip()]
    if earlier:
        lines += ["", "Earlier that day:"]
        for entry in earlier:
            lines.append(_entry_line(entry))
    return "\n".join(lines)


def _day(entries: Sequence[Any]) -> str:
    """A whole day of entries, oldest first, as the header is asked to write about it."""
    return "\n".join(["The day's entries, oldest first:", *(_entry_line(entry) for entry in entries)])


def write(
    transcript: str,
    earlier: Sequence[Any] = (),
    chats: Optional[Mapping[str, str]] = None,
    spoken: str = "",
) -> Optional[Dict[str, Any]]:
    """One call to the profile's own model, and its answer as the reading this plugin accepts.

    ``chats`` is ``{chat id: title}`` of the chats a draft may be left in; ``earlier`` is the day's
    entries before this one, so the reading knows what was already said. The answer is validated
    here, and anything that is not the shape — or a call that failed — is no reading.
    """
    llm = getattr(ctx, "llm", None)
    if llm is None:
        return None
    system = _system(chats or {})
    try:
        result = llm.complete_structured(
            instructions=system,
            input=[{"type": "text", "text": _payload(transcript, earlier, spoken)}],
            json_schema=READING_SCHEMA,
            system_prompt=system,
            max_tokens=1200,
            temperature=0.2,
            purpose="gots.takes.reading",
            timeout=model_timeout.seconds(),
        )
    except Exception as error:
        logger.warning("gots.takes.reading failed: %s", error)
        return None
    parsed = getattr(result, "parsed", None)
    if not isinstance(parsed, dict):
        logger.warning("gots.takes.reading answered no shape")
        return None
    return check(parsed, chats)


def header(entries: Sequence[Any]) -> Optional[str]:
    """One call for the two sentences a day opens with, over the day's own entries.

    ``entries`` is the day as the reading reads it — ``{"clock", "text"}`` for each, oldest first —
    and a call that failed or an answer that isn't plain prose is no header: the day note says so in
    its own words, and nothing is kept for a later ask to answer with.

    Nothing is written back here: whether the answer is worth keeping is ``takes.header``'s to
    decide, since only it knows which change the sentences were written from.
    """
    llm = getattr(ctx, "llm", None)
    if llm is None or not entries:
        return None
    try:
        result = llm.complete_structured(
            instructions=HEADER_SYSTEM,
            input=[{"type": "text", "text": _day(entries)}],
            json_schema=HEADER_SCHEMA,
            system_prompt=HEADER_SYSTEM,
            max_tokens=300,
            temperature=0.4,
            purpose="gots.takes.header",
            timeout=model_timeout.seconds(),
        )
    except Exception as error:
        logger.warning("gots.takes.header failed: %s", error)
        return None
    parsed = getattr(result, "parsed", None)
    if not isinstance(parsed, dict):
        logger.warning("gots.takes.header answered no shape")
        return None
    return check_header(parsed)
