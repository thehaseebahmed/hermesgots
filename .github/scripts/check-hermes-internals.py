"""Fail when the Hermes internals this plugin mirrors have moved under us.

Usage: python3 .github/scripts/check-hermes-internals.py <hermes checkout> <plugin dir>

The wake text is a copy of Hermes's own completion notice (#595): the first line, the
intro, the batch header, the truncation note and its Status-line mark, the iteration nudge and the
machine-provenance footer are Hermes's sentences, composed here rather than imported, and three of
its internals are read by name (``_active_subagents``, ``_run_statuses``, ``interrupt_subagent``).
Hermes renames and rewrites them without knowing this plugin exists, so this check says so on the
next pull request, or on the weekly run, instead of on a user's wake.

Core moves those internals between modules, so each one is pinned at every path a host may keep it
under rather than at one: the delegation registry and the per-child stop live in
``agent/subagents/registry.py`` on Hermes main and in ``tools/delegate_tool_registry.py`` on the
latest release, the notice's text in ``agent/completion_notices/rendering.py`` and
``tools/process_registry_notifications.py``, and the session-wide stop a comment cites rather than
calls (``interrupt_for_session``) in ``agent/subagents/background.py`` and
``tools/async_delegation.py``. A group is read in order, so a constant answers from the first path
that carries it and both checkouts are checked — and a move to a third home fails here rather than
reading as text that changed.

The prompt caps are pinned for the same reason rather than mirrored by Gots: a system-prompt section
past its cap is dropped whole on the release and becomes a stub on main, and a context file past its own is truncated. Gots tells neither —
the host reads SOUL.md as the session's identity — so what drifts is what Gots believed about the host.

The line the API server writes into a message's own row for each photo it committed is pinned too: the
app reads it as the host's trailer, and a reword there would put a cache path back in the user's
bubble.

Everything here reads source text — a substring of a Hermes file, a module-level string constant, or
the same on the plugin side — so it runs against any checkout with no host and no network. The
plugin is never imported: its import chain wants a Hermes host (``plugin/__init__.py`` pulls
aiohttp and cryptography). Both directions matter: a sentence Hermes no longer writes fails, and so
does a plugin constant that drifted from the one Hermes writes now.
"""

from __future__ import annotations

import re
import subprocess
import sys
from pathlib import Path
from typing import Dict, List, Optional, Tuple, Union

# The paths a module may live at, as a group meaning "any of these holds it": an anchor below accepts
# its text in any member, and a constant is read from the first member that carries it, so a checkout
# on either side of a move is checked. A move to a third home is a finding here, which is the point —
# a hard path is what once turned a move into seven findings about text that had not changed at all.
REGISTRY_PATHS: Tuple[str, ...] = ("agent/subagents/registry.py", "tools/delegate_tool_registry.py")
NOTICE_PATHS: Tuple[str, ...] = (
    "agent/completion_notices/rendering.py",
    "tools/process_registry_notifications.py",
)
BACKGROUND_PATHS: Tuple[str, ...] = (
    "agent/subagents/background.py",
    "tools/async_delegation.py",
)

