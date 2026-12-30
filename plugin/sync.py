"""The host's synced documents and the sync-group contract.

The five synced documents live plaintext in the plugin store of the host's default profile. This
module is the domain behind ``/api/plugins/gots/sync/...``; the API server's own Bearer key guards
every document and group route except the keyless ``POST /sync/members`` route, and sync serves only
a store whose own profile home is the default profile: no route is served under ``/p/<profile>`` (a
request naming a profile answers 403), and a named-profile gateway's home is refused the same way.

Documents
---------
* The only allowed names are ``bots``, ``prompts``, ``settings``, ``shares``, ``code`` and
  ``appearance``. Anything
  else — including the retired ``vault`` and ``inbox`` documents — is refused with 400.
* Each document is a plaintext JSON object, at most 1 MiB; a non-object or malformed body answers
  400 and a body over the cap answers 413. No encryption key, vault or inbox machinery sits in
  front of it.
* ``GET /sync/docs/{name}`` answers ``{ "etag": "...", "data": {...} }``, or 404 when the document
  has never been written.
* ``POST /sync/docs/{name}`` takes ``{ "data": {...}, "etag": "..."? }``; ``PUT`` is accepted as an
  alias for an older client. With no etag it only creates a missing document; with an etag it writes
  only when that etag matches the current one. Either mismatch answers 412 so a caller re-reads,
  merges and retries. A successful write answers ``{ "etag": "..." }`` with the new etag and stores
  the document as plaintext JSON.
* ``DELETE /sync/docs/{name}`` removes the document and answers 204; deleting a missing document
  is still 204.
* Every document route answers 400 for an unknown name (the retired ``vault`` and ``inbox``
  included), and 401 without the API server's Bearer key.

Groups
------
* A sync group is one set of synced documents shared by servers. A server belongs to at most one
  group; adding it to another group answers 409. Servers never replicate documents with each
  other — each keeps its own chats, sessions, projects, routines and reads.
* Only the default profile serves sync. A host records its ``hostId`` once per default profile.
  ``GET /sync/group`` answers ``{ "hostId", "group" }`` (both null before a host has joined one)
  and never writes.
* ``POST /sync/group`` mints a group id and writes the sync-server record when the host has none,
  answering ``{ "hostId", "group" }``. A host already acting as a sync server gets its existing
  group. A member host gets 409 with its sync server's address in ``syncServer`` and code
  ``another_group``, so the app refuses to switch sync servers.
* ``POST /sync/group/join`` takes ``{ "group", "syncServer", "address" }``: the group id, sync
  server address and this host's address. It stores the member record when the host has no group,
  keeps the existing membership for the same group id, and answers 409 with its sync server's
  address on another group id. After the save it calls the sync server's ``POST /sync/members``
  with the group id, host id, name and address; a failed or slow call still answers 200 with
  ``{ "hostId", "group", "peers": [] }``.
* ``POST /sync/members`` takes no API key: it trusts the unguessable group id and ``{ "group",
  "hostId", "name", "address" }``, records the member on the host that minted the group as its
  sync server, and answers ``{ "members": [{ "hostId", "name", "address" }] }``. It never reads or
  returns documents; another group id, a fresh host and a member host answer 404.
* ``DELETE /sync/members`` takes ``{ "group", "hostId" }`` with the API server's Bearer key and
  removes that host's member record from the sync server that minted the group, answering
  ``{ "members": [{ "hostId", "name", "address" }] }`` of the members left. Deleting a host that is
  not a member still answers 200 with the list; a missing or invalid ``hostId`` answers 400, and
  another group id, a fresh host or a member host answers 404 ``unknown_group``.
* Every group route is refused with 403 when a request names a profile under ``/p/{profile}`` or
  its store's home is not the default profile; both member routes are refused there too, the
  keyless POST without an API key.
"""

from __future__ import annotations

import contextlib
import json
import logging
import secrets
import urllib.request
from pathlib import Path
from typing import Any, Dict, Iterator, List, Optional

from . import link
from .store import connect, home_of, now_ms

logger = logging.getLogger(__name__)

FEATURE = "sync_host"

DOCUMENTS = ("bots", "prompts", "settings", "shares", "code", "appearance")

MAX_BYTES = 1024 * 1024

MEMBERS_TIMEOUT_S = 2.0

MEMBERS_PATH = "/api/plugins/gots/sync/members"

CODE_ANOTHER_GROUP = "another_group"
CODE_UNKNOWN_GROUP = "unknown_group"


@contextlib.contextmanager
def _transaction(path: Path) -> Iterator[Any]:
    conn = connect(path)
    try:
        conn.execute("BEGIN IMMEDIATE")
        yield conn
        conn.execute("COMMIT")
    except BaseException:
        if conn.in_transaction:
            conn.execute("ROLLBACK")
        raise
    finally:
        conn.close()


