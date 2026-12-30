"""The fixed prompts, each with its own fixed assertions.

Ten prompts, chosen by what a canvas build has to get right rather than by count: seven first
builds (a page from nothing, plus data-query, generated-library, form/link and guide-only fallback
cases) and three follow-up tweaks (a change to a page the first build left). Each
prompt's assertions are the bench's own: scripts the step 3 runner runs in the harness page, in the
page's own context, that pass by finishing and fail with the words they throw. They ask for what the
prompt asked for — the parts it named, the chart it wanted, the data bridge every canvas page reads
through — so a build that answered the request passes them and one that didn't is graded as not
having.

A prompt's text and its assertions are the fixture: changing either moves the set's digest, and a
run on another set is refused as incomparable with the baseline rather than read as a regression.

The runner's own tests are ``python3 -m unittest plugin.tests.test_canvas_checks -v``; this module
is the bench's fixture set, and its rules are checked by ``python3 -m bench.canvas --self-check``.
"""

from __future__ import annotations

import hashlib
import json
import os
import shutil
import subprocess
import tempfile
from dataclasses import dataclass
from typing import Any, Dict, List, Optional, Sequence, Tuple


@dataclass(frozen=True)
class Assertion:
    """One fixed check of a published page: a name, and the script the runner runs for it."""

    name: str
    script: str


@dataclass(frozen=True)
class Prompt:
    """One fixed request: what is asked, and what the page it publishes must answer."""

    name: str
    kind: str  # "first" — a canvas from nothing; "tweak" — a change to the prompt it follows
    text: str
    on: Optional[str]  # the prompt whose canvas this one changes; None for a first build
    assertions: Tuple[Assertion, ...]


# The page's own context the assertions run in: the harness draws the document in an iframe under
# the app's own sandbox and appends these scripts to it, so ``document`` is the page's and
# ``window.canvas.data`` is the bridge the app answers a page's reads through — here, from the
# read-only snapshot the check was handed.

_NAMES = """var words = (document.body.innerText || '').toLowerCase();
var named = function (want) { return words.indexOf(want) !== -1 };
if (!(['yesterday', 'today', 'blockers']).every(named)) {
  throw new Error('the page names no ' + ['yesterday', 'today', 'blockers'].filter(function (w) {
    return !named(w);
  }).join(', '));
}"""

_BRIDGE = """return window.canvas.data.list('standups').then(function (rows) {
  if (!Array.isArray(rows)) { throw new Error('the data bridge answered no list'); }
});"""

_ADDS = """var control = document.querySelector('button, input, select, textarea');
if (!control) { throw new Error('the page has no way to add a standup'); }"""

_FILTER = """var control = document.querySelector('input, select');
if (!control) { throw new Error('the page has no filter control'); }"""

_ABOVE = """var control = document.querySelector('input, select');
var list = document.querySelector('ul, ol, table, [class*="list"]');
if (!control || !list) { throw new Error('the page has no filter above a list'); }
if (!(control.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING)) {
  throw new Error('the filter does not stand above the list');
}"""

_CHART = """var chart = document.querySelector('canvas');
if (!chart) { throw new Error('the page draws no chart'); }
if (!chart.width) { throw new Error('the chart canvas has no width, so it never drew'); }"""

_STATS = """var words = (document.body.innerText || '').toLowerCase();
var named = function (want) { return words.indexOf(want) !== -1 };
if (!(['pages', 'minutes', 'streak']).every(named)) {
  throw new Error('the page names no ' + ['pages', 'minutes', 'streak'].filter(function (w) {
    return !named(w);
  }).join(', '));
}"""

# The reading log's own collection: the dashboard's page reads it, so its assertion names it.
_BRIDGE_READING = """return window.canvas.data.list('sessions').then(function (rows) {
  if (!Array.isArray(rows)) { throw new Error('the data bridge answered no list'); }
});"""

# The page's own scripts, to check which data calls it actually makes. The harness appends the
# running assertion as a script of the page, so the runner's own script is filtered out by the
# settle call it carries; otherwise every scan would read the assertion's own literals.
_SCRIPTS = """var text = Array.prototype.filter.call(document.scripts, function (s) {
  return (s.textContent || '').indexOf('__canvasCheck.settle') === -1;
}).map(function (s) { return s.textContent || ''; }).join('\\n');"""