# Each is the paths a text may live at, and the text — or, where the release and main word one fact
# differently, every wording a supported host may carry, any of which will do.
ANCHORS: Tuple[Tuple[Tuple[str, ...], Union[str, Tuple[str, ...]]], ...] = (
    # The live-subagent registry: the record a delegation's own card reads, and the per-child stop
    # that card's button calls. Core moved both out of `tools/` into the subagents package.
    (REGISTRY_PATHS, "_active_subagents"),
    (REGISTRY_PATHS, "def interrupt_subagent"),
    # The session-wide stop `plugin/delegation.py` cites in a comment and never calls, pinned so a
    # reader who follows that comment to the rejected alternative is never sent to a module that is
    # gone: it moved out of `tools/async_delegation.py` into the subagents package's background run.
    (BACKGROUND_PATHS, "def interrupt_for_session"),
    # The provider speed test: the client its concurrent requests go through and whether that one only
    # streams (`plugin/speed_probe.py`), and the resolver that tells a built-in provider from one of
    # the profile's own (`plugin/speed_test.py`). Losing the last is silent: a session another
    # endpoint served would be scored rather than marked as fallen back.
    (("agent/auxiliary_client.py",), "def resolve_provider_client("),
    (("agent/auxiliary_client.py",), "def _provider_requires_stream("),
    (("hermes_cli/auth.py",), "def resolve_provider("),
    # The run table the gate check reads, in whichever module holds it.
    (("gateway/platforms/api_server.py", "gateway/platforms/api_server_runs.py"), "_run_statuses"),
    # The peer key variable the plugin reads and writes, which Hermes's own `hermes peer` tools read
    # too (`plugin/peers.py`): Hermes keeps dots in the name and turns '-' into '_'. A rename or a
    # rule change here would leave a dotted peer's key in another variable than Hermes wrote it to.
    (("hermes_cli/subcommands/peer.py",), "def _peer_key_env"),
    # A delivered turn: the cause and everything `plugin/bot_chat.py` reads to publish it onto the
    # run the app follows (ADR 0253). A Bot Chat's `/v1/runs` turn goes to the session's FIFO
    # (`admit_peer_turn`) and the run is driven from its receipt; the plugin relays the turn's own
    # stream, publishes its prompts from the pending controls, and settles both answers through the
    # session authority. A rename of any of these would leave a Main silently quiet again.
    (("gateway/platforms/api_server_bot_chat.py",), "async def admit_peer_turn"),
    (("gateway/platforms/api_server_runs.py",), "_run_streams"),
    (("gateway/session_events.py",), "self.observers = set()"),
    (("gateway/session_pending_controls.py",), "def snapshot"),
    (("gateway/session_authority.py",), "async def respond"),
    # Which turn a session runs, the viewer that must be attached for Hermes to ask at all, the rule
    # that declines a question without one, and the steer the Desktop's own takes. The first is the
    # exact assignment: a looser word matched a field the live entry never had, and Main's prompts
    # went unpublished on every release while this check passed.
    (("gateway/session_authority.py",), "self.executing = {}"),
    (("gateway/session_authority.py",), "async def attach"),
    (("gateway/session_authority.py",), "async def detach"),
    # The close and the vanished-viewer timer an attach calls off, which the plugin hands back.
    (("gateway/session_authority.py",), "self.pending_closes = {}"),
    (("gateway/session_viewer_close.py",), "authority.orphan_closes[session_id]"),
    (("gateway/session_local.py",), "'session:respond' in member.capabilities"),
    (("gateway/session_busy_controls.py",), "async def correct("),
    # How a prompt's wait ends and until when it runs, as `plugin/waits.py` reads them: the hook that
    # says a wait is over, the two words for nobody answering, and the stamp a pending prompt carries.
    (("approval/human_input_hooks.py",), "on_human_input_resolved"),
    (("gateway/run_turn_runner.py",), "timed_out"),
    (("approval/gateway_wait.py",), '"timeout"'),
    (("gateway/session_pending_controls.py",), "'deadline_at': deadline_at"),
    # Core's completion notice, moved out of `tools/` into the completion-notice package: first line,
    # intro, truncation note, its Status-line mark, the batch header, and the line a failed child gets.
    (NOTICE_PATHS, "[ASYNC DELEGATION COMPLETE — "),
    (
        NOTICE_PATHS,
        "A background subagent you dispatched earlier has finished. You may",
    ),
    (NOTICE_PATHS, "TRUNCATED — subagent hit its iteration cap"),
    (
        NOTICE_PATHS,
        "Unrecorded outcomes remain unknown; inspect evidence before retrying side effects.",
    ),
    (NOTICE_PATHS, "hit max_iterations — work may be incomplete"),
    (NOTICE_PATHS, "background processes completed."),
    (NOTICE_PATHS, "The subagent did not complete successfully (status="),
    # The nudge a truncated child's transcript is recognized by, on both sides. It moved out of
    # `agent/context_compressor.py` into the rules module that words a turn.
    (
        ("session_rules/turns.py", "agent/context_compressor.py"),
        "You've reached the maximum number of tool-calling iterations allowed",
    ),
    # The status markers the app's snapshot check reads an item line by.
    (("tools/todo_tool.py",), '_STATUS_MARKERS = {"completed": "[x]"'),
    # The shape of an item line, `- [>] <id>. <content> (<status>)`: the id is the model's own word
    # (`plugin`, `app-data`), not a number, and the app tells the snapshot by it.
    (("tools/todo_tool.py",), "{marker} {item['id']}. "),
    # The process notices the app draws nothing of, told from a message that names one.
    (NOTICE_PATHS, "[IMPORTANT: Background process "),
    (NOTICE_PATHS, "matched watch pattern"),
    (NOTICE_PATHS, "heartbeat #"),
    (NOTICE_PATHS, "background processes completed."),
    # The function that names a committed photo's copy in the row; the app's hints are pinned to it.
    # It moved out of `session_persistence.py` into the rules module that words a transcript.
    (("session_rules/turns.py", "agent/session_persistence.py"), "_image_marker"),
    # The caps on what a plugin may add to the system prompt as a section, and on the host's own
    # context files. On the release a section past the first is dropped whole at render — the reason
    # plugin/canvas_guide.py refuses to register one; main has no cap of its own for a section, only the
    # limit they share, which is never under the release's 8,000 unless the user pins it lower.
    # SOUL.md past the third is truncated head and tail with a marker naming the file read_file
    # recovers it from. Gots injects neither: the host reads SOUL.md as the session's identity, for
    # coding sessions too. Pinned, never copied.
    (
        ("hermes_cli/plugins_dispatch.py",),
        (
            "def system_prompt_sections_limit(",
            "DEFAULT_SYSTEM_PROMPT_SECTION_MAX_CHARS = 4_000",
        ),
    ),
    (
        ("hermes_cli/plugins_dispatch.py",),
        (
            "_MIN_SYSTEM_PROMPT_SECTIONS_CHARS = 8_000",
            "MAX_SYSTEM_PROMPT_SECTIONS_TOTAL_CHARS = 8_000",
        ),
    ),
    (("agent/prompt_builder.py",), "CONTEXT_FILE_MAX_CHARS = 20_000"),
    # The queue Hermes keeps for a session, as `plugin/pending.py` reads it: the ledger's own reader,
    # the fence that holds a paused FIFO, the owner path that clears it, and the restore that puts an
    # API chat back in front of its authority before one is cleared (ADR 0108). The admission store
    # moved out of `hermes_state_runtime.py` into the persistence package's authority.
    (
        (
            "persistence/sqlite/authority/_admission_store.py",
            "persistence/sqlite/authority/admissions.py",
            "hermes_state_runtime.py",
        ),
        "def list_session_admissions",
    ),
    (
        (
            "persistence/sqlite/authority/_admission_store.py",
            "persistence/sqlite/authority/admissions.py",
            "hermes_state_runtime.py",
        ),
        "status IN ('queued','started','unknown')",
    ),
    (
        (
            "persistence/sqlite/authority/_admission_store.py",
            "persistence/sqlite/authority/admissions.py",
            "hermes_state_runtime.py",
        ),
        "def get_session_admission",
    ),
    (("gateway/session_authority.py",), "async def resolve_unknown_as_owner"),
    (("gateway/session_api.py",), "def restore_api_session"),
    (("gateway/session_authorities.py",), "def authority_for_home"),
    # The gateway's own Bot Chat creation, which `plugin/sessions.py`'s mint asks for by name (G9),
    # with the principal it is handed and the tracked task it runs as. A rename here would leave every
    # Main a Gots chat of its own instead of the profile's real chat, and no test of ours can see it:
    # the tests stub these modules, the host renames them without knowing this plugin exists.
    (("gateway/session_bot.py",), "async def _create_bot_chat"),
    # The actor that creation is handed. Hermes renamed it `Principal` -> `SessionActor` without moving
    # a field, and `plugin/sessions.py` asks the module for either name, so the anchor pins the name a
    # current host uses and the plugin keeps the older one working.
    (("gateway/session_contract.py",), "class SessionActor"),
    (("gateway/session_runtime_workers.py",), "def track_mutation"),
    # Who that creation mints as: the host owner, the subject the Desktop's own mint carries (ADR
    # 0252). Hermes refuses every write into a local session from anyone but the subject that minted
    # it, so a rename that left `plugin/sessions.py` minting as no owner at all stops every mint, and
    # a mint as a subject of Gots's own is the `permission_denied` this pins against.
    (("gateway/owner_identity.py",), "def host_owner_subject"),
    # The move a chat minted as `gots-main` by an earlier build takes off the title, and the write it
    # runs as: Hermes's own `_displace_bot_chat` step, through the store handle the authority holds.
    (("persistence/sqlite/conversation/sessions.py",), "def retitle_canonical_bot_chat"),
    (("gateway/session_persistence.py",), "def authority_persistence"),
    (("gateway/session_runtime_workers.py",), "async def tracked_write"),
    # The title of that chat, which `plugin/chats.py` publishes as Main's one record and reads its
    # `is_chat` lineage by. Hermes gates its own Bot Chat prompt section on it and resumes `-c "Bot
    # Chat"` by it, so a rename or a reword here would leave every Main a chat this plugin can no
    # longer resolve while nothing of ours failed.
    (("bots/roster_probe.py", "tools/bot_mode_probe.py"), 'BOT_CHAT_TITLE = "Bot Chat"'),
    # The Host's rooms, as `plugin/rooms.py` reaches them (ADR 0117): the dispatcher the seam hands a
    # request to in process, the two contract entries it calls and the `groups.capabilities` fields
    # it reads (`driver`, `methods`, `features`, `seatable_profiles`), and the loopback client it
    # falls back to when neither the import nor the call answers.
    (("tui_gateway/rpc_dispatch.py",), "def dispatch(req: dict"),
    (("tui_gateway/contracts/groups_bot_relay.py",), 'method("groups.capabilities"'),
    (("tui_gateway/contracts/groups_bot_relay.py",), 'method("groups.list"'),
    # The three writes the app makes, each pinned as the class and the fields the plugin's body
    # becomes, so a rename of one of them fails here rather than at a user's New room.
    (("tui_gateway/contracts/groups_bot_relay.py",), 'method("groups.create"'),
    (("tui_gateway/contracts/groups_bot_relay.py",), 'method("groups.rename"'),
    (("tui_gateway/contracts/groups_bot_relay.py",), 'method("groups.disband"'),
    (
        ("tui_gateway/contracts/groups_bot_relay.py",),
        "class GroupsCreateParams(ProfileParams):\n    room_id: str\n    name: str\n"
        "    members: list[RoomMemberInput]",
    ),
    (
        ("tui_gateway/contracts/groups_bot_relay.py",),
        "class GroupsRenameParams(RoomParams):\n    event_id: str\n    name: str",
    ),
    (
        ("tui_gateway/contracts/groups_bot_relay.py",),
        "class GroupsDisbandParams(RoomParams):\n    cancel_id: str | None = None",
    ),
    (("tui_gateway/contracts/groups_bot_relay.py",), "class GroupsCapabilitiesResult(Result):"),
    (("tui_gateway/contracts/groups_bot_relay.py",), "    driver: bool"),
    (
        ("tui_gateway/contracts/groups_bot_relay.py",),
        "    seatable_profiles: list[str] | None = None",
    ),
    # The line that fills that field. The contract above only says the answer may carry a roster;
    # this is the one place the gateway works out which profiles the caller seats, so a Host that
    # kept the field and stopped naming the profiles would leave every picker offering every bot.
    (
        ("gateway/session_group_controls.py",),
        "'seatable_profiles': sorted(name for name in homes if name not in refused)",
    ),
    # The entry rule a create's repair writes against (ADR 0129): a profile name's own grammar, and
    # the home beside this profile's own that the Host will take. A Host that loosened either would
    # leave the plugin refusing a bot it could have seated.
    (("gateway/hosted_rooms_common.py",), "IDENTIFIER_RE = re.compile("),
    (
        ("gateway/session_hosted_members.py",),
        "if not target.is_absolute() or target != target.resolve():",
    ),
    # What a question answered on the run route becomes (`app/src/lib/clarify.ts`): the value the
    # route records as skipped, which the app sends for a blank answer since the route stores the
    # word "skip" as an answer, and the JSON list the only multi-select shape split back into picks.
    (("approval/clarify_gateway.py", "tools/clarify_gateway.py"), 'SKIPPED = "\\x00skipped"'),
    (("tools/clarify_tool.py",), "raw = parsed if isinstance(parsed, list) else [raw]"),
    (("hermes_cli/gateway_client.py",), "async def connect_gateway"),
    (("hermes_cli/gateway_runtime.py",), "def discover_gateway_endpoint"),
    (("hermes_cli/gateway_runtime.py",), "def attachable"),
    # Core's login id for one profile's login of a provider. `plugin/usage.py` hashes it when a
    # provider's snapshot carries no identity (OpenCode Go, Ollama Cloud). A move makes the route
    # answer null, and two bots on one account split into two tanks without any error.
    (("agent/account_usage_cache.py",), "def _login_id("),
)

