"""Small, standard-library sender for AEGIRON's existing AI ingestion APIs.

Prepare one event once, persist it if needed, then deliver the same event on
every retry. Authentication is supplied by the caller; this module does not
log in, invent model output, or select an alert severity.
"""

from __future__ import annotations

import base64
import binascii
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from decimal import Decimal, ROUND_HALF_UP
from email.utils import parsedate_to_datetime
import http.client
import json
import math
import re
import time
from typing import Callable, Mapping
from urllib.parse import urlsplit


MAX_SNAPSHOT_BYTES = 2 * 1024 * 1024
MAX_RESPONSE_BYTES = 64 * 1024
MAX_PREPARED_BYTES = 3 * 1024 * 1024
_UUID = re.compile(r"^[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$")
_STAMP = re.compile(
    r"^(\d{4})-(\d{2})-(\d{2})[Tt](\d{2}):(\d{2}):(\d{2})"
    r"(?:\.(\d+))?([Zz]|[+-]\d{2}:\d{2})$"
)
_HEADER_NAME = re.compile(r"^[!#$%&'*+.^_`|~0-9A-Za-z-]+$")
_MESSAGE_ID = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$")
_JS_WHITESPACE = " \t\n\r\v\f\u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff"
_SEVERITIES = frozenset(("critical", "warning", "caution"))
_STATUSES = frozenset(("pending", "under-review", "verified", "false-positive"))
_DETECTION_KEYS = frozenset(("detectionId", "cameraId", "model", "objectType", "confidence", "severity", "detectedAt", "gps"))
_RUNTIME_AI_KEYS = frozenset(("inferenceEngine", "processingTimeMs", "objectsDetected", "inferenceLoadPercentage"))


class ClientValidationError(ValueError):
    """The local event or client configuration does not match the API contract."""


class DeliveryError(Exception):
    """A sanitized failure; snapshot failures expose the confirmed record IDs."""

    def __init__(self, stage: str, status: int | None, attempts: int,
                 detection_id: str | None = None, alert_id: str | None = None):
        self.stage = stage
        self.status = status
        self.attempts = attempts
        self.detection_id = detection_id
        self.alert_id = alert_id
        detail = "no HTTP confirmation" if status is None else f"HTTP {status}"
        super().__init__(f"{stage} delivery failed ({detail}, attempts={attempts}).")


def _invalid(name: str) -> None:
    raise ClientValidationError(f"Invalid {name}.") from None


def _object(value, allowed, required, name):
    if not isinstance(value, dict) or set(value) - set(allowed) or set(required) - set(value):
        _invalid(name)
    return value


def _uuid(value, name):
    if not isinstance(value, str) or not _UUID.fullmatch(value):
        _invalid(name)
    return value.lower()


def _text(value, maximum, name):
    if not isinstance(value, str) or any(ord(char) < 32 or ord(char) == 127 or 0xD800 <= ord(char) <= 0xDFFF for char in value):
        _invalid(name)
    result = value.strip(_JS_WHITESPACE)
    if not result or len(result.encode("utf-16-le")) // 2 > maximum:
        _invalid(name)
    return result


def _number(value, minimum, maximum, name):
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        _invalid(name)
    try:
        valid = math.isfinite(value) and minimum <= value <= maximum
    except (OverflowError, TypeError):
        valid = False
    if not valid:
        _invalid(name)
    return value


def _decimal(value, minimum, maximum, scale, name):
    value = _number(value, minimum, maximum, name)
    return float(Decimal(str(value)).quantize(Decimal(1).scaleb(-scale), rounding=ROUND_HALF_UP))


def _integer(value, minimum, maximum, name):
    if type(value) is not int or not minimum <= value <= maximum:
        _invalid(name)
    return value


