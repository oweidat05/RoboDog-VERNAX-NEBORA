"""Standard-library reference sender for an existing AEGIRON occupancy map.

Prepare once, retain the bytes, and use those same bytes for a manual retry.
This module neither runs SLAM nor logs in, stores credentials, or retries.
"""

from __future__ import annotations

from collections.abc import Callable, Mapping
from datetime import datetime, timedelta, timezone
import http.client
import json
import math
import re
import socket
import threading
import time
from urllib.parse import urlsplit


MAX_RESPONSE_BYTES = 2 * 1024 * 1024
MAX_PREPARED_BYTES = 2 * 1024 * 1024
_UUID = re.compile(r"^[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$")
_MESSAGE_ID = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$")
_FRAME_ID = re.compile(r"^[A-Za-z0-9_/-]{1,100}$")
_STAMP = re.compile(
    r"^(\d{4})-(\d{2})-(\d{2})[Tt](\d{2}):(\d{2}):(\d{2})"
    r"(?:\.(\d+))?([Zz]|[+-]\d{2}:\d{2})$"
)
_CANONICAL_STAMP = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$")


class MapValidationError(ValueError):
    """Invalid local data or client configuration; messages never include values."""


class MapDeliveryError(Exception):
    """One unconfirmed attempt. ``status`` preserves an available HTTP status."""

    def __init__(self, status: int | None, reason: str = "unconfirmed response"):
        self.status = status
        detail = "no HTTP confirmation" if status is None else f"HTTP {status}"
        super().__init__(f"SLAM map delivery failed ({detail}; {reason}).")


def _invalid(field: str):
    raise MapValidationError(f"Invalid {field}.") from None


def _object(value, required, optional=(), *, field="payload"):
    if not isinstance(value, dict) or set(value) - set(required) - set(optional) or set(required) - set(value):
        _invalid(field)
    return value


def _uuid(value, field):
    if not isinstance(value, str) or not _UUID.fullmatch(value):
        _invalid(field)
    return value.lower()


def _numeric(value, *, integer=False):
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return False
    try:
        return math.isfinite(value) and (not integer or value == int(value) and abs(value) <= 2**53 - 1)
    except (OverflowError, ValueError):
        return False


def _timestamp(value, field, *, canonical=False):
    if not isinstance(value, str) or len(value) > 100:
        _invalid(field)
    match = _STAMP.fullmatch(value)
    if not match or canonical and not _CANONICAL_STAMP.fullmatch(value):
        _invalid(field)
    year, month, day, hour, minute, second, fraction, offset = match.groups()
    try:
        if offset.upper() == "Z":
            zone = timezone.utc
        else:
            hours, minutes = int(offset[1:3]), int(offset[4:6])
            if hours > 23 or minutes > 59:
                _invalid(field)
            sign = 1 if offset[0] == "+" else -1
            zone = timezone(sign * timedelta(hours=hours, minutes=minutes))
        milliseconds = int(((fraction or "") + "000")[:3])
        observed = datetime(int(year), int(month), int(day), int(hour), int(minute),
                            int(second), milliseconds * 1000, tzinfo=zone).astimezone(timezone.utc)
        return observed.isoformat(timespec="milliseconds").replace("+00:00", "Z")
    except (ValueError, OverflowError):
        _invalid(field)


def _pose(value, field):
    _object(value, ("xM", "yM", "yawRad"), field=field)
    if any(not _numeric(value[key]) for key in ("xM", "yM", "yawRad")):
        _invalid(field)


def _payload(value):
    # Shape/identity/type preflight only. The backend owns cell counts/ranges,
    # coordinate limits, clock-skew policy, robot lookup and authorization.
    _object(value, ("source", "messageId", "observedAt", "map"), ("robotPose",))
    if value["source"] != "slam-laptop":
        _invalid("source")
    if not isinstance(value["messageId"], str) or not _MESSAGE_ID.fullmatch(value["messageId"]):
        _invalid("messageId")
    stamp = _timestamp(value["observedAt"], "observedAt")
    grid = _object(value["map"], ("frameId", "width", "height", "resolutionM", "origin", "cells"), field="map")
    if not isinstance(grid["frameId"], str) or not _FRAME_ID.fullmatch(grid["frameId"]):
        _invalid("map.frameId")
    if any(not _numeric(grid[key], integer=True) for key in ("width", "height")):
        _invalid("map dimensions")
    if not _numeric(grid["resolutionM"]):
        _invalid("map.resolutionM")
    if not isinstance(grid["cells"], list) or any(not _numeric(cell, integer=True) for cell in grid["cells"]):
        _invalid("map.cells")
    _pose(grid["origin"], "map.origin")
    if value.get("robotPose") is not None:
        _pose(value["robotPose"], "robotPose")
    return stamp