# Hermes's own constants, read out of the checkout as they are: they are what the plugin's copies are
# compared against, so nothing here restates the sentence.
FOOTER_REL = "gateway/run_notifications.py"
NUDGE_REL = "agent/context_compressor.py"
NOTICE_REL = NOTICE_PATHS[0]
REPLAY_REL = "agent/context_compressor.py"
TODO_REL = "tools/todo_tool.py"
# The reload notice moved out of `conversation_compression.py` into the compaction package on
# main, and the compaction anchors moved on to `transcript_anchors.py`: the sentence is the same,
# its home is not.
RELOAD_PATHS = (
    "agent/compaction/transcript_anchors.py",
    "agent/compaction/conversation_compression_anchors.py",
    "agent/conversation_compression.py",
)
RELOAD_REL = RELOAD_PATHS[-1]
SUMMARY_REL = "agent/context_compressor.py"
MEDIA_REL = "gateway/session_api_media.py"
PLACEHOLDER_REL = "agent/session_persistence.py"

# Hermes has moved three of these modules once already, and a checkout on either side of the move has
# to answer: the completion notice is `agent/completion_notices/rendering.py` on main and
# `tools/process_registry_notifications.py` on the latest release, and the rules module is where the
# summary's own markers and the inline image's line live now, the older module still carrying them on
# a host that predates that move. Each key is a path the constants table still names — not
# necessarily where the module lives now — and each value is the group it is read from, newest home
# first. A constant is taken from the first path of the group that holds it, so neither side answers
# "not found" for a module that merely moved.
MOVED: Dict[str, Tuple[str, ...]] = {
    NOTICE_REL: NOTICE_PATHS,
    SUMMARY_REL: ("session_rules/summary_markers.py", "session_rules/turns.py", SUMMARY_REL),
    PLACEHOLDER_REL: ("session_rules/turns.py", PLACEHOLDER_REL),
    RELOAD_REL: RELOAD_PATHS,
}