def _timestamp(value, name, *, future_limit=False):
    match = _STAMP.fullmatch(value) if isinstance(value, str) and len(value) <= 100 else None
    if not match:
        _invalid(name)
    year, month, day, hour, minute, second, fraction, offset = match.groups()
    try:
        if offset.upper() == "Z":
            zone = timezone.utc
        else:
            hours, minutes = int(offset[1:3]), int(offset[4:6])
            if hours > 23 or minutes > 59:
                _invalid(name)
            sign = 1 if offset[0] == "+" else -1
            zone = timezone(sign * timedelta(hours=hours, minutes=minutes))
        # JavaScript Date and the database contract preserve milliseconds only.
        milliseconds = int(((fraction or "") + "000")[:3])
        parsed = datetime(int(year), int(month), int(day), int(hour), int(minute),
                          int(second), milliseconds * 1000, tzinfo=zone).astimezone(timezone.utc)
    except (ValueError, OverflowError):
        _invalid(name)
    if future_limit and parsed > datetime.now(timezone.utc) + timedelta(minutes=5):
        _invalid(name)
    return parsed.isoformat(timespec="milliseconds").replace("+00:00", "Z")


def _bounding_box(value):
    if value is None:
        return None
    _object(value, ("x", "y", "width", "height"), ("x", "y", "width", "height"), "boundingBox")
    result = {key: _number(value[key], 0, 1, f"boundingBox.{key}") for key in ("x", "y", "width", "height")}
    if result["width"] <= 0 or result["height"] <= 0 or Decimal(str(result["x"])) + Decimal(str(result["width"])) > 1 or Decimal(str(result["y"])) + Decimal(str(result["height"])) > 1:
        _invalid("boundingBox")
    return result


def _snapshot_bytes(encoded):
    if not isinstance(encoded, str) or not encoded or len(encoded) > 4 * math.ceil(MAX_SNAPSHOT_BYTES / 3):
        _invalid("snapshot.dataBase64")
    try:
        content = base64.b64decode(encoded, validate=True)
    except (ValueError, binascii.Error):
        _invalid("snapshot.dataBase64")
    if not content or len(content) > MAX_SNAPSHOT_BYTES or base64.b64encode(content).decode("ascii") != encoded:
        _invalid("snapshot.dataBase64")
    return content


def _normalize_detection(value):
    _object(value, _DETECTION_KEYS, _DETECTION_KEYS - {"gps"}, "detection")
    _object(value["model"], ("name", "version"), ("name", "version"), "model")
    if not isinstance(value["severity"], str) or value["severity"] not in _SEVERITIES:
        _invalid("severity")
    result = {
        "detectionId": _uuid(value["detectionId"], "detectionId"),
        "cameraId": _uuid(value["cameraId"], "cameraId"),
        "model": {"name": _text(value["model"]["name"], 100, "model.name"),
                  "version": _text(value["model"]["version"], 50, "model.version")},
        "objectType": _text(value["objectType"], 100, "objectType"),
        "confidence": _decimal(value["confidence"], 0, 1, 4, "confidence"),
        "severity": value["severity"],
        "detectedAt": _timestamp(value["detectedAt"], "detectedAt", future_limit=True),
    }
    gps = value.get("gps")
    if gps is None:
        result["gps"] = None
    else:
        _object(gps, ("latitude", "longitude", "altitudeM", "observedAt"), ("latitude", "longitude", "observedAt"), "gps")
        result["gps"] = {
            "latitude": _decimal(gps["latitude"], -90, 90, 6, "gps.latitude"),
            "longitude": _decimal(gps["longitude"], -180, 180, 6, "gps.longitude"),
            "altitudeM": None if gps.get("altitudeM") is None else _decimal(gps["altitudeM"], -999999.99, 999999.99, 2, "gps.altitudeM"),
            "observedAt": _timestamp(gps["observedAt"], "gps.observedAt", future_limit=True),
        }
    return result


def _normalize_snapshot(value, detected_at):
    if value is None:
        return None
    _object(value, ("mimeType", "dataBase64", "capturedAt", "boundingBox"), ("mimeType", "dataBase64", "capturedAt"), "snapshot")
    if not isinstance(value["mimeType"], str) or value["mimeType"] not in ("image/jpeg", "image/png"):
        _invalid("snapshot.mimeType")
    content = _snapshot_bytes(value["dataBase64"])
    # Only a cheap format preflight. The backend decodes and validates all pixels.
    if value["mimeType"] == "image/png" and not content.startswith(b"\x89PNG\r\n\x1a\n"):
        _invalid("snapshot image signature")
    if value["mimeType"] == "image/jpeg" and (len(content) < 4 or not content.startswith(b"\xff\xd8\xff") or not content.endswith(b"\xff\xd9")):
        _invalid("snapshot image signature")
    captured_at = _timestamp(value["capturedAt"], "snapshot.capturedAt", future_limit=True)
    if captured_at > detected_at:
        _invalid("snapshot.capturedAt")
    return {"mimeType": value["mimeType"], "dataBase64": value["dataBase64"],
            "capturedAt": captured_at, "boundingBox": _bounding_box(value.get("boundingBox"))}


