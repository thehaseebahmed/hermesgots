"""Who is driving a browser: the bot, or the user who took it over.

One rule for both browsers a bot can have (the built-in one, ``browser.py``, and the user's own
Chrome through WebBridge, ``webbridge.py``): ``human`` keeps the bot's tools for that browser out until
it is given back. A hold lives in memory, so a restarted host gives the browser back to the bot,
which is the state every turn starts from.
"""

from __future__ import annotations

import threading
import time
from typing import Any, Dict

BOT, HUMAN = "bot", "human"


class Hold:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._control = BOT
        self._since = 0.0

    def set(self, holder: Any) -> Dict[str, Any]:
        """Hand the browser to ``bot`` or ``human``; a hold already in place keeps the time it began."""
        if holder not in (BOT, HUMAN):
            raise ValueError(f"A control is {BOT} or {HUMAN}; {holder!r} is neither.")
        with self._lock:
            if holder != self._control:
                self._control, self._since = holder, time.time()
            return {"control": self._control, "since": self._since}

    def get(self) -> Dict[str, Any]:
        with self._lock:
            return {"control": self._control, "since": self._since}

    @property
    def human(self) -> bool:
        with self._lock:
            return self._control == HUMAN