CONSTANTS: Tuple[Tuple[str, str, str, str], ...] = (
    (FOOTER_REL, "INTERNAL_NOTIFICATION_FOOTER", "footer", "the machine-provenance footer"),
    (NUDGE_REL, "MAX_ITERATIONS_SUMMARY_REQUEST", "nudge", "the iteration nudge"),
    (NOTICE_REL, "_TRUNCATED_SUMMARY_NOTE", "note", "the truncation note"),
    (REPLAY_REL, "_INFLIGHT_TASK_REPLAY_HEADER", "replay", "the restatement's header"),
    (TODO_REL, "TODO_INJECTION_HEADER", "snapshot", "the preserved task list's header"),
    (RELOAD_REL, "_PRUNED_SKILL_RELOAD_NOTICE_HEADER", "reload", "the reload notice's header"),
    (SUMMARY_REL, "SUMMARY_PREFIX", "summary", "the compaction summary's opening"),
    (SUMMARY_REL, "LEGACY_SUMMARY_PREFIX", "legacySummary", "an older summary's opening"),
    (SUMMARY_REL, "_SUMMARY_END_MARKER", "summaryEnd", "the line every summary ends on"),
    (SUMMARY_REL, "_MERGED_SUMMARY_DELIMITER", "mergedDelimiter", "where a merged summary begins"),
    (SUMMARY_REL, "_MERGED_PRIOR_CONTEXT_HEADER", "prior", "a summary merged into a reply's opening"),
)