def _json(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=True, allow_nan=False)


def _strict_json(value, name, maximum):
    if not isinstance(value, (str, bytes)):
        _invalid(name)
    try:
        if len(value.encode("utf-8") if isinstance(value, str) else value) > maximum:
            _invalid(name)
        def pairs(items):
            result = {}
            for key, item in items:
                if key in result:
                    _invalid(name)
                result[key] = item
            return result
        def constant(_):
            _invalid(name)
        return json.loads(value, object_pairs_hook=pairs, parse_constant=constant)
    except (ValueError, UnicodeError, RecursionError):
        _invalid(name)


@dataclass(frozen=True)
class PreparedDetection:
    """Immutable, normalized message; its repr never includes the image or payload."""

    robot_id: str
    detection_json: str = field(repr=False)
    snapshot_json: str | None = field(default=None, repr=False)

    def __post_init__(self):
        robot_id = _uuid(self.robot_id, "robotId")
        detection = _normalize_detection(_strict_json(self.detection_json, "detection JSON", 100 * 1024))
        snapshot = _normalize_snapshot(None if self.snapshot_json is None else _strict_json(self.snapshot_json, "snapshot JSON", MAX_PREPARED_BYTES), detection["detectedAt"])
        object.__setattr__(self, "robot_id", robot_id)
        object.__setattr__(self, "detection_json", _json(detection))
        object.__setattr__(self, "snapshot_json", None if snapshot is None else _json(snapshot))

    def to_json(self):
        """Persist this exact event (including its image), never authentication headers."""
        return _json({"version": 1, "robotId": self.robot_id,
                      "detection": json.loads(self.detection_json),
                      "snapshot": None if self.snapshot_json is None else json.loads(self.snapshot_json)})

    @classmethod
    def from_json(cls, value):
        record = _strict_json(value, "prepared event", MAX_PREPARED_BYTES)
        _object(record, ("version", "robotId", "detection", "snapshot"), ("version", "robotId", "detection", "snapshot"), "prepared event")
        if type(record["version"]) is not int or record["version"] != 1:
            _invalid("prepared version")
        return prepare_detection(record["robotId"], record["detection"], record["snapshot"])


def prepare_detection(robot_id, payload, snapshot=None):
    """Copy/validate one actual model result; never generate a delivery UUID."""
    robot_id = _uuid(robot_id, "robotId")
    detection = _normalize_detection(payload)
    normalized_snapshot = _normalize_snapshot(snapshot, detection["detectedAt"])
    return PreparedDetection(robot_id, _json(detection), None if normalized_snapshot is None else _json(normalized_snapshot))


def _normalize_runtime_telemetry(value):
    _object(value, ("source", "messageId", "observedAt", "data"),
            ("source", "messageId", "observedAt", "data"), "runtime telemetry")
    if value["source"] != "ai-worker":
        _invalid("runtime telemetry source")
    if not isinstance(value["messageId"], str) or not _MESSAGE_ID.fullmatch(value["messageId"]):
        _invalid("messageId")
    _object(value["data"], ("ai",), ("ai",), "runtime telemetry data")
    ai = value["data"]["ai"]
    _object(ai, _RUNTIME_AI_KEYS, _RUNTIME_AI_KEYS - {"inferenceLoadPercentage"}, "runtime AI measurements")
    measurements = {
        "inferenceEngine": _text(ai["inferenceEngine"], 100, "ai.inferenceEngine"),
        "processingTimeMs": _number(ai["processingTimeMs"], 0, 9_999_999.999, "ai.processingTimeMs"),
        "objectsDetected": _integer(ai["objectsDetected"], 0, 2_147_483_647, "ai.objectsDetected"),
    }
    if "inferenceLoadPercentage" in ai:
        measurements["inferenceLoadPercentage"] = _number(
            ai["inferenceLoadPercentage"], 0, 100, "ai.inferenceLoadPercentage")
    return {
        "source": "ai-worker", "messageId": value["messageId"],
        "observedAt": _timestamp(value["observedAt"], "observedAt", future_limit=True),
        "data": {"ai": measurements},
    }


