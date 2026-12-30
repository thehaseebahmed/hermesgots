"""The lease read a routine's row asks before it writes: Hermes's append does not refuse a busy chat."""

import sqlite3
import tempfile
import time
import unittest
from pathlib import Path

from plugin import sessions


def _state(home: Path) -> sqlite3.Connection:
    """A `state.db` with the two tables the read touches, as Hermes keeps them."""
    conn = sqlite3.connect(home / "state.db")
    conn.execute(
        """CREATE TABLE sessions (
               id TEXT PRIMARY KEY, parent_session_id TEXT, end_reason TEXT,
               model_config TEXT, source TEXT)"""
    )
    conn.execute(
        """CREATE TABLE session_turn_leases (
               conversation_id TEXT PRIMARY KEY, holder TEXT NOT NULL, expires_at REAL NOT NULL)"""
    )
    return conn


class Leased(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.home = Path(self.tmp.name)
        self.conn = _state(self.home)
        self.conn.execute("INSERT INTO sessions (id) VALUES ('chat-1')")
        self.conn.commit()

    def _lease(self, expires_at: float, conversation: str = "chat-1") -> None:
        self.conn.execute(
            "INSERT OR REPLACE INTO session_turn_leases (conversation_id, holder, expires_at)"
            " VALUES (?, 'turn', ?)",
            (conversation, expires_at),
        )
        self.conn.commit()

    def test_a_live_lease_reads_as_a_busy_chat(self) -> None:
        self._lease(time.time() + 60)
        self.assertTrue(sessions.turn_leased(self.home, "chat-1"))

    def test_no_lease_reads_as_an_idle_chat(self) -> None:
        self.assertFalse(sessions.turn_leased(self.home, "chat-1"))

    def test_an_expired_lease_reads_as_idle(self) -> None:
        self._lease(time.time() - 1)
        self.assertFalse(sessions.turn_leased(self.home, "chat-1"))

    def test_a_compressed_chats_lease_is_read_on_its_root(self) -> None:
        # Hermes keys the lease on the conversation's compression root, so a chat writing in a child
        # session is found through the parent that ended in compression.
        # The parent is the session that ended in compression; the child continues it.
        self.conn.execute("UPDATE sessions SET end_reason = 'compression' WHERE id = 'chat-1'")
        self.conn.execute(
            "INSERT INTO sessions (id, parent_session_id) VALUES ('chat-2', 'chat-1')"
        )
        self.conn.commit()
        self._lease(time.time() + 60)
        self.assertTrue(sessions.turn_leased(self.home, "chat-2"))

    def test_a_profile_with_no_store_reads_as_busy(self) -> None:
        empty = Path(tempfile.mkdtemp())
        self.assertTrue(sessions.turn_leased(empty, "chat-1"), "unproven idle is not idle")


if __name__ == "__main__":
    unittest.main()