class SyncError(Exception):
    """A document or sync-group refusal with the status the route answers it with."""

    def __init__(
        self,
        words: str,
        status: int = 400,
        code: Optional[str] = None,
        sync_server: Optional[str] = None,
    ) -> None:
        super().__init__(words)
        self.words = words
        self.status = status
        self.code = code
        self.sync_server = sync_server


def check_name(name: Any) -> str:
    if name not in DOCUMENTS:
        raise SyncError("Unknown document", 400)
    return name


def read(path: Path, name: str) -> Optional[Dict[str, Any]]:
    """The document and its etag, or None when it was never written."""
    check_name(name)
    if not path.exists():
        return None
    conn = connect(path)
    try:
        row = conn.execute(
            "SELECT data, etag FROM sync_docs WHERE name = ?", (name,)
        ).fetchone()
    finally:
        conn.close()
    if row is None:
        return None
    return {"etag": row[1], "data": json.loads(row[0])}


def write(path: Path, name: str, data: Any, etag: Optional[str] = None) -> Dict[str, str]:
    """Writes one plaintext JSON object when the etag contract allows it; answers the new etag."""
    check_name(name)
    if not isinstance(data, dict):
        raise SyncError("Invalid data", 400)
    if etag is not None and not isinstance(etag, str):
        raise SyncError("Invalid etag", 400)
    encoded = json.dumps(data)
    fresh = secrets.token_hex(16)
    with _transaction(path) as conn:
        row = conn.execute("SELECT etag FROM sync_docs WHERE name = ?", (name,)).fetchone()
        if etag:
            if row is None or row[0] != etag:
                raise SyncError("Changed since it was read", 412)
            conn.execute(
                "UPDATE sync_docs SET data = ?, etag = ?, updated_at = ? WHERE name = ?",
                (encoded, fresh, now_ms(), name),
            )
        else:
            if row is not None:
                raise SyncError("Changed since it was read", 412)
            conn.execute(
                "INSERT INTO sync_docs (name, data, etag, updated_at) VALUES (?, ?, ?, ?)",
                (name, encoded, fresh, now_ms()),
            )
    return {"etag": fresh}


def delete(path: Path, name: str) -> None:
    """Removes a document; deleting one that isn't there is a no-op."""
    check_name(name)
    if not path.exists():
        return
    conn = connect(path)
    try:
        conn.execute("DELETE FROM sync_docs WHERE name = ?", (name,))
    finally:
        conn.close()


def _required_text(value: Any, field: str) -> str:
    if not isinstance(value, str) or not value.strip():
        raise SyncError(f"Missing {field}", 400)
    return value.strip()


def _address(value: Any, field: str) -> str:
    if not isinstance(value, str):
        raise SyncError(f"Invalid {field}", 400)
    address = link.base_address(value, exact=True)
    if address is None:
        raise SyncError(f"Invalid {field}", 400)
    return address


def _group_row(conn: Any) -> Optional[Any]:
    return conn.execute(
        "SELECT host_id, group_id, sync_server FROM sync_group LIMIT 1"
    ).fetchone()


def group_info(path: Path) -> Dict[str, Any]:
    """This host's id and group id; never writes, even on a fresh host with no store."""
    if not path.exists():
        return {"hostId": None, "group": None}
    conn = connect(path)
    try:
        row = _group_row(conn)
    finally:
        conn.close()
    if row is None:
        return {"hostId": None, "group": None}
    return {"hostId": row[0], "group": row[1]}


def mint_group(path: Path) -> Dict[str, Any]:
    """Mints this host's group id and sync-server record when it has none.

    A host already acting as a sync server gets its existing group. A member host is refused with
    409 and the sync server it belongs to, so the app never switches sync servers.
    """
    with _transaction(path) as conn:
        row = _group_row(conn)
        if row is None:
            host_id = secrets.token_hex(16)
            group_id = secrets.token_urlsafe(24)
            conn.execute(
                "INSERT INTO sync_group (host_id, group_id, sync_server, updated_at)"
                " VALUES (?, ?, NULL, ?)",
                (host_id, group_id, now_ms()),
            )
        else:
            host_id, group_id, sync_server = row
            if group_id is not None and sync_server is not None:
                raise SyncError(
                    "This host belongs to another sync group.",
                    409,
                    CODE_ANOTHER_GROUP,
                    sync_server,
                )
            if group_id is None:
                group_id = secrets.token_urlsafe(24)
                conn.execute(
                    "UPDATE sync_group SET group_id = ?, sync_server = NULL, updated_at = ?",
                    (group_id, now_ms()),
                )
    return {"hostId": host_id, "group": group_id}


def _host_name(path: Path) -> str:
    from .link import host_name

    return host_name(home_of(path))