@dataclass(frozen=True)
class PreparedTelemetry:
    """One completed frame's immutable measurements, without authentication."""

    robot_id: str
    telemetry_json: str = field(repr=False)

    def __post_init__(self):
        robot_id = _uuid(self.robot_id, "robotId")
        telemetry = _normalize_runtime_telemetry(
            _strict_json(self.telemetry_json, "telemetry JSON", 100 * 1024))
        object.__setattr__(self, "robot_id", robot_id)
        object.__setattr__(self, "telemetry_json", _json(telemetry))

    def to_json(self):
        """Serialize this observation's identity and body for caller-managed retry."""
        return _json({"version": 1, "robotId": self.robot_id,
                      "telemetry": json.loads(self.telemetry_json)})

    @classmethod
    def from_json(cls, value):
        record = _strict_json(value, "prepared telemetry", 100 * 1024)
        _object(record, ("version", "robotId", "telemetry"),
                ("version", "robotId", "telemetry"), "prepared telemetry")
        if type(record["version"]) is not int or record["version"] != 1:
            _invalid("prepared telemetry version")
        return cls(record["robotId"], _json(record["telemetry"]))


def prepare_runtime_telemetry(robot_id, *, message_id, observed_at, inference_engine,
                              processing_time_ms, objects_detected,
                              inference_load_percentage=None):
    """Prepare actual measurements from one completed frame, including zero objects.

    The caller chooses message_id once and supplies that frame's completion time,
    actual inference engine, elapsed milliseconds, and detected object count.
    This function does not create detections, alerts, IDs, or observation times.
    """
    ai = {"inferenceEngine": inference_engine, "processingTimeMs": processing_time_ms,
          "objectsDetected": objects_detected}
    if inference_load_percentage is not None:
        ai["inferenceLoadPercentage"] = inference_load_percentage
    payload = {"source": "ai-worker", "messageId": message_id,
               "observedAt": observed_at, "data": {"ai": ai}}
    return PreparedTelemetry(robot_id, _json(_normalize_runtime_telemetry(payload)))


@dataclass(frozen=True)
class HttpResponse:
    status: int
    headers: Mapping[str, str] = field(repr=False)
    body: bytes = field(repr=False)


@dataclass(frozen=True)
class DeliveryResult:
    detection_id: str
    alert_id: str
    detection_was_created: bool
    snapshot_media_id: str | None = None
    snapshot_was_created: bool | None = None


@dataclass(frozen=True)
class TelemetryDeliveryResult:
    telemetry_id: int
    observed_at: str
    received_at: str
    was_created: bool


class _InvalidResponse(Exception):
    pass


def _http_transport(method, url, headers, body, timeout_seconds):
    parsed = urlsplit(url)
    connection_class = http.client.HTTPSConnection if parsed.scheme == "https" else http.client.HTTPConnection
    connection = connection_class(parsed.hostname, parsed.port, timeout=timeout_seconds)
    try:
        connection.request(method, parsed.path, body=body, headers=headers)
        response = connection.getresponse()
        status, response_headers = response.status, dict(response.getheaders())
        # Error bodies are unused: keep the known status even if its body stalls.
        if status not in (200, 201):
            return HttpResponse(status, response_headers, b"")
        content = response.read(MAX_RESPONSE_BYTES + 1)
        if len(content) > MAX_RESPONSE_BYTES:
            raise _InvalidResponse()
        return HttpResponse(status, response_headers, content)
    finally:
        connection.close()


def _response_json(response):
    if type(response.status) is not int or not isinstance(response.body, bytes) or len(response.body) > MAX_RESPONSE_BYTES:
        raise _InvalidResponse()
    content_type = next((value for key, value in response.headers.items() if isinstance(key, str) and key.lower() == "content-type"), "")
    if not isinstance(content_type, str) or content_type.split(";", 1)[0].strip().lower() != "application/json":
        raise _InvalidResponse()
    return _strict_json(response.body, "response JSON", MAX_RESPONSE_BYTES)


