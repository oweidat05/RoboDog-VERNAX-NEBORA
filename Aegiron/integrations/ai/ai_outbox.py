"""Optional durable local queue for frozen AEGIRON AI events.

This SQLite file is an integration helper on the model computer, not the
project's PostgreSQL database. It never persists authentication or generates
replacement event identities. Network calls run outside SQLite transactions.
"""

from __future__ import annotations

from contextlib import contextmanager
from dataclasses import dataclass
import errno
import hashlib
import json
import math
import os
from pathlib import Path
import re
import sqlite3
import threading
import time

from aegiron_ai_client import (
    ClientValidationError,
    DeliveryError,
    DeliveryResult,
    MAX_PREPARED_BYTES,
    PreparedDetection,
)


_UUID = re.compile(r"^[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$")
_MAX_INTEGER = 2**63 - 1
_MAX_EPOCH = 253402300799.0
_STATES = frozenset(("pending", "sent", "blocked"))
_STAGES = frozenset(("detection", "snapshot", "prepare", "response", "delivery", "client"))
_REASONS = frozenset(("delivery-failed", "invalid-prepared-event", "unconfirmed-response", "client-error"))
_COLUMNS = (
    "local_id", "robot_id", "event_id", "prepared_json", "prepared_hash", "state",
    "attempts", "next_attempt_at", "created_at", "updated_at", "receipt_json", "failure_json",
)


class OutboxBusyError(RuntimeError):
    """Another worker owns this outbox, or a delivery is already in progress."""


class OutboxStorageError(RuntimeError):
    """The local storage cannot be used; details never include stored content."""


@dataclass(frozen=True)
class OutboxEntry:
    """Safe queue metadata; excludes the frozen event, image and credentials."""

    local_id: int
    robot_id: str
    event_id: str
    state: str
    attempts: int
    next_attempt_at: float
    created_at: float
    updated_at: float
    receipt: dict | None = None
    failure: dict | None = None


@dataclass(frozen=True)
class ProcessingResult:
    """One job outcome, including sanitized partial delivery confirmations."""

    outcome: str
    local_id: int | None = None
    event_id: str | None = None
    failure: dict | None = None
    receipt: dict | None = None


def _json(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False)


def _uuid_or_none(value):
    return value.lower() if isinstance(value, str) and _UUID.fullmatch(value) else None


def _epoch(value):
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise ClientValidationError("Invalid outbox time.")
    try:
        valid = math.isfinite(value) and 0 <= value <= _MAX_EPOCH
    except (OverflowError, TypeError):
        valid = False
    if not valid:
        raise ClientValidationError("Invalid outbox time.")
    return float(value)


def _local_id(value):
    if type(value) is not int or not 1 <= value <= _MAX_INTEGER:
        raise ClientValidationError("Invalid local event ID.")
    return value


def _safe_failure(value):
    """Only a bounded set of non-secret metadata may leave local storage."""
    if not isinstance(value, dict):
        return None
    stage = value.get("stage")
    reason = value.get("reason")
    status = value.get("status")
    attempts = value.get("attempts")
    return {
        "stage": stage if isinstance(stage, str) and stage in _STAGES else "delivery",
        "status": status if type(status) is int and 100 <= status <= 599 else None,
        "attempts": attempts if type(attempts) is int and 0 <= attempts <= _MAX_INTEGER else 0,
        "detection_id": _uuid_or_none(value.get("detection_id")),
        "alert_id": _uuid_or_none(value.get("alert_id")),
        "reason": reason if isinstance(reason, str) and reason in _REASONS else "delivery-failed",
    }


def _safe_receipt(value):
    if not isinstance(value, dict):
        return None
    detection_id = _uuid_or_none(value.get("detection_id"))
    alert_id = _uuid_or_none(value.get("alert_id"))
    was_created = value.get("detection_was_created")
    raw_media_id = value.get("snapshot_media_id")
    media_id = _uuid_or_none(raw_media_id)
    snapshot_created = value.get("snapshot_was_created")
    if detection_id is None or alert_id is None or type(was_created) is not bool:
        return None
    if raw_media_id is not None and media_id is None:
        return None
    if (media_id is None) != (snapshot_created is None) or (
        snapshot_created is not None and type(snapshot_created) is not bool
    ):
        return None
    return {
        "detection_id": detection_id,
        "alert_id": alert_id,
        "detection_was_created": was_created,
        "snapshot_media_id": media_id,
        "snapshot_was_created": snapshot_created,
    }