_QUERY_AND_LISTEN = _SCRIPTS + """
if (text.indexOf('canvas.data.query') === -1) {
  throw new Error('the page does not query through canvas.data.query');
}
if (text.indexOf('canvas.data.onChange') === -1) {
  throw new Error('the page does not listen through canvas.data.onChange');
}"""

_USES_PUT = _SCRIPTS + """
if (text.indexOf('canvas.data.put') === -1) {
  throw new Error('the page does not write through canvas.data.put');
}
if (text.indexOf('canvas.data.list') === -1) {
  throw new Error('the page does not read through canvas.data.list');
}"""

_GOAL = """var words = (document.body.innerText || '').toLowerCase();
if (words.indexOf('12') === -1 || words.indexOf('goal') === -1) {
  throw new Error('the page no longer names the weekly 12-page goal');
}"""

_FORM = """var form = document.querySelector('form');
if (!form) { throw new Error('the page has no submit form'); }
var control = form.querySelector('button[type=submit], input[type=submit], button:not([type])');
if (!control) { throw new Error('the form has no submit control'); }"""

_EXTERNAL_LINK = """var link = document.querySelector('a[href^="http://"], a[href^="https://"]');
if (!link) { throw new Error('the page has no http(s) link'); }"""

_BRIDGE_NOTES = """return window.canvas.data.list('notes').then(function (rows) {
  if (!Array.isArray(rows)) { throw new Error('the data bridge answered no list'); }
});"""

_BRIDGE_COUNTER = """return window.canvas.data.list('counter').then(function (rows) {
  if (!Array.isArray(rows)) { throw new Error('the data bridge answered no list'); }
});"""

_MAP_LIBRARY = """if (typeof window.L === 'undefined') {
  throw new Error('the page did not load the built-in leaflet library');
}"""

_MAP_AREA = """var map = document.querySelector('.leaflet-container');
if (!map) { throw new Error('the page draws no map area'); }"""

_PLACES = """var words = (document.body.innerText || '').toLowerCase();
if (words.indexOf('caf') === -1) {
  throw new Error('the page names no cafés');
}"""

_BRIDGE_TASKS = """return window.canvas.data.list('tasks').then(function (rows) {
  if (!Array.isArray(rows)) { throw new Error('the data bridge answered no list'); }
});"""

_BOOK_FIELDS = """var fields = document.querySelectorAll('input:not([type="button"]):not([type="submit"]), textarea, select');
if (fields.length < 2) { throw new Error('the page has fewer than two form fields'); }"""

_BOOK_ADD = """var controls = Array.prototype.slice.call(document.querySelectorAll('button, input[type="submit"], input[type="button"]'));
var named = controls.filter(function (control) {
  return /add/i.test(control.textContent || control.value || '');
});
if (!named.length) { throw new Error('the page has no Add button'); }"""

_BRIDGE_BOOKS = """return window.canvas.data.list('books').then(function (rows) {
  if (!Array.isArray(rows)) { throw new Error('the data bridge answered no list'); }
});"""

