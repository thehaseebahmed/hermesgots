"""The JavaScript a code step runs: a process of its own around QuickJS, which has no files, network,
processes or timers to give it.

Hermes ships the engine (``quickjs-ng``) where it has a build for the machine, so a host without one has
no code step rather than another engine: Node would hand the code everything the host's user can reach.
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
from importlib import metadata
from pathlib import Path
from typing import Any, Dict, Optional

MEMORY_BYTES = 64 << 20
STACK_BYTES = 512 << 10
CPU_S = 5
# Past the engine's own limit, for work it can't interrupt.
WALL_S = 15
MAX_OUTPUT = 5_000_000


class CodeFailed(Exception):
    """Why the code gave no result, in the words the run shows."""


def engine() -> Optional[Path]:
    """The folder QuickJS is imported from, or None on a host without it."""
    try:
        return Path(str(metadata.distribution("quickjs-ng").locate_file(""))).resolve()
    except metadata.PackageNotFoundError:
        return None


def run(code: str, inputs: Dict[str, Any]) -> Any:
    """What ``code`` returns, with ``inputs`` in reach. Blocking."""
    folder = engine()
    if folder is None:
        raise CodeFailed("This host has no JavaScript engine for code steps.")
    limits = {"memory": MEMORY_BYTES, "stack": STACK_BYTES, "seconds": CPU_S, "output": MAX_OUTPUT}
    try:
        done = subprocess.run(
            [sys.executable, "-I", "-S", "-B", str(Path(__file__).with_name("automation_worker.py")), str(folder)],
            input=json.dumps({"code": code, "inputs": inputs, "limits": limits}).encode(),
            capture_output=True,
            timeout=WALL_S,
            env={name: os.environ[name] for name in ("SYSTEMROOT", "WINDIR") if name in os.environ},
        )
        answer = json.loads(done.stdout)
    except subprocess.TimeoutExpired as error:
        raise CodeFailed(f"The code ran past {CPU_S} seconds.") from error
    except (OSError, ValueError) as error:
        raise CodeFailed("The code stopped without an answer. It may have used too much memory.") from error
    if "error" in answer:
        raise CodeFailed(str(answer["error"]))
    return answer["result"]