def _valid_detection_response(response, expected):
    result = _response_json(response)
    _object(result, ("wasCreated", "detection"), ("wasCreated", "detection"), "detection response")
    if type(result["wasCreated"]) is not bool or result["wasCreated"] != (response.status == 201):
        raise _InvalidResponse()
    row = result["detection"]
    _object(row, ("id", "publicId", "camera", "model", "objectType", "confidence", "detectedAt", "receivedAt", "gps", "alert"), ("id", "publicId", "camera", "model", "objectType", "confidence", "detectedAt", "receivedAt", "gps", "alert"), "detection response")
    detection_id = _uuid(row["id"], "response detection ID")
    if row["publicId"] != f"DET-{expected['detectionId']}" or row["objectType"] != expected["objectType"]:
        raise _InvalidResponse()
    _object(row["camera"], ("id", "code", "name"), ("id", "code", "name"), "response camera")
    if _uuid(row["camera"]["id"], "response camera ID") != expected["cameraId"]:
        raise _InvalidResponse()
    _text(row["camera"]["code"], 100, "response camera code")
    _text(row["camera"]["name"], 100, "response camera name")
    if row["model"] != expected["model"] or _number(row["confidence"], 0, 1, "response confidence") != expected["confidence"]:
        raise _InvalidResponse()
    if _timestamp(row["detectedAt"], "response detectedAt") != expected["detectedAt"]:
        raise _InvalidResponse()
    _timestamp(row["receivedAt"], "response receivedAt")
    gps = row["gps"]
    if expected["gps"] is None:
        if gps is not None:
            raise _InvalidResponse()
    else:
        _object(gps, ("latitude", "longitude", "altitudeM", "observedAt"), ("latitude", "longitude", "altitudeM", "observedAt"), "response GPS")
        for name, minimum, maximum in (("latitude", -90, 90), ("longitude", -180, 180)):
            if _number(gps[name], minimum, maximum, f"response GPS {name}") != expected["gps"][name]:
                raise _InvalidResponse()
        if gps["altitudeM"] is not None:
            _number(gps["altitudeM"], -999999.99, 999999.99, "response GPS altitude")
        if gps["altitudeM"] != expected["gps"]["altitudeM"] or _timestamp(gps["observedAt"], "response GPS observedAt") != expected["gps"]["observedAt"]:
            raise _InvalidResponse()
    alert = row["alert"]
    _object(alert, ("id", "publicId", "status", "severity", "createdAt"), ("id", "publicId", "status", "severity", "createdAt"), "response alert")
    alert_id = _uuid(alert["id"], "response alert ID")
    if alert["publicId"] != f"ALT-{expected['detectionId']}" or alert["severity"] != expected["severity"] or not isinstance(alert["status"], str) or alert["status"] not in _STATUSES:
        raise _InvalidResponse()
    if response.status == 201 and alert["status"] != "pending":
        raise _InvalidResponse()
    _timestamp(alert["createdAt"], "response alert createdAt")
    return detection_id, alert_id, result["wasCreated"]


def _valid_snapshot_response(response, expected, detection_id):
    result = _response_json(response)
    _object(result, ("wasCreated", "detectionId", "media", "boundingBox"), ("wasCreated", "detectionId", "media", "boundingBox"), "snapshot response")
    if type(result["wasCreated"]) is not bool or result["wasCreated"] != (response.status == 201) or _uuid(result["detectionId"], "response detection ID") != detection_id:
        raise _InvalidResponse()
    media = result["media"]
    _object(media, ("id", "mimeType", "byteSize", "widthPx", "heightPx", "capturedAt", "previewAvailable"), ("id", "mimeType", "byteSize", "widthPx", "heightPx", "capturedAt", "previewAvailable"), "response media")
    media_id = _uuid(media["id"], "response media ID")
    if media["mimeType"] != expected["mimeType"] or type(media["byteSize"]) is not int or media["byteSize"] != len(_snapshot_bytes(expected["dataBase64"])) or media["previewAvailable"] is not True:
        raise _InvalidResponse()
    for key in ("widthPx", "heightPx"):
        if type(media[key]) is not int or not 1 <= media[key] <= 4096:
            raise _InvalidResponse()
    if media["widthPx"] * media["heightPx"] > 16_777_216 or _timestamp(media["capturedAt"], "response capturedAt") != expected["capturedAt"] or _bounding_box(result["boundingBox"]) != expected["boundingBox"]:
        raise _InvalidResponse()
    return media_id, result["wasCreated"]


