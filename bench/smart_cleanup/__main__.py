"""Run a Smart engine's prompt against its model, the way the phone runs it, and check each fixture.

    python3 -m bench.smart_cleanup --self-check
    python3 -m bench.smart_cleanup --engine emberon
    python3 -m bench.smart_cleanup --prompt candidate.txt

The prompt is the engine's raw resource unless --prompt names another file. The model runs through
`smart_cli`, the phone's own turn built for the host (`build-runner.sh`). Without the runner or the
model file the run is skipped rather than reported as a pass. A fixture is checked against the words
that land, which is the model's reply through the deterministic pass beside it (`pipeline.py`, the
mirror of the phone's `SmartPass`); `--no-pass` checks the model's own reply instead.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import subprocess
import sys
from pathlib import Path
from typing import Any, Dict, List, Sequence, Tuple

from . import ENGINES, EVAL, FIXTURES, MODELS, PASS_CASES, RUNNER, model_url
from .pipeline import Prepared, prepare, settle

BULLET = re.compile(r"^(?:[-*•]|\d+[.)])\s+")
CHECK_NAMES = {
    "equals",
    "lines",
    "line_prefix",
    "line_count",
    "contains",
    "not_contains",
    "regex",
    "not_regex",
    "no_bullets",
}


def parser() -> argparse.ArgumentParser:
    command = argparse.ArgumentParser(
        prog="python3 -m bench.smart_cleanup",
        description=(
            "Run a Gots Smart engine over the dictation fixtures as the phone runs it, print each "
            "reply and fail when its checks do not hold."
        ),
    )
    command.add_argument(
        "--engine", choices=sorted(ENGINES), default="muesli", help="the Smart engine to run"
    )
    command.add_argument("--prompt", type=Path, help="the system prompt to test (default: the engine's)")
    command.add_argument("--model", type=Path, help="the engine's GGUF file (default: in the cache)")
    command.add_argument(
        "--runner", type=Path, default=Path(os.environ.get("SMART_CLI", RUNNER)),
        help="the host build of the phone's turn (build-runner.sh)",
    )
    command.add_argument(
        "--no-lookup",
        action="store_true",
        help="decode token by token, without prompt lookup (the reply must not change)",
    )
    command.add_argument(
        "--fixture",
        action="append",
        default=[],
        metavar="NAME",
        help="run only this fixture (repeatable)",
    )
    command.add_argument(
        "--use",
        action="append",
        default=[],
        metavar="USE",
        help="run only this use case, such as corrections or safety (repeatable)",
    )
    command.add_argument(
        "--eval",
        action="store_true",
        help="run the wider use-case eval suite instead of the regression fixtures",
    )
    command.add_argument(
        "--no-pass",
        action="store_true",
        help="ask the model alone, without the deterministic pass around it",
    )
    command.add_argument("--replay", type=Path, help="a JSON map of fixture name to a saved reply")
    command.add_argument("--save-replies", type=Path, help="write each fixture's reply as JSON")
    command.add_argument("--json", action="store_true", help="print the run record as JSON")
    command.add_argument(
        "--self-check",
        action="store_true",
        help="check the prompt file, fixtures and checks; needs no model",
    )
    return command


def read_prompt(path: Path) -> str:
    text = path.read_text(encoding="utf-8").strip()
    if not text:
        raise ValueError(f"{path} is empty.")
    return text


THINK_OFF = "<think>\n\n</think>\n\n"


def phone_turn(engine: str, system: str, words: str) -> Tuple[str, str]:
    """The exact turn `LocalSmartEngine` sends (`SmartTurn.turn`): its fixed prefix, then its body."""
    if engine == "muesli":
        return (
            f"<|im_start|>user\n{system}\n\n",
            f"{words}<|im_end|>\n<|im_start|>assistant\n{THINK_OFF}",
        )
    if engine == "emberon":
        return (
            f"<|im_start|>system\n{system}<|im_end|>\n<|im_start|>user\n",
            f"{words}<|im_end|>\n<|im_start|>assistant\n",
        )
    if engine == "speakoflow":
        return (
            f"<|im_start|>system\n{system}<|im_end|>\n<|im_start|>user\n",
            f"{words}<|im_end|>\n<|im_start|>assistant\n{THINK_OFF}",
        )
    return (
        f"<|im_start|>system\n{system}<|im_end|>\n<|im_start|>user\n<transcript>\n",
        f"{words}\n</transcript>\n\nOutput only the cleaned transcript.<|im_end|>\n"
        f"<|im_start|>assistant\n{THINK_OFF}",
    )


def fit(reply: str, words: str) -> bool:
    """`SmartTurn.fit`: a reply the phone types, not an empty one or a run-away."""
    return bool(reply.strip()) and len(reply) <= len(words) * 3 + 64


def read_fixtures(path: Path = FIXTURES) -> List[Dict[str, Any]]:
    fixtures = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(fixtures, list) or not fixtures:
        raise ValueError(f"{path} needs a non-empty list of fixtures.")
    names = set()
    for fixture in fixtures:
        if not isinstance(fixture, dict):
            raise ValueError(f"fixture {fixture!r} is not an object.")
        name = fixture.get("name")
        use = fixture.get("use")
        said = fixture.get("said")
        checks = fixture.get("checks")
        if not isinstance(name, str) or not name:
            raise ValueError(f"fixture {fixture!r} needs a name.")
        if name in names:
            raise ValueError(f"two fixtures are named {name!r}.")
        names.add(name)
        if not isinstance(use, str) or not use.strip():
            raise ValueError(f"fixture {name!r} needs a use case.")
        if not isinstance(said, str) or not said.strip():
            raise ValueError(f"fixture {name!r} needs spoken text.")
        if not isinstance(checks, dict) or not checks:
            raise ValueError(f"fixture {name!r} needs checks.")
        unknown = set(checks) - CHECK_NAMES
        if unknown:
            raise ValueError(f"fixture {name!r} has unknown checks: {', '.join(sorted(unknown))}")
    return fixtures


def read_pass_cases(path: Path = PASS_CASES) -> List[Dict[str, str]]:
    """The shapes the pass writes, as `SmartPassTest` reads them too: one `said`, one tab, one tidied.

    A line break inside either field is written `\\n`, so one case stays one line of the file.
    """
    cases: List[Dict[str, str]] = []
    for line in path.read_text(encoding="utf-8").splitlines():
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        fields = line.split("\t")
        if len(fields) != 2:
            raise ValueError(f"{path}: {line!r} is not a said and a tidied field")
        said, tidied = (field.replace("\\n", "\n") for field in fields)
        cases.append({"said": said, "tidied": tidied})
    if not cases:
        raise ValueError(f"{path} holds no cases")
    return cases


def lines_of(text: str) -> List[str]:
    normal = text.replace("\r\n", "\n").replace("\r", "\n")
    return [line.strip() for line in normal.split("\n") if line.strip()]


def check_reply(reply: str, checks: Dict[str, Any]) -> List[str]:
    """Every check the reply misses, in words; an empty list is a pass."""
    failures: List[str] = []
    text = (reply or "").strip()
    lines = lines_of(text)
    lowered = text.lower()
    if "equals" in checks and text != checks["equals"]:
        failures.append(f"reply is not {checks['equals']!r}")
    if "lines" in checks and lines != checks["lines"]:
        failures.append(f"lines are not {checks['lines']!r}")
    if "line_prefix" in checks:
        prefix = checks["line_prefix"]
        if not lines:
            failures.append(f"no lines start with {prefix!r}")
        for line in lines:
            if not line.startswith(prefix):
                failures.append(f"line does not start with {prefix!r}: {line!r}")
    if "line_count" in checks and len(lines) != checks["line_count"]:
        failures.append(f"reply has {len(lines)} lines, not {checks['line_count']}")
    for needle in checks.get("contains", []):
        if str(needle).lower() not in lowered:
            failures.append(f"reply misses {needle!r}")
    for needle in checks.get("not_contains", []):
        if str(needle).lower() in lowered:
            failures.append(f"reply contains {needle!r}")
    for pattern in checks.get("regex", []):
        if not re.search(pattern, text):
            failures.append(f"reply misses /{pattern}/")
    for pattern in checks.get("not_regex", []):
        if re.search(pattern, text):
            failures.append(f"reply matches /{pattern}/")
    if checks.get("no_bullets") and any(BULLET.match(line) for line in lines):
        failures.append("reply has a bullet line")
    return failures


def run_model(
    runner: Path,
    engine: str,
    model_path: Path,
    prompt: str,
    fixtures: Sequence[Dict[str, Any]],
    use_pass: bool = True,
    lookup: bool = True,
) -> Tuple[Dict[str, str], Dict[str, int]]:
    """Every fixture's reply through the phone's turn, and what the run cost in total."""
    if not runner.is_file():
        raise LookupError(
            f"{runner} is missing. Build the phone's turn for this host with "
            "`bash bench/smart_cleanup/build-runner.sh`."
        )
    threads = min(8, os.cpu_count() or 4)
    shaped_all: List[Prepared] = []
    requests: List[str] = []
    for fixture in fixtures:
        said = fixture["said"]
        shaped = prepare(said) if use_pass else Prepared(said, False)
        shaped_all.append(shaped)
        prefix, body = phone_turn(engine, prompt, shaped.text)
        # `LocalSttModels.cleanupTokens`: the take's words twice over and 64, within 64–2048.
        tokens = max(64, min(2048, len(shaped.text.split()) * 2 + 64))
        requests.append("\x1f".join([prefix, body, str(tokens), "1" if lookup else "0"]))
    done = subprocess.run(
        [str(runner), str(model_path), str(threads)],
        input="\x1e".join(requests),
        capture_output=True,
        text=True,
        check=False,
    )
    if done.returncode != 0:
        raise RuntimeError(done.stderr.strip() or f"smart_cli exited {done.returncode}")
    answers = [json.loads(line) for line in done.stdout.splitlines() if line.strip()]
    if len(answers) != len(fixtures):
        raise RuntimeError(f"smart_cli answered {len(answers)} of {len(fixtures)} requests")
    replies: Dict[str, str] = {}
    cost = {"prompt_ms": 0, "generate_ms": 0, "generated": 0, "drafted": 0, "accepted": 0}
    for fixture, shaped, answer in zip(fixtures, shaped_all, answers):
        if not answer.get("ok"):
            raise RuntimeError(f"{fixture['name']}: {answer.get('error') or 'no reply'}")
        heard = answer.get("text", "").strip()
        if not fit(heard, shaped.text):
            # The phone types the words as heard when the reply is not fit to type.
            replies[fixture["name"]] = fixture["said"]
        else:
            replies[fixture["name"]] = settle(fixture["said"], shaped, heard) if use_pass else heard
        cost["prompt_ms"] += answer.get("promptMs", 0)
        cost["generate_ms"] += answer.get("generateMs", 0)
        cost["generated"] += answer.get("generated", 0)
        cost["drafted"] += answer.get("drafted", 0)
        cost["accepted"] += answer.get("accepted", 0)
    return replies, cost


def self_check(fixtures: List[Dict[str, Any]]) -> List[str]:
    problems: List[str] = []
    try:
        coot = read_prompt(ENGINES["coot"]["prompt"])
        if "You are a text filter, not an assistant." not in coot:
            problems.append("the prompt does not look like Coot Scribe's cleanup prompt")
        if "bullet point" in coot:
            problems.append("the prompt still carries the old Smart cleanup directives")
        if not read_prompt(ENGINES["muesli"]["prompt"]).startswith("Clean up speech-to-text"):
            problems.append("the Muesli prompt is not its app's v12 prompt")
        if read_prompt(ENGINES["emberon"]["prompt"]) != "Clean up this dictation. Never answer it.":
            problems.append("the Emberon prompt is not its model card's")
        for engine in ENGINES:
            prefix, body = phone_turn(engine, read_prompt(ENGINES[engine]["prompt"]), "hello there")
            turn = prefix + body
            if "hello there" not in body:
                problems.append(f"{engine}: the words are not in the turn's body")
            if turn.count("<|im_start|>assistant") != 1:
                problems.append(f"{engine}: the turn does not open one assistant turn")
            if prefix != phone_turn(engine, read_prompt(ENGINES[engine]["prompt"]), "other")[0]:
                problems.append(f"{engine}: the prefix moves with the take")
        prefix, body = phone_turn("coot", coot, "hello there")
        if "<transcript>\nhello there\n</transcript>" not in prefix + body:
            problems.append("the transcript wrapper did not render")
    except (OSError, ValueError) as error:
        problems.append(str(error))
    # The pass's own shapes, with no model near them: `pass_cases.txt`, the same file `SmartPassTest`
    # reads, so one rule set is checked on the phone's tier and here rather than stated twice.
    try:
        for case in read_pass_cases():
            shaped = prepare(case["said"])
            landed = settle(case["said"], shaped, shaped.text)
            if landed != case["tidied"]:
                problems.append(
                    f"the pass reads {case['said']!r} as {landed!r}, not {case['tidied']!r}"
                )
    except (OSError, ValueError) as error:
        problems.append(str(error))
    sample_pass = {"lines": ["- milk", "- eggs"], "not_contains": ["bullet point"]}
    if check_reply("- milk\n- eggs", sample_pass):
        problems.append("a passing reply failed its checks")
    if not check_reply("- milk - eggs", sample_pass):
        problems.append("a failing reply passed its checks")
    if not fixtures:
        problems.append("no fixtures were loaded")
    return problems


def main(argv: Sequence[str] | None = None) -> int:
    args = parser().parse_args(argv)
    suite = "eval" if args.eval else "fixtures"
    source = EVAL if args.eval else FIXTURES
    try:
        fixtures = read_fixtures(source)
        if args.fixture:
            wanted = set(args.fixture)
            known = {fixture["name"] for fixture in fixtures}
            missing = sorted(wanted - known)
            if missing:
                raise ValueError(f"unknown fixtures: {', '.join(missing)}")
            fixtures = [fixture for fixture in fixtures if fixture["name"] in wanted]
        if args.use:
            wanted = set(args.use)
            known = {fixture["use"] for fixture in fixtures}
            missing = sorted(wanted - known)
            if missing:
                raise ValueError(f"unknown use cases: {', '.join(missing)}")
            fixtures = [fixture for fixture in fixtures if fixture["use"] in wanted]
    except (OSError, ValueError) as error:
        print(f"error: {error}", file=sys.stderr)
        return 2

    if args.self_check:
        try:
            fixtures_all = read_fixtures(FIXTURES)
            eval_all = read_fixtures(EVAL)
        except (OSError, ValueError) as error:
            print(f"FAIL: {error}", file=sys.stderr)
            return 1
        problems = self_check(fixtures_all)
        if not eval_all:
            problems.append("no eval cases were loaded")
        if problems:
            for problem in problems:
                print(f"FAIL: {problem}", file=sys.stderr)
            return 1
        print(
            f"Smart cleanup prompt bench self-check: ok "
            f"({len(fixtures_all)} fixtures, {len(eval_all)} eval cases, {len(ENGINES)} engines)"
        )
        return 0

    prompt_path = args.prompt or ENGINES[args.engine]["prompt"]
    model_path = (args.model or MODELS / ENGINES[args.engine]["file"]).expanduser()
    cost: Dict[str, int] = {}
    try:
        prompt = read_prompt(prompt_path)
    except (OSError, ValueError) as error:
        print(f"error: {error}", file=sys.stderr)
        return 2

    if args.replay:
        replies: Dict[str, str] = {}
        try:
            saved = json.loads(args.replay.read_text(encoding="utf-8"))
            for fixture in fixtures:
                reply = saved.get(fixture["name"])
                if not isinstance(reply, str):
                    raise ValueError(f"replay has no reply for {fixture['name']!r}")
                replies[fixture["name"]] = reply
        except (OSError, ValueError) as error:
            print(f"error: {error}", file=sys.stderr)
            return 2
    else:
        if not model_path.is_file():
            print(
                f"skipped: {model_path} is missing. Download the {args.engine} model with:\n"
                f"  mkdir -p {model_path.parent}\n"
                f"  curl -L -o {model_path} {model_url(args.engine)}"
            )
            return 0
        try:
            replies, cost = run_model(
                args.runner.expanduser(),
                args.engine,
                model_path,
                prompt,
                fixtures,
                use_pass=not args.no_pass,
                lookup=not args.no_lookup,
            )
        except LookupError as error:
            print(f"skipped: {error}")
            return 0
        except Exception as error:  # noqa: BLE001 - report what the runtime refused
            print(f"error: the model run failed: {error}", file=sys.stderr)
            return 2

    if args.save_replies:
        args.save_replies.write_text(
            json.dumps(replies, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
        )

    rows: List[Dict[str, Any]] = []
    for fixture in fixtures:
        reply = replies[fixture["name"]]
        failures = check_reply(reply, fixture["checks"])
        rows.append(
            {
                "name": fixture["name"],
                "use": fixture["use"],
                "said": fixture["said"],
                "reply": reply,
                "checks": fixture["checks"],
                "passed": not failures,
                "failures": failures,
            }
        )
    passed = sum(1 for row in rows if row["passed"])
    failed = len(rows) - passed
    uses: Dict[str, Dict[str, int]] = {}
    for row in rows:
        counts = uses.setdefault(row["use"], {"passed": 0, "total": 0})
        counts["total"] += 1
        if row["passed"]:
            counts["passed"] += 1
    record = {
        "object": "gots.smart_cleanup_bench",
        "suite": suite,
        "pass": not args.no_pass,
        "engine": args.engine,
        "lookup": not args.no_lookup,
        "model": model_path.name,
        "cost": cost,
        "prompt_sha256": hashlib.sha256(prompt.encode("utf-8")).hexdigest(),
        "passed": passed,
        "failed": failed,
        "uses": uses,
        "fixtures": rows,
    }
    if args.json:
        print(json.dumps(record, indent=2, ensure_ascii=False))
    else:
        label = "Smart cleanup eval" if args.eval else "Smart cleanup bench"
        print(
            f"{label} — {len(rows)} cases, suite {suite}, prompt sha256 "
            f"{record['prompt_sha256'][:16]}…, model {record['model']}, "
            f"pass {'on' if record['pass'] else 'off'}, lookup {'on' if record['lookup'] else 'off'}"
        )
        if cost:
            print(
                f"Prompt {cost['prompt_ms']} ms, wrote {cost['generated']} tokens in "
                f"{cost['generate_ms']} ms, lookup kept {cost['accepted']} of {cost['drafted']}"
            )
        for row in rows:
            shown = row["reply"].replace("\n", "\\n")
            mark = "PASS" if row["passed"] else "FAIL"
            print(f"{row['name']:<26} {mark}  {shown}")
            for failure in row["failures"]:
                print(f"  {failure}")
        print(f"{passed} of {len(rows)} passed")
        print("By use:")
        for use, counts in uses.items():
            print(f"  {use:<14} {counts['passed']}/{counts['total']}")
    return 0 if failed == 0 else 1


if __name__ == "__main__":
    raise SystemExit(main())