def _metadata_json(value):
    if not isinstance(value, str) or len(value) > 2048:
        return None
    try:
        return json.loads(value)
    except (ValueError, RecursionError):
        return None


def _entry(row):
    if (
        type(row["local_id"]) is not int or not 1 <= row["local_id"] <= _MAX_INTEGER
        or _uuid_or_none(row["robot_id"]) != row["robot_id"]
        or _uuid_or_none(row["event_id"]) != row["event_id"]
        or row["state"] not in _STATES
        or type(row["attempts"]) is not int or not 0 <= row["attempts"] <= _MAX_INTEGER
    ):
        raise OutboxStorageError("Invalid local outbox metadata.")
    try:
        next_attempt = _epoch(row["next_attempt_at"])
        created = _epoch(row["created_at"])
        updated = _epoch(row["updated_at"])
    except ClientValidationError:
        raise OutboxStorageError("Invalid local outbox metadata.") from None
    receipt = _safe_receipt(_metadata_json(row["receipt_json"]))
    failure = _safe_failure(_metadata_json(row["failure_json"]))
    if row["state"] == "sent" and receipt is None:
        raise OutboxStorageError("Invalid local outbox receipt.")
    return OutboxEntry(row["local_id"], row["robot_id"], row["event_id"], row["state"],
                       row["attempts"], next_attempt, created, updated, receipt, failure)