# The plugin's copies. Each is compared, character for character, with the value the checkout holds
# now; ``_canonical`` folds the two placeholder spellings where a sentence carries one.
COPIES: Tuple[Tuple[str, str, str], ...] = (
    ("WAKE_HEADER", "header", "the completion notice's first line"),
    ("WAKE_INTRO", "intro", "the completion notice's intro"),
    ("NOTIFICATION_FOOTER", "footer", "the machine-provenance footer"),
    ("BATCH_HEADER", "batch", "the batch header"),
    ("TRUNCATED_NOTE", "note", "the truncation note"),
    ("TRUNCATED_MARK", "mark", "the Status line's truncation mark"),
    ("ITERATION_NUDGE", "nudge", "the iteration nudge a child's transcript is recognized by"),
)

APP_SEAM_REL = "app/src/lib/compaction-seam.ts"
APP_ATTACHMENTS_REL = "app/src/lib/attachment-text.ts"

# `whole` is how much of the host's text the app's copy carries: the three headers word for word, the
# notice's body as the opening that tells it from a message quoting the header.
APP_COPIES: Tuple[Tuple[str, str, str, str, bool], ...] = (
    (APP_SEAM_REL, "REPLAY_HEADER", "replay", "the restatement's header", True),
    (APP_SEAM_REL, "TASK_SNAPSHOT_HEADER", "snapshot", "the preserved task list's header", True),
    (APP_SEAM_REL, "RELOAD_NOTICE_HEADER", "reload", "the reload notice's header", True),
    (APP_SEAM_REL, "RELOAD_NOTICE_BODY", "reloadBody", "the notice's own opening", False),
    (APP_SEAM_REL, "SUMMARY_HEADER", "summary", "the compaction summary's opening", False),
    (APP_SEAM_REL, "LEGACY_SUMMARY_HEADER", "legacySummary", "an older summary's opening", True),
    (APP_SEAM_REL, "SUMMARY_END", "summaryEnd", "the line every summary ends on", True),
    (APP_SEAM_REL, "PRIOR_CONTEXT_HEADER", "prior", "a summary merged into a reply's opening", True),
    (
        APP_SEAM_REL,
        "MERGED_SUMMARY_DELIMITER",
        "mergedDelimiter",
        "where a merged summary begins",
        True,
    ),
    (APP_ATTACHMENTS_REL, "IMAGE_PLACEHOLDER", "placeholder", "an inline image's line", True),
    (
        APP_ATTACHMENTS_REL,
        "IMAGE_ATTACHED_AT",
        "hintAt",
        "the line naming a photo's committed copy",
        False,
    ),
    (
        APP_ATTACHMENTS_REL,
        "IMAGE_ATTACHED",
        "hintRemote",
        "the line naming a photo's address",
        False,
    ),
)

# The plugin's own half of the names above: a rename here would leave the checks below passing while
# the plugin stopped reading what they guard. The first pair are the two homes the resolver names, so
# a rename or a drop fails here even while the file-path pins above still find their text.
PLUGIN_NAMES: Tuple[Tuple[str, str], ...] = (
    ("agent.subagents.registry", "the registry's home on Hermes main"),
    ("tools.delegate_tool_registry", "the registry's home on the latest release"),
    ("_active_subagents", "the live-subagent registry"),
    ("_run_statuses", "the run table the gate check reads"),
    ("interrupt_subagent", "core's per-child stop"),
)