PROMPTS: Tuple[Prompt, ...] = (
    Prompt(
        name="standup",
        kind="first",
        text=(
            "Build a standup tracker for my team: three columns — yesterday, today and "
            "blockers — one card per teammate, and a way to add a standup at the foot."
        ),
        on=None,
        assertions=(
            Assertion("the page names the three standup parts", _NAMES),
            Assertion("the page's data bridge answers a read", _BRIDGE),
            Assertion("the page has a way to add a standup", _ADDS),
        ),
    ),
    Prompt(
        name="standup-filter",
        kind="tweak",
        text="Add a filter row above the list so I can show one teammate at a time.",
        on="standup",
        assertions=(
            Assertion("a filter control stands on the page", _FILTER),
            Assertion("the filter stands above the list", _ABOVE),
            Assertion("the page still reads its data", _BRIDGE),
        ),
    ),
    Prompt(
        name="dashboard",
        kind="first",
        text=(
            "A reading dashboard for me: three stat cards — pages this week, minutes today and "
            "current streak — over a bar chart of the last seven days' minutes, all reading my "
            "reading-log data."
        ),
        on=None,
        assertions=(
            Assertion("the page draws a chart", _CHART),
            Assertion("the page names the three stats", _STATS),
            Assertion("the page's data bridge answers a read", _BRIDGE_READING),
        ),
    ),
    Prompt(
        name="dashboard-streak",
        kind="tweak",
        text="Highlight today's bar in the chart and put the streak card first.",
        on="dashboard",
        assertions=(
            Assertion("the chart is still drawn", _CHART),
            Assertion("the page still names its stats", _STATS),
            Assertion("the page's data bridge answers a read", _BRIDGE_READING),
        ),
    ),
    Prompt(
        name="tasks",
        kind="first",
        text=(
            "A task board over my task collection: a status filter above the list, "
            "refreshing with canvas.data.onChange when tasks change, and filtering with "
            "canvas.data.query when the bot is reachable, falling back to reading the "
            "collection locally."
        ),
        on=None,
        assertions=(
            Assertion("a filter control stands on the page", _FILTER),
            Assertion("the filter stands above the list", _ABOVE),
            Assertion("the page queries and listens through canvas.data", _QUERY_AND_LISTEN),
            Assertion("the page's data bridge answers a read", _BRIDGE_TASKS),
        ),
    ),
    Prompt(
        name="cafe-map",
        kind="first",
        text=(
            "A café map of my saved places using the built-in map library (leaflet), "
            "with the places listed beside the map."
        ),
        on=None,
        assertions=(
            Assertion("the page loads the built-in leaflet library", _MAP_LIBRARY),
            Assertion("the page draws a map area", _MAP_AREA),
            Assertion("the page names its cafés", _PLACES),
        ),
    ),
    Prompt(
        name="reading-goal",
        kind="first",
        text=(
            "A reading tracker with a weekly goal of 12 pages: show the goal, three stat "
            "cards — pages this week, minutes today and current streak — over a bar chart "
            "of the last seven days' minutes, and a form to log a reading session. Save "
            "the 12-page goal in canvas memory for later builds."
        ),
        on=None,
        assertions=(
            Assertion("the page names the weekly 12-page goal", _GOAL),
            Assertion("the page names the three stats", _STATS),
            Assertion("the page has a form with a submit control", _FORM),
            Assertion("the page's data bridge answers a read", _BRIDGE_READING),
        ),
    ),
    Prompt(
        name="reading-goal-chart",
        kind="tweak",
        text="Add a seven-day bar chart below the stats.",
        on="reading-goal",
        assertions=(
            Assertion("the page still names the weekly 12-page goal", _GOAL),
            Assertion("the chart is drawn", _CHART),
            Assertion("the page still names its stats", _STATS),
            Assertion("the page's data bridge answers a read", _BRIDGE_READING),
        ),
    ),
    Prompt(
        name="notes-form",
        kind="first",
        text=(
            "A quick note catcher: a submit form that saves notes to the notes collection, "
            "and an http(s) link to https://example.com for help."
        ),
        on=None,
        assertions=(
            Assertion("the page has a submit form", _FORM),
            Assertion("the page has an http(s) link", _EXTERNAL_LINK),
            Assertion("the page's data bridge answers a read", _BRIDGE_NOTES),
        ),
    ),
    Prompt(
        name="guide-only",
        kind="first",
        text=(
            "A simple counter page that remembers its count in the counter collection. "
            "Work from the canvas guide alone and do not load any skills."
        ),
        on=None,
        assertions=(
            Assertion("the page has a control to count with", _ADDS),
            Assertion("the page reads and writes through canvas.data", _USES_PUT),
            Assertion("the page's data bridge answers a read", _BRIDGE_COUNTER),
        ),
    ),
    Prompt(
        name="reading-list",
        kind="first",
        text=(
            "Make a canvas page for my reading list: a small form at the top with a book title "
            "and author and an Add button, a list of the books I have added below it, and a "
            "short message when the list is empty. Save each book with `canvas.data` under the "
            "`books` collection so the list is still there when I come back. Keep it plain and "
            "functional — skip visual polish and design skills."
        ),
        on=None,
        assertions=(
            Assertion("the page has a title and author field", _BOOK_FIELDS),
            Assertion("the page has an Add button", _BOOK_ADD),
            Assertion("the page's data bridge answers a read", _BRIDGE_BOOKS),
        ),
    ),
)

BY_NAME: Dict[str, Prompt] = {prompt.name: prompt for prompt in PROMPTS}


def load(only: Optional[Sequence[str]] = None) -> Tuple[Prompt, ...]:
    """The prompts this run asks for, in the set's own order; a subset says which it left out."""
    if not only:
        return PROMPTS
    named = set(only)
    unknown = sorted(named - set(BY_NAME))
    if unknown:
        raise ValueError(
            f"no prompt{'s' if len(unknown) > 1 else ''} named {', '.join(unknown)}: "
            f"the set holds {', '.join(BY_NAME)}"
        )
    return tuple(prompt for prompt in PROMPTS if prompt.name in named)