class AegironOutbox:
    """Persist immutable jobs and deliver them with a single OS-locked worker.

    ``worker_lock()`` can enclose an entire CLI worker loop. ``process_one()``
    acquires the same lock itself for callers processing a single job. Enqueue
    and metadata reads remain available during a delivery. OS locks are
    automatically released if the worker process exits unexpectedly.
    """

    def __init__(self, db_path):
        try:
            raw_path = os.fspath(db_path)
            if not isinstance(raw_path, str) or not raw_path or raw_path == ":memory:":
                raise ClientValidationError("Invalid outbox database path.")
            self.db_path = Path(raw_path).expanduser().resolve()
            self.db_path.parent.mkdir(parents=True, exist_ok=True)
        except (OSError, ValueError, TypeError):
            raise ClientValidationError("Invalid outbox database path.") from None
        self.lock_path = Path(str(self.db_path) + ".worker.lock")
        self._lock_guard = threading.Lock()
        self._lock_owner = None
        self._lock_depth = 0
        self._lock_file = None
        self._processing = False
        self._initialize()

    @contextmanager
    def _connection(self, *, write=False):
        connection = None
        try:
            connection = sqlite3.connect(str(self.db_path), timeout=5, isolation_level=None)
            connection.row_factory = sqlite3.Row
            # Bound individual strings and an entire stored row. The serialized
            # prepared event has its separate, stricter SDK byte limit.
            if hasattr(connection, "setlimit"):
                connection.setlimit(sqlite3.SQLITE_LIMIT_LENGTH, MAX_PREPARED_BYTES + 8192)
            connection.execute("PRAGMA busy_timeout=5000")
            connection.execute("PRAGMA synchronous=FULL")
            if write:
                connection.execute("BEGIN IMMEDIATE")
            yield connection
            if write:
                connection.commit()
        except sqlite3.Error:
            if connection is not None and connection.in_transaction:
                try:
                    connection.rollback()
                except sqlite3.Error:
                    pass
            raise OutboxStorageError("Local outbox storage is unavailable.") from None
        except BaseException:
            if connection is not None and connection.in_transaction:
                try:
                    connection.rollback()
                except sqlite3.Error:
                    pass
            raise
        finally:
            if connection is not None:
                connection.close()

    def _initialize(self):
        with self._connection(write=True) as connection:
            version = connection.execute("PRAGMA user_version").fetchone()[0]
            if version not in (0, 1):
                raise OutboxStorageError("Unsupported local outbox version.")
            connection.execute(f"""
                CREATE TABLE IF NOT EXISTS outbox_events (
                    local_id INTEGER PRIMARY KEY AUTOINCREMENT,
                    robot_id TEXT NOT NULL CHECK(typeof(robot_id)='text' AND length(robot_id)=36),
                    event_id TEXT NOT NULL CHECK(typeof(event_id)='text' AND length(event_id)=36),
                    prepared_json TEXT NOT NULL CHECK(typeof(prepared_json)='text'
                        AND length(prepared_json) BETWEEN 1 AND {MAX_PREPARED_BYTES}),
                    prepared_hash TEXT NOT NULL CHECK(typeof(prepared_hash)='text' AND length(prepared_hash)=64),
                    state TEXT NOT NULL CHECK(state IN ('pending','sent','blocked')),
                    attempts INTEGER NOT NULL CHECK(typeof(attempts)='integer' AND attempts>=0),
                    next_attempt_at REAL NOT NULL CHECK(typeof(next_attempt_at) IN ('real','integer')
                        AND next_attempt_at>=0 AND next_attempt_at<={_MAX_EPOCH}),
                    created_at REAL NOT NULL CHECK(typeof(created_at) IN ('real','integer')
                        AND created_at>=0 AND created_at<={_MAX_EPOCH}),
                    updated_at REAL NOT NULL CHECK(typeof(updated_at) IN ('real','integer')
                        AND updated_at>=0 AND updated_at<={_MAX_EPOCH}),
                    receipt_json TEXT CHECK(receipt_json IS NULL OR
                        (typeof(receipt_json)='text' AND length(receipt_json)<=2048)),
                    failure_json TEXT CHECK(failure_json IS NULL OR
                        (typeof(failure_json)='text' AND length(failure_json)<=2048)),
                    UNIQUE(robot_id,event_id)
                )
            """)
            actual_columns = tuple(row["name"] for row in connection.execute("PRAGMA table_info(outbox_events)"))
            if actual_columns != _COLUMNS:
                raise OutboxStorageError("Unsupported local outbox schema.")
            connection.execute("CREATE INDEX IF NOT EXISTS outbox_due ON outbox_events(state,next_attempt_at,local_id)")
            connection.execute("PRAGMA user_version=1")

    @contextmanager
    def worker_lock(self):
        """Take a nonblocking worker lock, reentrant only on this instance/thread."""
        owner = threading.get_ident()
        with self._lock_guard:
            if self._lock_owner == owner:
                self._lock_depth += 1
            elif self._lock_owner is not None:
                raise OutboxBusyError("Another local outbox worker is active.")
            else:
                handle = None
                try:
                    handle = self.lock_path.open("a+b")
                    handle.seek(0, os.SEEK_END)
                    if handle.tell() == 0:
                        handle.write(b"\0")
                        handle.flush()
                    handle.seek(0)
                except OSError:
                    if handle is not None:
                        try:
                            handle.close()
                        except OSError:
                            pass
                    raise OutboxStorageError("Local outbox worker lock is unavailable.") from None
                try:
                    if os.name == "nt":
                        import msvcrt
                        msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
                    else:
                        import fcntl
                        fcntl.flock(handle.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
                except OSError as error:
                    handle.close()
                    if error.errno in (errno.EACCES, errno.EAGAIN, errno.EDEADLK):
                        raise OutboxBusyError("Another local outbox worker is active.") from None
                    raise OutboxStorageError("Local outbox worker lock is unavailable.") from None
                self._lock_owner = owner
                self._lock_depth = 1
                self._lock_file = handle
        try:
            yield self
        finally:
            with self._lock_guard:
                self._lock_depth -= 1
                if self._lock_depth == 0:
                    handle = self._lock_file
                    try:
                        handle.seek(0)
                        if os.name == "nt":
                            import msvcrt
                            msvcrt.locking(handle.fileno(), msvcrt.LK_UNLCK, 1)
                        else:
                            import fcntl
                            fcntl.flock(handle.fileno(), fcntl.LOCK_UN)
                    except OSError:
                        # Closing the handle also releases the OS lock.
                        pass
                    finally:
                        self._lock_file = None
                        self._lock_owner = None
                        try:
                            handle.close()
                        except OSError:
                            pass

    def enqueue(self, prepared):
        """Commit one frozen event; an exact duplicate returns its existing entry."""
        if not isinstance(prepared, PreparedDetection):
            raise ClientValidationError("Invalid prepared event.")
        # Revalidate the persisted representation and enforce the SDK byte cap.
        frozen = PreparedDetection.from_json(prepared.to_json())
        encoded = frozen.to_json()
        event_id = json.loads(frozen.detection_json)["detectionId"]
        digest = hashlib.sha256(encoded.encode("utf-8")).hexdigest()
        now = _epoch(time.time())
        with self._connection(write=True) as connection:
            row = connection.execute(
                "SELECT * FROM outbox_events WHERE robot_id=? AND event_id=?",
                (frozen.robot_id, event_id),
            ).fetchone()
            if row is not None:
                if row["prepared_json"] != encoded or row["prepared_hash"] != digest:
                    raise ClientValidationError("Event identity already contains different prepared data.")
                return _entry(row)
            cursor = connection.execute(
                """INSERT INTO outbox_events
                   (robot_id,event_id,prepared_json,prepared_hash,state,attempts,next_attempt_at,created_at,updated_at)
                   VALUES (?,?,?,?,'pending',0,?,?,?)""",
                (frozen.robot_id, event_id, encoded, digest, now, now, now),
            )
            return _entry(connection.execute("SELECT * FROM outbox_events WHERE local_id=?", (cursor.lastrowid,)).fetchone())

    def get(self, local_id):
        """Read safe metadata for a local ID; the prepared event stays private."""
        local_id = _local_id(local_id)
        with self._connection() as connection:
            row = connection.execute("SELECT * FROM outbox_events WHERE local_id=?", (local_id,)).fetchone()
            if row is None:
                raise ClientValidationError("Local event was not found.")
            return _entry(row)

    def summary(self):
        """Count pending, sent and blocked jobs without reading event images."""
        result = {"pending": 0, "sent": 0, "blocked": 0, "total": 0}
        with self._connection() as connection:
            rows = connection.execute("SELECT state,COUNT(*) AS count FROM outbox_events GROUP BY state").fetchall()
            for row in rows:
                if row["state"] not in _STATES or type(row["count"]) is not int or row["count"] < 0:
                    raise OutboxStorageError("Invalid local outbox metadata.")
                result[row["state"]] = row["count"]
                result["total"] += row["count"]
        return result

    def retry_blocked(self, local_id):
        """Explicitly make one blocked event pending, preserving its original bytes."""
        local_id = _local_id(local_id)
        now = _epoch(time.time())
        # A manual retry must not mutate a job being handled by another worker.
        with self.worker_lock():
            with self._lock_guard:
                if self._processing:
                    raise OutboxBusyError("A local outbox delivery is already in progress.")
            with self._connection(write=True) as connection:
                row = connection.execute("SELECT * FROM outbox_events WHERE local_id=?", (local_id,)).fetchone()
                if row is None:
                    raise ClientValidationError("Local event was not found.")
                if row["state"] != "blocked":
                    raise ClientValidationError("Only blocked events can be explicitly retried.")
                connection.execute(
                    "UPDATE outbox_events SET state='pending',next_attempt_at=?,updated_at=? WHERE local_id=?",
                    (now, now, local_id),
                )
                return _entry(connection.execute("SELECT * FROM outbox_events WHERE local_id=?", (local_id,)).fetchone())

    def _claim_due(self, now):
        with self._connection(write=True) as connection:
            row = connection.execute(
                """SELECT * FROM outbox_events WHERE state='pending' AND next_attempt_at<=?
                   ORDER BY next_attempt_at,local_id LIMIT 1""", (now,),
            ).fetchone()
            if row is None:
                return None
            entry = _entry(row)
            if entry.attempts >= _MAX_INTEGER:
                raise OutboxStorageError("Local event attempt count is exhausted.")
            connection.execute(
                "UPDATE outbox_events SET attempts=attempts+1,updated_at=? WHERE local_id=?",
                (now, entry.local_id),
            )
            return connection.execute("SELECT * FROM outbox_events WHERE local_id=?", (entry.local_id,)).fetchone()

    def _save_outcome(self, row, state, now, next_attempt, *, failure=None, receipt=None):
        with self._connection(write=True) as connection:
            cursor = connection.execute(
                """UPDATE outbox_events SET state=?,next_attempt_at=?,updated_at=?,failure_json=?,receipt_json=?
                   WHERE local_id=? AND state='pending' AND attempts=?""",
                (state, next_attempt, now, None if failure is None else _json(failure),
                 None if receipt is None else _json(receipt), row["local_id"], row["attempts"]),
            )
            if cursor.rowcount != 1:
                raise OutboxStorageError("Local event state changed during delivery.")

    def _failure(self, row, stage, status, *, attempts=0, detection_id=None, alert_id=None,
                 reason="delivery-failed"):
        previous = _safe_failure(_metadata_json(row["failure_json"])) or {}
        return _safe_failure({
            "stage": stage, "status": status, "attempts": attempts,
            "detection_id": _uuid_or_none(detection_id) or previous.get("detection_id"),
            "alert_id": _uuid_or_none(alert_id) or previous.get("alert_id"), "reason": reason,
        })

    def _process(self, client, now, *, use_realtime=False):
        row = self._claim_due(now)
        if row is None:
            return ProcessingResult("idle")
        try:
            encoded = row["prepared_json"]
            prepared = PreparedDetection.from_json(encoded)
            event_id = json.loads(prepared.detection_json)["detectionId"]
            if (
                prepared.robot_id != row["robot_id"] or event_id != row["event_id"]
                or prepared.to_json() != encoded
                or hashlib.sha256(encoded.encode("utf-8")).hexdigest() != row["prepared_hash"]
            ):
                raise ClientValidationError("Frozen event changed.")
        except (ClientValidationError, ValueError, TypeError, UnicodeError, RecursionError):
            failure = self._failure(row, "prepare", None, reason="invalid-prepared-event")
            self._save_outcome(row, "blocked", now, now, failure=failure)
            return ProcessingResult("blocked", row["local_id"], row["event_id"], failure)
        try:
            delivered = client.deliver(prepared)
        except DeliveryError as error:
            # Network attempts can take longer than the next backoff interval.
            # Schedule relative to completion, rather than the initial claim.
            now = _epoch(time.time()) if use_realtime else now
            failure = self._failure(row, error.stage, error.status, attempts=error.attempts,
                                    detection_id=error.detection_id, alert_id=error.alert_id)
            status = failure["status"]
            if status in (401, 403):
                self._save_outcome(row, "pending", now, now, failure=failure)
                return ProcessingResult("auth-required", row["local_id"], row["event_id"], failure)
            if status is None or status in (408, 429) or 500 <= status <= 599:
                delay = float(2 ** min(row["attempts"] - 1, 6))
                next_attempt = min(now + min(delay, 60.0), _MAX_EPOCH)
                self._save_outcome(row, "pending", now, next_attempt, failure=failure)
                return ProcessingResult("retry", row["local_id"], row["event_id"], failure)
            if status in (200, 201):
                failure["reason"] = "unconfirmed-response"
            self._save_outcome(row, "blocked", now, now, failure=failure)
            return ProcessingResult("blocked", row["local_id"], row["event_id"], failure)
        except Exception:
            now = _epoch(time.time()) if use_realtime else now
            failure = self._failure(row, "client", None, reason="client-error")
            self._save_outcome(row, "blocked", now, now, failure=failure)
            return ProcessingResult("blocked", row["local_id"], row["event_id"], failure)
        now = _epoch(time.time()) if use_realtime else now
        receipt = None
        if isinstance(delivered, DeliveryResult):
            receipt = _safe_receipt({
                "detection_id": delivered.detection_id, "alert_id": delivered.alert_id,
                "detection_was_created": delivered.detection_was_created,
                "snapshot_media_id": delivered.snapshot_media_id,
                "snapshot_was_created": delivered.snapshot_was_created,
            })
        if receipt is None or (prepared.snapshot_json is not None) != (receipt["snapshot_media_id"] is not None):
            failure = self._failure(row, "response", None, reason="unconfirmed-response")
            self._save_outcome(row, "blocked", now, now, failure=failure)
            return ProcessingResult("blocked", row["local_id"], row["event_id"], failure)
        self._save_outcome(row, "sent", now, now, receipt=receipt)
        return ProcessingResult("sent", row["local_id"], row["event_id"], receipt=receipt)

    def process_one(self, client, now=None):
        """Attempt one due job; failures persist backoff or require manual action.

        401/403 keep the event pending and return ``auth-required`` so a worker
        stops before attempting other jobs. Transient failures stay pending,
        using a persisted 1-to-60-second exponential delay. A malformed success
        or terminal response is blocked for explicit reconciliation/retry.
        ``now`` accepts an epoch timestamp for deterministic tests.
        """
        use_realtime = now is None
        now = _epoch(time.time() if use_realtime else now)
        if not callable(getattr(client, "deliver", None)):
            raise ClientValidationError("Invalid outbox delivery client.")
        with self.worker_lock():
            with self._lock_guard:
                if self._processing:
                    raise OutboxBusyError("A local outbox delivery is already in progress.")
                self._processing = True
            try:
                return self._process(client, now, use_realtime=use_realtime)
            finally:
                with self._lock_guard:
                    self._processing = False