# The checks whose value is a set rather than a sentence: the app's list, the host's, and the entry
# the app adds to the host's (a task item's `?` marker has no host status behind it).
SET_COPIES: Tuple[Tuple[str, str, str, str, Optional[str]], ...] = (
    (APP_SEAM_REL, "SNAPSHOT_MARKERS", "markers", "an item's status markers", "?"),
    (
        APP_ATTACHMENTS_REL,
        "SCREENSHOT_DETAILS",
        "details",
        "the details a placeholder may carry",
        None,
    ),
)

TOTAL = (
    len(ANCHORS)
    + len(CONSTANTS)
    + len(COPIES)
    + len(APP_COPIES)
    + len(SET_COPIES)
    + len(PLUGIN_NAMES)
)

_OPENING = re.compile(r"(?:[rRbBuUfF]{0,2})('''|\"\"\"|'|\")")
_SPACE = " \t\r\n\f\v"


def _skip_space(src: str, pos: int) -> int:
    """Past whitespace, a line continuation and ``#`` comments: what may sit between two literals."""
    while pos < len(src):
        if src[pos] in _SPACE:
            pos += 1
        elif src.startswith("\\\n", pos):
            pos += 2
        elif src[pos] == "#":
            nl = src.find("\n", pos)
            if nl < 0:
                return len(src)
            pos = nl + 1
        else:
            break
    return pos


def _read_string(src: str, pos: int) -> Optional[Tuple[str, int]]:
    """``(text, end)`` for the string literal opening at ``pos``, as written.

    Escapes are left as they stand and an f-string's ``{...}`` is kept verbatim, because every
    literal compared here is plain text and a count is compared as the placeholder it is.
    """
    match = _OPENING.match(src, pos)
    if not match:
        return None
    quote, end = match.group(1), match.end()
    while end < len(src):
        if src.startswith(quote, end):
            return src[match.end():end], end + len(quote)
        if src[end] == "\\":
            end += 2
            continue
        end += 1
    return None


def _joined(src: str, marker: str) -> Optional[str]:
    """The literal that starts with ``marker``, joined with the literals continuing it.

    Python spells a long sentence as adjacent literals; this is what makes such a sentence comparable
    as one string.
    """
    start = src.find(marker)
    if start < 0:
        return None
    parts: List[str] = []
    pos = start
    while True:
        piece = _read_string(src, pos)
        if piece is None:
            return "".join(parts) or None
        text, pos = piece
        parts.append(text)
        following = _skip_space(src, pos)
        if _read_string(src, following) is None:
            return "".join(parts)
        pos = following


def _constant(src: str, name: str) -> Optional[str]:
    """The text a module-level ``NAME = "..."`` carries, an implicit concatenation joined."""
    match = re.search(r"(?m)^" + re.escape(name) + r"\s*=\s*", src)
    if not match:
        return None
    pos, depth, parts = match.end(), 0, []
    while pos < len(src):
        pos = _skip_space(src, pos)
        if pos >= len(src):
            break
        if src[pos] == "(":
            depth += 1
            pos += 1
            continue
        if src[pos] == ")":
            if not depth:
                break
            depth -= 1
            pos += 1
            if not depth:
                break
            continue
        piece = _read_string(src, pos)
        if piece is None:
            break
        text, pos = piece
        parts.append(text)
        if not depth:
            # Outside a parens group the statement ends with the line: a literal on the next one
            # belongs to whatever comes next.
            line_end = src.find("\n", pos)
            following = pos
            while following < (len(src) if line_end < 0 else line_end) and src[following] in " \t":
                following += 1
            if following < (len(src) if line_end < 0 else line_end) and _read_string(src, following):
                pos = following
                continue
            break
    return "".join(parts) or None


def _ts_constant(src: str, name: str) -> Optional[str]:
    """The text an exported ``const NAME = "..."`` carries, wrapped below the ``=`` or not."""
    match = re.search(r"(?m)^export const " + re.escape(name) + r"\s*=\s*", src)
    if not match:
        return None
    pos = match.end()
    while pos < len(src) and src[pos] in _SPACE:
        pos += 1
    piece = _read_string(src, pos)
    return piece[0] if piece else None


def _ts_strings(src: str, name: str) -> Optional[List[str]]:
    """The strings an exported ``const NAME = ["a", "b"]`` holds."""
    match = re.search(r"(?m)^export const " + re.escape(name) + r"\s*=\s*\[", src)
    if not match:
        return None
    end = src.find("]", match.end())
    if end < 0:
        return None
    body, pos, out = src[match.end():end], 0, []
    while True:
        while pos < len(body) and body[pos] not in "\"'":
            pos += 1
        piece = _read_string(body, pos)
        if piece is None:
            return out or None
        text, pos = piece
        out.append(text)