def _valid_telemetry_response(response, expected):
    result = _response_json(response)
    _object(result, ("telemetry",), ("telemetry",), "telemetry response")
    row = result["telemetry"]
    if not isinstance(row, dict) or not {"id", "observedAt", "receivedAt", "ai"}.issubset(row):
        raise _InvalidResponse()
    telemetry_id = _integer(row["id"], 1, 2_147_483_647, "response telemetry ID")
    observed_at = _timestamp(row["observedAt"], "response observedAt")
    received_at = _timestamp(row["receivedAt"], "response receivedAt")
    if observed_at != expected["observedAt"]:
        raise _InvalidResponse()
    ai = row["ai"]
    _object(ai, _RUNTIME_AI_KEYS, _RUNTIME_AI_KEYS - {"inferenceLoadPercentage"}, "response AI measurements")
    measurements = expected["data"]["ai"]
    if (_text(ai["inferenceEngine"], 100, "response inferenceEngine") != measurements["inferenceEngine"] or
            _integer(ai["objectsDetected"], 0, 2_147_483_647, "response objectsDetected") != measurements["objectsDetected"]):
        raise _InvalidResponse()
    # PostgreSQL stores processing time to three decimal places. Compare that
    # precision, preserving the original prepared number on every request.
    if (_decimal(ai["processingTimeMs"], 0, 9_999_999.999, 3, "response processingTimeMs") !=
            _decimal(measurements["processingTimeMs"], 0, 9_999_999.999, 3, "processingTimeMs")):
        raise _InvalidResponse()
    expected_load = measurements.get("inferenceLoadPercentage")
    received_load = ai.get("inferenceLoadPercentage")
    if expected_load is None:
        if received_load is not None:
            raise _InvalidResponse()
    elif (_decimal(received_load, 0, 100, 2, "response inferenceLoadPercentage") !=
          _decimal(expected_load, 0, 100, 2, "inferenceLoadPercentage")):
        raise _InvalidResponse()
    return TelemetryDeliveryResult(telemetry_id, observed_at, received_at, response.status == 201)