def call_members(
    sync_server: str, payload: Dict[str, Any]
) -> Optional[List[Dict[str, Any]]]:
    """Registers this host with the sync server; answers its member list, or None on any failure.

    The group id is the join credential, so no API key is sent. A refused, unreachable or slow
    sync server only loses peer features: the caller keeps its membership and answers 200.
    """
    request = urllib.request.Request(
        f"{sync_server.rstrip('/')}{MEMBERS_PATH}",
        method="POST",
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json", "User-Agent": "gots-plugin"},
    )
    try:
        with urllib.request.urlopen(request, timeout=MEMBERS_TIMEOUT_S) as response:
            raw = response.read()
        answer = json.loads(raw.decode("utf-8")) if raw else None
    except Exception as error:
        logger.debug("gots: couldn't register with sync server %s: %s", sync_server, error)
        return None
    if not isinstance(answer, dict) or not isinstance(answer.get("members"), list):
        return None
    members: List[Dict[str, Any]] = []
    for row in answer["members"]:
        if not isinstance(row, dict):
            continue
        host_id = row.get("hostId")
        name = row.get("name")
        address = row.get("address")
        if isinstance(host_id, str) and isinstance(name, str) and isinstance(address, str):
            members.append({"hostId": host_id, "name": name, "address": address})
    return members


def join(path: Path, group: Any, sync_server: Any, address: Any) -> Dict[str, Any]:
    """Stores this host's member record and calls the sync server's member route best effort.

    A host with no group records the membership; one already in the same group keeps it; one in
    another group is refused with 409 and its sync server's address. The membership is saved
    before the call, so a failed or slow call still answers 200 with no peers.
    """
    group_id = _required_text(group, "group")
    server = _address(sync_server, "syncServer")
    host_address = _address(address, "address")
    with _transaction(path) as conn:
        row = _group_row(conn)
        if row is None:
            host_id = secrets.token_hex(16)
            conn.execute(
                "INSERT INTO sync_group (host_id, group_id, sync_server, updated_at)"
                " VALUES (?, ?, ?, ?)",
                (host_id, group_id, server, now_ms()),
            )
        else:
            host_id, held_group, held_server = row
            if held_group is not None and held_group != group_id:
                raise SyncError(
                    "This host belongs to another sync group.",
                    409,
                    CODE_ANOTHER_GROUP,
                    held_server,
                )
            if held_group is None:
                conn.execute(
                    "UPDATE sync_group SET group_id = ?, sync_server = ?, updated_at = ?",
                    (group_id, server, now_ms()),
                )
    peers = call_members(
        server,
        {
            "group": group_id,
            "hostId": host_id,
            "name": _host_name(path),
            "address": host_address,
        },
    )
    return {"hostId": host_id, "group": group_id, "peers": peers or []}


def _require_sync_server(conn: Any, group_id: str) -> None:
    row = _group_row(conn)
    if row is None or row[1] != group_id or row[2] is not None:
        raise SyncError("Unknown sync group", 404, CODE_UNKNOWN_GROUP)


def _members(conn: Any, group_id: str) -> List[Dict[str, Any]]:
    rows = conn.execute(
        "SELECT host_id, name, address FROM sync_members WHERE group_id = ? ORDER BY host_id",
        (group_id,),
    ).fetchall()
    return [{"hostId": row[0], "name": row[1], "address": row[2]} for row in rows]


def record_member(
    path: Path, group: Any, host_id: Any, name: Any, address: Any
) -> List[Dict[str, Any]]:
    """Records one member on the sync server for its group; answers the group's member list.

    The group id is the credential and only unlocks member names and addresses, never documents,
    so no API key is asked for. Only the host that minted this group as its sync server may record
    members; any other group id is refused.
    """
    group_id = _required_text(group, "group")
    member_id = _required_text(host_id, "hostId")
    member_name = "" if name is None else name
    if not isinstance(member_name, str):
        raise SyncError("Invalid name", 400)
    member_address = _address(address, "address")
    if not path.exists():
        raise SyncError("Unknown sync group", 404, CODE_UNKNOWN_GROUP)
    with _transaction(path) as conn:
        _require_sync_server(conn, group_id)
        conn.execute(
            """INSERT INTO sync_members (group_id, host_id, name, address, updated_at)
               VALUES (?, ?, ?, ?, ?)
               ON CONFLICT(group_id, host_id) DO UPDATE SET
                   name = excluded.name,
                   address = excluded.address,
                   updated_at = excluded.updated_at""",
            (group_id, member_id, member_name, member_address, now_ms()),
        )
        return _members(conn, group_id)


def remove_member(path: Path, group: Any, host_id: Any) -> List[Dict[str, Any]]:
    """Removes one member host from the sync server's group; answers the remaining member list.

    Only the host that minted this group as its sync server may remove members; another group id, a
    fresh host and a member host answer 404. Removing a host that is not a member is a no-op.
    """
    group_id = _required_text(group, "group")
    member_id = _required_text(host_id, "hostId")
    if not path.exists():
        raise SyncError("Unknown sync group", 404, CODE_UNKNOWN_GROUP)
    with _transaction(path) as conn:
        _require_sync_server(conn, group_id)
        conn.execute(
            "DELETE FROM sync_members WHERE group_id = ? AND host_id = ?",
            (group_id, member_id),
        )
        return _members(conn, group_id)