def _todo_markers(src: str) -> Optional[List[str]]:
    """The bracket characters a task item's status is printed in, one per marker."""
    found = re.findall(r'"\w+": "\[([^\]])\]"', src)
    return found or None


def _screenshot_details(src: str) -> Optional[List[str]]:
    """The detail values an inline image's placeholder may carry, which ``_image_marker`` prints."""
    match = re.search(r"detail in \(([^)]*)\)", src)
    return re.findall(r'"(\w+)"', match.group(1)) if match else None


def _status_mark(src: str) -> Optional[str]:
    """The Status line's truncation suffix, which core appends inline rather than naming."""
    match = re.search(r'"(\s*\[TRUNCATED:[^"\n]*max_iterations[^"\n]*\])"', src)
    return match.group(1) if match else None


def _canonical(text: str) -> str:
    """The comparison form of a copy that carries a placeholder.

    The two sides name their interpolation differently (``{n}`` here, ``{len(messages)}`` there;
    ``{subagent_id}`` here, ``{deleg_id}`` there), so each side's braces fold to one token: what has
    to match is the sentence around them. Folded by shape rather than by the constant's name, so a
    rename can never silently drop the folding and compare raw against folded. Every other constant
    is compared exactly.
    """
    return re.sub(r"\{[^{}]*\}", "{placeholder}", text) if "{" in text else text


def _head(root: Path) -> str:
    """`` @ <short sha>`` when the checkout is a git clone, so a failing run names what it read."""
    try:
        done = subprocess.run(
            ["git", "-C", str(root), "rev-parse", "--short", "HEAD"],
            capture_output=True,
            text=True,
            timeout=15,
        )
    except (OSError, subprocess.SubprocessError):
        return ""
    rev = done.stdout.strip()
    return f" @ {rev}" if done.returncode == 0 and rev else ""