def stated(prompt: Prompt) -> Dict[str, Any]:
    """One prompt as the record and the digest read it."""
    return {
        "name": prompt.name,
        "kind": prompt.kind,
        "on": prompt.on,
        "text": prompt.text,
        "assertions": [
            {"name": one.name, "script": one.script} for one in prompt.assertions
        ],
    }


def digest(prompts: Sequence[Prompt] = PROMPTS) -> str:
    """The set's own hash: the bytes a run was taken on, as the fixtures' hash is for dictation."""
    canon = json.dumps([stated(prompt) for prompt in prompts], sort_keys=True)
    return hashlib.sha256(canon.encode()).hexdigest()


def _script_problem(prompt: str, name: str, script: str) -> Optional[str]:
    """Why an assertion's script doesn't parse, or None where it does.

    A script is the page's own code, run by the harness's runner as the body of the function it
    wraps it in: one that doesn't parse is answered as unfinished on every host, which would read
    as a page that never finished rather than as the fixture's own typo. The parse is Node's own
    (``node --check``), the toolchain the repository already holds; a host with no Node says it
    couldn't read the scripts rather than pretending it did.
    """
    node = shutil.which("node")
    if node is None:
        return None
    with tempfile.NamedTemporaryFile(
        "w", suffix=".js", delete=False, encoding="utf-8"
    ) as handle:
        handle.write(f"(function(){{\n{script}\n}})")
        path = handle.name
    try:
        said = subprocess.run(
            [node, "--check", path], capture_output=True, text=True, timeout=30
        )
    except (OSError, subprocess.SubprocessError):
        return None
    finally:
        os.unlink(path)
    if said.returncode == 0:
        return None
    words = (said.stderr or said.stdout or "").strip().splitlines()
    return f"{prompt}: {name} does not parse: {words[0] if words else 'node refused it'}"


def problems(prompts: Sequence[Prompt]) -> List[str]:
    """The set as the bench's rules describe it, and every assertion as a script that parses."""
    found: List[str] = []
    if not prompts:
        found.append("the prompt set is empty")
    seen = set()
    for prompt in prompts:
        if prompt.name in seen:
            found.append(f"{prompt.name}: named twice")
        seen.add(prompt.name)
        if prompt.kind not in ("first", "tweak"):
            found.append(f"{prompt.name}: kind {prompt.kind!r} is neither first nor tweak")
        if prompt.kind == "tweak":
            if prompt.on is None:
                found.append(f"{prompt.name}: a tweak names no prompt it follows")
            elif prompt.on not in BY_NAME:
                found.append(f"{prompt.name}: follows {prompt.on!r}, which the set does not hold")
        elif prompt.on is not None:
            found.append(f"{prompt.name}: a first build follows nothing, and this one names {prompt.on!r}")
        if not prompt.assertions:
            found.append(f"{prompt.name}: holds no assertions")
        names = set()
        for one in prompt.assertions:
            if one.name in names:
                found.append(f"{prompt.name}: two assertions named {one.name!r}")
            names.add(one.name)
            if not one.script.strip():
                found.append(f"{prompt.name}: {one.name} is an empty script")
            # The harness appends the running assertion itself as a script of the page, so a scan
            # over document.scripts without filtering the runner reads its own literals; and
            # body.textContent includes that script's code. Such a check passes on a blank page.
            if "document.body.textContent" in one.script:
                found.append(
                    f"{prompt.name}: {one.name} reads body.textContent, which includes the "
                    "assertion script; read document.body.innerText instead"
                )
            if "document.scripts" in one.script and "__canvasCheck.settle" not in one.script:
                found.append(
                    f"{prompt.name}: {one.name} scans document.scripts without filtering the "
                    "runner script that carries __canvasCheck.settle"
                )
            wrong = _script_problem(prompt.name, one.name, one.script)
            if wrong:
                found.append(wrong)
    # A tweak runs on the canvas its own prompt left, so the one it follows has to be in the set —
    # a run of a tweak alone has no canvas to change.
    for prompt in prompts:
        if prompt.kind == "tweak" and prompt.on and prompt.on not in {
            one.name for one in prompts
        }:
            found.append(
                f"{prompt.name}: follows {prompt.on!r}, which this run does not ask for"
            )
    return found