class AegironAiClient:
    """Deliver one prepared result and its optional evidence using existing auth.

    timeout_seconds limits each blocking socket operation, not total wall time.
    A steadily arriving response may take longer; DNS lookup is not bounded by
    this timeout. Each stage makes at most max_attempts requests.
    """

    def __init__(self, base_url, auth_headers: Callable[[], Mapping[str, str]],
                 timeout_seconds=8, max_attempts=3, transport=None, sleep=None):
        if not isinstance(base_url, str) or any(ord(char) < 33 for char in base_url) or any(char in base_url for char in "?#\\"):
            _invalid("base_url")
        try:
            parsed = urlsplit(base_url)
            valid = parsed.scheme in ("http", "https") and parsed.hostname and parsed.username is None and parsed.password is None and parsed.path in ("", "/") and not parsed.query and not parsed.fragment and parsed.port != 0
        except ValueError:
            _invalid("base_url")
        if not valid or not callable(auth_headers):
            _invalid("base_url or auth_headers")
        self.base_url = base_url.rstrip("/")
        self.timeout_seconds = _number(timeout_seconds, 0.01, 120, "timeout_seconds")
        if type(max_attempts) is not int or not 1 <= max_attempts <= 10:
            _invalid("max_attempts")
        if transport is not None and not callable(transport) or sleep is not None and not callable(sleep):
            _invalid("transport or sleep")
        self.max_attempts = max_attempts
        self._auth_headers = auth_headers
        self._transport = transport or _http_transport
        self._sleep = sleep or time.sleep

    def _headers(self):
        try:
            supplied = self._auth_headers()
            if not isinstance(supplied, Mapping):
                raise ValueError()
            headers = {}
            forbidden = {"host", "content-length", "content-type", "accept", "transfer-encoding", "connection", "proxy-authorization", "proxy-connection"}
            for key, value in supplied.items():
                if not isinstance(key, str) or not _HEADER_NAME.fullmatch(key) or key.lower() in forbidden or key.lower() in {previous.lower() for previous in headers} or not isinstance(value, str) or not value or any(ord(char) < 32 or ord(char) > 255 or ord(char) == 127 for char in value):
                    raise ValueError()
                headers[key] = value
            if not any(key.lower() in ("cookie", "authorization") for key in headers):
                raise ValueError()
            return {**headers, "Content-Type": "application/json", "Accept": "application/json"}
        except Exception:
            # Never propagate credentials or a credential-bearing provider exception.
            raise ClientValidationError("Invalid authentication headers.") from None

    def _delay(self, response, attempt):
        delay = min(0.25 * (2 ** (attempt - 1)), 2)
        if response is not None:
            value = next((value for key, value in response.headers.items() if isinstance(key, str) and key.lower() == "retry-after"), None)
            if isinstance(value, str):
                try:
                    if re.fullmatch(r"\d+", value.strip()):
                        requested = float(value)
                    else:
                        date = parsedate_to_datetime(value)
                        if date.tzinfo is None:
                            date = date.replace(tzinfo=timezone.utc)
                        requested = (date - datetime.now(timezone.utc)).total_seconds()
                    if math.isfinite(requested):
                        delay = max(delay, min(max(requested, 0), 5))
                except (ValueError, TypeError, OverflowError):
                    pass
        self._sleep(delay)

    def _request(self, stage, path, body, validator, detection_id=None, alert_id=None):
        body_bytes = body.encode("utf-8")
        for attempt in range(1, self.max_attempts + 1):
            try:
                headers = self._headers()
            except ClientValidationError:
                raise DeliveryError(stage, None, attempt, detection_id, alert_id) from None
            response = None
            try:
                response = self._transport("POST", self.base_url + path, headers, body_bytes, self.timeout_seconds)
            except (TimeoutError, OSError, http.client.RemoteDisconnected, http.client.IncompleteRead):
                if attempt < self.max_attempts:
                    self._delay(None, attempt)
                    continue
                raise DeliveryError(stage, None, attempt, detection_id, alert_id) from None
            except Exception:
                raise DeliveryError(stage, None, attempt, detection_id, alert_id) from None
            try:
                if not isinstance(response, HttpResponse) or type(response.status) is not int or not 100 <= response.status <= 599 or not isinstance(response.headers, Mapping) or not isinstance(response.body, bytes) or len(response.body) > MAX_RESPONSE_BYTES:
                    raise _InvalidResponse()
                if response.status in (200, 201):
                    return validator(response), attempt
                transient = response.status in (408, 429) or 500 <= response.status <= 599
            except Exception:
                raise DeliveryError(stage, response.status if isinstance(response, HttpResponse) and type(response.status) is int else None, attempt, detection_id, alert_id) from None
            if transient and attempt < self.max_attempts:
                self._delay(response, attempt)
                continue
            raise DeliveryError(stage, response.status, attempt, detection_id, alert_id) from None
        raise AssertionError("Unreachable delivery state.")

    def deliver(self, prepared):
        """Return success only after all requested stages receive validated responses."""
        if not isinstance(prepared, PreparedDetection):
            _invalid("prepared event")
        detection = json.loads(prepared.detection_json)
        confirmed, _ = self._request("detection", f"/api/robots/{prepared.robot_id}/detections", prepared.detection_json, lambda response: _valid_detection_response(response, detection))
        detection_id, alert_id, was_created = confirmed
        if prepared.snapshot_json is None:
            return DeliveryResult(detection_id, alert_id, was_created)
        snapshot = json.loads(prepared.snapshot_json)
        saved, _ = self._request("snapshot", f"/api/robots/{prepared.robot_id}/detections/{detection_id}/snapshot", prepared.snapshot_json, lambda response: _valid_snapshot_response(response, snapshot, detection_id), detection_id, alert_id)
        media_id, snapshot_created = saved
        return DeliveryResult(detection_id, alert_id, was_created, media_id, snapshot_created)

    def send_runtime_telemetry(self, prepared):
        """Send one prepared frame observation; retries retain its exact identity."""
        if not isinstance(prepared, PreparedTelemetry):
            _invalid("prepared telemetry")
        telemetry = json.loads(prepared.telemetry_json)
        confirmed, _ = self._request(
            "runtime telemetry", f"/api/robots/{prepared.robot_id}/telemetry/samples",
            prepared.telemetry_json,
            lambda response: _valid_telemetry_response(response, telemetry))
        return confirmed