def main(argv: List[str]) -> int:
    if len(argv) != 3:
        print("usage: check-hermes-internals.py <hermes checkout> <plugin dir>", file=sys.stderr)
        return 2
    hermes, plugin = Path(argv[1]).resolve(), Path(argv[2]).resolve()

    text: Dict[Path, Optional[str]] = {}
    reported: set[Path] = set()
    failures: List[str] = []

    def read(path: Path) -> Optional[str]:
        if path not in text:
            try:
                text[path] = path.read_text(encoding="utf-8")
            except OSError:
                text[path] = None
        return text[path]

    def absent(rels: Tuple[str, ...]) -> bool:
        """True when none of ``rels`` reads; the group is named once, however many checks want it."""
        paths = [hermes / rel for rel in rels]
        if any(read(path) is not None for path in paths):
            return False
        if not any(path in reported for path in paths):
            reported.update(paths)
            failures.append(f"hermes:{' or '.join(rels)}: missing file")
        return True

    def derive_any(key: str, rels: Tuple[str, ...], reader, what: str) -> None:
        """A value read from the first of ``rels`` that carries it, and the file it came from.

        The same module is not always at the same path — Hermes moved the completion notice into
        `agent/completion_notices/rendering.py`, and the summary's markers and the inline image's
        line into `session_rules/turns.py` — so a value is looked for where it lives now and where it
        lived before, and the group is reported missing only when neither answers.
        """
        for rel in rels:
            source = read(hermes / rel)
            if source is None:
                continue
            value = reader(source)
            if value is not None:
                derived[key] = (value, rel)
                return
        if absent(rels):
            return  # already reported as a missing file
        failures.append(f"hermes:{' or '.join(rels)}: {what} not found")

    # The Hermes side: the internals, then the text.
    for rels, wanted in ANCHORS:
        if absent(rels):
            continue
        literals = (wanted,) if isinstance(wanted, str) else wanted
        sources = [read(hermes / rel) or "" for rel in rels]
        if not any(literal in src for literal in literals for src in sources):
            missing = " or ".join(repr(literal) for literal in literals)
            failures.append(f"hermes:{' or '.join(rels)}: missing {missing}")

    # A text constant, or the set of them a check compares (an item's status markers, a
    # placeholder's details).
    derived: Dict[str, Tuple[Union[str, List[str]], str]] = {}

    def _batch_header(src: str) -> Optional[str]:
        """The batch header, identified by its sentence rather than its first 13 characters: the
        module writes other ``[IMPORTANT:`` lines, and one arriving earlier must not rebind this
        comparison to the wrong one."""
        joined = _joined(src, '"[IMPORTANT: ')
        if joined is not None and "background processes completed" not in joined:
            return None
        return joined

    derive_any(
        "header",
        NOTICE_PATHS,
        lambda src: _joined(src, '"[ASYNC DELEGATION COMPLETE — '),
        "the completion notice's first line",
    )
    derive_any(
        "intro",
        NOTICE_PATHS,
        lambda src: _joined(src, '"A background subagent you dispatched earlier has finished.'),
        "the completion notice's intro",
    )
    derive_any("batch", NOTICE_PATHS, _batch_header, "the batch header")
    derive_any("mark", NOTICE_PATHS, _status_mark, "the Status line's truncation mark")
    for rel, name, key, what in CONSTANTS:
        derive_any(
            key,
            MOVED.get(rel, (rel,)),
            lambda src, name=name: _constant(src, name),
            what,
        )
    derive_any(
        "reloadBody",
        MOVED[RELOAD_REL],
        lambda src: _joined(src, '"The task list above crossed'),
        "the reload notice's own opening",
    )
    derive_any("markers", (TODO_REL,), _todo_markers, "the status markers an item prints")
    derive_any(
        "hintAt",
        (MEDIA_REL,),
        lambda src: _joined(src, "'[Image attached at: "),
        "the line naming a photo's committed copy",
    )
    derive_any(
        "hintRemote",
        (MEDIA_REL,),
        lambda src: _joined(src, "'[Image attached: "),
        "the line naming a photo's address",
    )
    derive_any(
        "placeholder",
        MOVED[PLACEHOLDER_REL],
        lambda src: _joined(src, '"[screenshot]"'),
        "the line an inline image leaves in a row",
    )
    derive_any(
        "details",
        MOVED[PLACEHOLDER_REL],
        _screenshot_details,
        "the details an inline image's placeholder may carry",
    )

    # The plugin side: the same names, and the same sentences.
    delegation = plugin / "delegation.py"
    src = read(delegation)
    if src is None:
        failures.append("plugin:delegation.py: missing file")
    else:
        for literal, what in PLUGIN_NAMES:
            if literal not in src:
                failures.append(f"plugin:delegation.py: missing {literal!r} ({what})")
        for constant, key, what in COPIES:
            value = _constant(src, constant)
            if value is None:
                failures.append(f"plugin:delegation.py: missing constant {constant} ({what})")
                continue
            if key not in derived:
                # Never a skip: a key that names no check is this script drifting from itself, and
                # a silently skipped comparison is the one failure it exists to catch.
                failures.append(
                    f"plugin:delegation.py: {constant} ({what}) compares against unknown check {key!r}"
                )
                continue
            expected, rel = derived[key]
            if _canonical(value) != _canonical(expected):
                failures.append(
                    f"plugin:delegation.py: {constant} ({what}) is not what hermes:{rel} writes — "
                    f"hermes {expected!r} plugin {value!r}"
                )

    def app_source(rel: str) -> Optional[str]:
        """The app file a copy is read from, reported once if it is missing."""
        source = read(plugin.parent / rel)
        if source is None:
            failures.append(f"app:{rel}: missing file")
        return source

    def app_pair(
        rel: str, source: str, constant: str, key: str, what: str
    ) -> Optional[Tuple[str, str, str]]:
        """The app's copy, the host's text and the file it came from: ``None`` once reported."""
        value = _ts_constant(source, constant)
        if value is None:
            failures.append(f"app:{rel}: missing constant {constant} ({what})")
            return None
        if key not in derived:
            failures.append(f"app:{rel}: {constant} ({what}) compares against unknown check {key!r}")
            return None
        expected, host_rel = derived[key]
        return value, expected, host_rel

    sources: Dict[str, Optional[str]] = {}
    for rel, constant, key, what, whole in APP_COPIES:
        if rel not in sources:
            sources[rel] = app_source(rel)
        source = sources[rel]
        if source is None:
            continue
        pair = app_pair(rel, source, constant, key, what)
        if not pair:
            continue
        value, expected, host_rel = pair
        held = _canonical(value) == _canonical(expected) if whole else (
            _canonical(expected).startswith(_canonical(value))
        )
        if not held:
            failures.append(
                f"app:{rel}: {constant} ({what}) "
                f"{'is not' if whole else 'does not open'} what hermes:{host_rel} writes — "
                f"hermes {expected!r} app {value!r}"
            )

    for rel, constant, key, what, own in SET_COPIES:
        if rel not in sources:
            sources[rel] = app_source(rel)
        source = sources[rel]
        if source is None:
            continue
        value = _ts_strings(source, constant)
        if value is None:
            failures.append(f"app:{rel}: missing {constant} ({what})")
            continue
        if key not in derived:
            failures.append(f"app:{rel}: {constant} ({what}) compares against unknown check {key!r}")
            continue
        expected, host_rel = derived[key]
        if sorted(value) != sorted(list(expected) + ([own] if own else [])):
            failures.append(
                f"app:{rel}: {constant} ({what}) is not what hermes:{host_rel} prints — "
                f"hermes {sorted(expected)!r} app {sorted(value)!r}"
            )

    if failures:
        print("\n".join(failures))
        print(f"hermes-internals: {len(failures)} findings")
        return 1
    print(f"hermes-internals: {TOTAL} checks hold against {hermes}{_head(hermes)}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