def _no_duplicates(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            _invalid("duplicate JSON fields")
        result[key] = value
    return result


def _json_bytes(data):
    try:
        return json.loads(data.decode("utf-8"), object_pairs_hook=_no_duplicates,
                          parse_constant=lambda _value: _invalid("nonfinite JSON numbers"))
    except (UnicodeError, ValueError, TypeError, RecursionError):
        _invalid("JSON data")


def prepare_map(payload: dict) -> bytes:
    """Freeze one explicitly supplied observation as UTF-8 JSON, without auth.

    Identity, observation time, grid, frame and optional pose come from the
    caller. This preflight is not a replacement for the backend validator.
    """
    _payload(payload)
    try:
        prepared = json.dumps(payload, ensure_ascii=False, allow_nan=False,
                              separators=(",", ":")).encode("utf-8")
    except (TypeError, ValueError, UnicodeError, RecursionError):
        _invalid("payload JSON")
    if len(prepared) > MAX_PREPARED_BYTES:
        _invalid("payload size")
    return prepared


def _origin(value):
    if not isinstance(value, str) or not value or any(ord(char) <= 32 for char in value) or "?" in value or "#" in value:
        _invalid("base_url origin")
    try:
        parsed = urlsplit(value)
        port = parsed.port
        if parsed.scheme not in ("http", "https") or not parsed.hostname or "@" in parsed.netloc \
                or parsed.path not in ("", "/") or parsed.query or parsed.fragment or port == 0:
            _invalid("base_url origin")
        return parsed.scheme, parsed.hostname, port
    except ValueError:
        _invalid("base_url origin")


def _headers(callback):
    try:
        supplied = callback()
    except Exception:
        raise MapDeliveryError(None, "authentication unavailable") from None
    if not isinstance(supplied, Mapping):
        raise MapDeliveryError(None, "invalid authentication headers")
    headers = {"Content-Type": "application/json", "Accept": "application/json"}
    seen = set()
    for name, value in supplied.items():
        if not isinstance(name, str) or name.lower() not in ("cookie", "authorization") \
                or name.lower() in seen or not isinstance(value, str) or not value.strip() \
                or len(value) > 8192 or any(ord(char) < 32 or ord(char) > 126 for char in value):
            raise MapDeliveryError(None, "invalid authentication headers")
        seen.add(name.lower())
        headers[name] = value
    return headers


def _same_number(actual, expected, *, integer=False):
    return _numeric(actual, integer=integer) and actual == expected


def _same_pose(actual, expected):
    return isinstance(actual, dict) and set(actual) == {"xM", "yM", "yawRad"} \
        and all(_same_number(actual[key], expected[key]) for key in ("xM", "yM", "yawRad"))


def _acknowledgement(body, status, robot_id, expected, observed_at):
    try:
        response = _json_bytes(body)
        snapshot = response["map"]
        map_id = _uuid(snapshot["id"], "acknowledgement map ID")
        grid = expected["map"]
        valid = isinstance(snapshot, dict) and _uuid(snapshot["robotId"], "acknowledgement robot ID") == robot_id \
            and snapshot["source"] == expected["source"] and snapshot["messageId"] == expected["messageId"] \
            and snapshot["observedAt"] == observed_at and snapshot["frameId"] == grid["frameId"] \
            and _same_number(snapshot["width"], grid["width"], integer=True) \
            and _same_number(snapshot["height"], grid["height"], integer=True) \
            and _same_number(snapshot["resolutionM"], grid["resolutionM"]) \
            and _same_pose(snapshot["origin"], grid["origin"]) and type(snapshot["isStale"]) is bool
        cells = snapshot["cells"]
        valid = valid and isinstance(cells, list) and len(cells) == len(grid["cells"]) \
            and all(_same_number(actual, sent, integer=True) for actual, sent in zip(cells, grid["cells"]))
        pose = expected.get("robotPose")
        valid = valid and (snapshot["robotPose"] is None if pose is None else _same_pose(snapshot["robotPose"], pose))
        received_at = _timestamp(snapshot["receivedAt"], "acknowledgement receivedAt", canonical=True)
        if not valid:
            raise ValueError()
        return {"map_id": map_id, "was_created": status == 201,
                "observed_at": observed_at, "received_at": received_at}
    except (KeyError, TypeError, ValueError, RecursionError):
        raise MapDeliveryError(status, "invalid acknowledgement") from None


def _close(connection, state):
    # Retain the socket reference: HTTP/1.0 may detach it from the connection
    # while its response body is still being read.
    stream_socket = state.get("socket") or connection.sock
    if stream_socket is not None:
        try:
            stream_socket.shutdown(socket.SHUT_RDWR)
        except OSError:
            pass
    connection.close()


def send_prepared_map(base_url: str, robot_id: str, prepared: bytes,
                      auth_headers: Callable[[], Mapping[str, str]],
                      timeout_seconds: float = 5.0) -> dict:
    """Make one bounded HTTP attempt, validating its complete success receipt.

    A timeout is an unconfirmed result, even if the server stored the map.
    Retain ``prepared`` for a later manual retry; never regenerate its identity.
    """
    scheme, host, port = _origin(base_url)
    robot_id = _uuid(robot_id, "robot_id")
    if not callable(auth_headers):
        _invalid("auth_headers callback")
    if not _numeric(timeout_seconds) or not 0 < timeout_seconds <= 30:
        _invalid("timeout_seconds")
    if not isinstance(prepared, bytes) or not prepared or len(prepared) > MAX_PREPARED_BYTES:
        _invalid("prepared bytes")
    expected = _json_bytes(prepared)
    observed_at = _payload(expected)
    deadline = time.monotonic() + timeout_seconds
    connection_class = http.client.HTTPSConnection if scheme == "https" else http.client.HTTPConnection
    connection = connection_class(host, port=port, timeout=timeout_seconds)
    state = {"status": None}
    done, cancelled = threading.Event(), threading.Event()

    def remaining():
        seconds = deadline - time.monotonic()
        if cancelled.is_set() or seconds <= 0:
            raise MapDeliveryError(state["status"], "deadline exceeded")
        return seconds

    def attempt():
        response = None
        try:
            headers = _headers(auth_headers)
            connection.timeout = remaining()
            connection.connect()
            state["socket"] = connection.sock
            connection.sock.settimeout(remaining())
            connection.request("POST", f"/api/robots/{robot_id}/slam/maps", body=prepared, headers=headers)
            connection.sock.settimeout(remaining())
            response = connection.getresponse()
            state["status"] = response.status
            if response.status not in (200, 201):
                # Never parse, expose or wait for an error body; no redirects.
                raise MapDeliveryError(response.status, "request rejected")
            content_length = response.getheader("Content-Length")
            if content_length is not None and (not content_length.isdecimal() or int(content_length) > MAX_RESPONSE_BYTES):
                raise MapDeliveryError(response.status, "response size limit")
            body = bytearray()
            while not response.isclosed():
                state["socket"].settimeout(remaining())
                chunk = response.read1(min(64 * 1024, MAX_RESPONSE_BYTES + 1 - len(body)))
                remaining()
                if not chunk:
                    break
                body.extend(chunk)
                if len(body) > MAX_RESPONSE_BYTES:
                    raise MapDeliveryError(response.status, "response size limit")
            if content_length is not None and len(body) != int(content_length):
                raise MapDeliveryError(response.status, "incomplete acknowledgement")
            state["result"] = _acknowledgement(bytes(body), response.status, robot_id, expected, observed_at)
            remaining()
        except MapDeliveryError as error:
            state["error"] = error
        except Exception:
            # Callback, TLS, socket, protocol and parser exceptions may contain
            # credentials or response bytes. Return only the known status.
            state["error"] = MapDeliveryError(state["status"], "unconfirmed response")
        finally:
            try:
                _close(connection, state)
                if response is not None:
                    response.close()
            finally:
                done.set()

    # A single daemon worker bounds the caller even during slow DNS lookup,
    # authentication callbacks or drip-fed status/header lines. If cancellation
    # precedes connection completion, remaining() prevents a later HTTP send.
    worker = threading.Thread(target=attempt, name="aegiron-slam-map-attempt", daemon=True)
    worker.start()
    try:
        if not done.wait(max(0, deadline - time.monotonic())):
            cancelled.set()
            raise MapDeliveryError(state["status"], "deadline exceeded") from None
        if "error" in state:
            raise state["error"] from None
        return state["result"]
    finally:
        cancelled.set()
        _close(connection, state)
