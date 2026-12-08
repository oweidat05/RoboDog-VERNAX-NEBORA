"""Local-only sender tests: no live model, database, account or credentials."""

import base64
import copy
from dataclasses import FrozenInstanceError
from decimal import Decimal, ROUND_HALF_UP
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import socket
import struct
import sys
import threading
import time
import unittest
import zlib

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from aegiron_ai_client import (  # noqa: E402
    AegironAiClient,
    ClientValidationError,
    DeliveryError,
    HttpResponse,
    PreparedDetection,
    prepare_detection,
)


ROBOT_ID = "00000000-0000-4000-8000-000000000001"
CAMERA_ID = "00000000-0000-4000-8000-000000000002"
EVENT_ID = "00000000-0000-4000-8000-000000000003"
DETECTION_ID = "00000000-0000-4000-8000-000000000004"
ALERT_ID = "00000000-0000-4000-8000-000000000005"
MEDIA_ID = "00000000-0000-4000-8000-000000000006"
OTHER_ID = "00000000-0000-4000-8000-000000000007"
DETECTED_AT = "2026-09-29T12:00:01.000Z"
CAPTURED_AT = "2026-09-29T12:00:00.000Z"
RECEIVED_AT = "2026-09-29T12:00:02.000Z"
BASE_URL = "http://127.0.0.1:3000"


def png_bytes():
    """A valid one-pixel RGB PNG generated without image dependencies."""
    def chunk(kind, data):
        return (struct.pack(">I", len(data)) + kind + data
                + struct.pack(">I", zlib.crc32(kind + data) & 0xffffffff))
    return (b"\x89PNG\r\n\x1a\n"
            + chunk(b"IHDR", struct.pack(">IIBBBBB", 1, 1, 8, 2, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(b"\x00\x20\x40\x60"))
            + chunk(b"IEND", b""))


def payload():
    return {
        "detectionId": EVENT_ID,
        "cameraId": CAMERA_ID,
        "model": {"name": "fixture-model", "version": "1"},
        "objectType": "fixture-object",
        "confidence": 0.89123,
        "detectedAt": DETECTED_AT,
        "severity": "warning",
        "gps": {
            "latitude": 31.9539494,
            "longitude": 35.9106354,
            "altitudeM": 760.555,
            "observedAt": CAPTURED_AT,
        },
    }


def snapshot():
    return {
        "mimeType": "image/png",
        "dataBase64": base64.b64encode(png_bytes()).decode("ascii"),
        "capturedAt": CAPTURED_AT,
        "boundingBox": {"x": 0.25, "y": 0.125, "width": 0.5, "height": 0.75},
    }


def rounded(value, places):
    return float(Decimal(str(value)).quantize(Decimal(1).scaleb(-places),
                                             rounding=ROUND_HALF_UP))


def detection_body(prepared=None, created=True, status="pending"):
    data = json.loads(prepared.detection_json) if prepared else payload()
    gps = data.get("gps")
    return {
        "wasCreated": created,
        "detection": {
            "id": DETECTION_ID,
            "publicId": "DET-" + data["detectionId"].lower(),
            "camera": {"id": data["cameraId"].lower(), "code": "CAM-TEST", "name": "Test Camera"},
            "model": {"name": data["model"]["name"].strip(), "version": data["model"]["version"].strip()},
            "objectType": data["objectType"].strip(),
            "confidence": rounded(data["confidence"], 4),
            "detectedAt": DETECTED_AT,
            "receivedAt": RECEIVED_AT,
            "gps": None if gps is None else {
                "latitude": rounded(gps["latitude"], 6),
                "longitude": rounded(gps["longitude"], 6),
                "altitudeM": None if gps.get("altitudeM") is None else rounded(gps["altitudeM"], 2),
                "observedAt": CAPTURED_AT,
            },
            "alert": {
                "id": ALERT_ID, "publicId": "ALT-" + data["detectionId"].lower(),
                "status": status, "severity": data["severity"], "createdAt": RECEIVED_AT,
            },
        },
    }


def snapshot_body(prepared=None, created=True):
    data = json.loads(prepared.snapshot_json) if prepared else snapshot()
    return {
        "wasCreated": created, "detectionId": DETECTION_ID,
        "media": {
            "id": MEDIA_ID, "mimeType": data["mimeType"],
            "byteSize": len(base64.b64decode(data["dataBase64"])),
            "widthPx": 1, "heightPx": 1, "capturedAt": CAPTURED_AT,
            "previewAvailable": True,
        },
        "boundingBox": data.get("boundingBox"),
    }


def response(body, status=200, headers=None):
    return HttpResponse(status, headers or {"Content-Type": "application/json"},
                        json.dumps(body, separators=(",", ":")).encode("utf-8"))


class ScriptedTransport:
    def __init__(self, *actions):
        self.actions = list(actions)
        self.calls = []

    def __call__(self, method, url, headers, body, timeout_seconds):
        self.calls.append((method, url, dict(headers), body, timeout_seconds))
        if not self.actions:
            raise AssertionError("Unexpected transport request")
        action = self.actions.pop(0)
        if isinstance(action, BaseException):
            raise action
        return action


class SenderTests(unittest.TestCase):
    def client(self, transport, **kwargs):
        self.sleeps = []
        return AegironAiClient(BASE_URL, lambda: {"Cookie": "fixture_session=value"},
                               transport=transport, sleep=self.sleeps.append, **kwargs)

    def test_committed_detection_lost_reply_reuses_exact_identity_and_bytes(self):
        prepared = prepare_detection(ROBOT_ID, payload())
        transport = ScriptedTransport(TimeoutError("lost reply"),
                                      response(detection_body(prepared, created=False)))
        result = self.client(transport).deliver(prepared)
        self.assertEqual(result.detection_id, DETECTION_ID)
        self.assertEqual(result.alert_id, ALERT_ID)
        self.assertFalse(result.detection_was_created)
        self.assertEqual(len(transport.calls), 2)
        self.assertEqual(transport.calls[0][3], transport.calls[1][3])
        self.assertEqual(json.loads(transport.calls[0][3])["detectionId"], EVENT_ID)
        self.assertEqual(transport.calls[0][1], BASE_URL + "/api/robots/" + ROBOT_ID + "/detections")
        self.assertEqual(self.sleeps, [0.25])

    def test_snapshot_retry_uses_internal_detection_id_and_never_reposts_detection(self):
        prepared = prepare_detection(ROBOT_ID, payload(), snapshot())
        transport = ScriptedTransport(response(detection_body(prepared), 201),
                                      OSError("reply lost"), response(snapshot_body(prepared, False)))
        result = self.client(transport).deliver(prepared)
        self.assertEqual(result.snapshot_media_id, MEDIA_ID)
        self.assertFalse(result.snapshot_was_created)
        self.assertEqual(len(transport.calls), 3)
        self.assertTrue(transport.calls[1][1].endswith("/detections/" + DETECTION_ID + "/snapshot"))
        self.assertNotIn(EVENT_ID, transport.calls[1][1])
        self.assertEqual(transport.calls[1][3], transport.calls[2][3])

    def test_snapshot_conflict_exposes_partial_record_and_stops_without_new_event(self):
        prepared = prepare_detection(ROBOT_ID, payload(), snapshot())
        transport = ScriptedTransport(response(detection_body(prepared), 201),
                                      response({"error": {"message": "fixture conflict"}}, 409))
        with self.assertRaises(DeliveryError) as caught:
            self.client(transport).deliver(prepared)
        error = caught.exception
        self.assertEqual((error.stage, error.status, error.attempts), ("snapshot", 409, 1))
        self.assertEqual((error.detection_id, error.alert_id), (DETECTION_ID, ALERT_ID))
        self.assertEqual(len(transport.calls), 2)
        self.assertEqual(self.sleeps, [])

    def test_authentication_and_permission_failures_are_terminal(self):
        prepared = prepare_detection(ROBOT_ID, payload())
        for status in (401, 403):
            with self.subTest(status=status):
                transport = ScriptedTransport(response({"error": {"code": "DENIED"}}, status))
                with self.assertRaises(DeliveryError) as caught:
                    self.client(transport).deliver(prepared)
                self.assertEqual(caught.exception.status, status)
                self.assertEqual(caught.exception.attempts, 1)
                self.assertEqual(len(transport.calls), 1)
                self.assertEqual(self.sleeps, [])

    def test_retry_after_is_bounded_and_auth_provider_is_called_per_attempt(self):
        prepared = prepare_detection(ROBOT_ID, payload())
        transport = ScriptedTransport(response({}, 429, {"Retry-After": "999999"}),
                                      response(detection_body(prepared), 201))
        headers_used = []
        def auth():
            headers_used.append(len(headers_used) + 1)
            return {"Cookie": "fixture=" + str(headers_used[-1])}
        self.sleeps = []
        result = AegironAiClient(BASE_URL, auth, transport=transport,
                                sleep=self.sleeps.append).deliver(prepared)
        self.assertEqual(result.detection_id, DETECTION_ID)
        self.assertEqual(self.sleeps, [5.0])
        self.assertEqual(headers_used, [1, 2])
        self.assertNotEqual(transport.calls[0][2]["Cookie"], transport.calls[1][2]["Cookie"])

    def test_retryable_http_statuses_stop_at_configured_attempt_limit(self):
        prepared = prepare_detection(ROBOT_ID, payload())
        for status in (408, 429, 500, 503):
            with self.subTest(status=status):
                transport = ScriptedTransport(*(response({}, status) for _ in range(3)))
                with self.assertRaises(DeliveryError) as caught:
                    self.client(transport, max_attempts=3).deliver(prepared)
                self.assertEqual((caught.exception.status, caught.exception.attempts), (status, 3))
                self.assertEqual(len(transport.calls), 3)
                self.assertEqual(self.sleeps, [0.25, 0.5])

    def test_timeout_failure_sanitizes_provider_secrets_and_keeps_retry_identity(self):
        prepared = prepare_detection(ROBOT_ID, payload())
        secret = "private-fixture-session-value"
        transport = ScriptedTransport(*(OSError(secret) for _ in range(2)))
        with self.assertRaises(DeliveryError) as caught:
            self.client(transport, max_attempts=2).deliver(prepared)
        self.assertNotIn(secret, str(caught.exception))
        self.assertIsNone(caught.exception.__cause__)
        self.assertEqual(len(transport.calls), 2)
        self.assertEqual(transport.calls[0][3], transport.calls[1][3])

    def test_malformed_success_and_wrong_record_identity_are_terminal(self):
        prepared = prepare_detection(ROBOT_ID, payload())
        wrong_public = detection_body(prepared)
        wrong_public["detection"]["publicId"] = "DET-" + OTHER_ID
        wrong_camera = detection_body(prepared)
        wrong_camera["detection"]["camera"]["id"] = OTHER_ID
        wrong_alert = detection_body(prepared)
        wrong_alert["detection"]["alert"]["publicId"] = "ALT-" + OTHER_ID
        incomplete = {"wasCreated": True, "detection": {"id": DETECTION_ID}}
        candidates = [HttpResponse(200, {}, b"not json"), response(wrong_public),
                      response(wrong_camera), response(wrong_alert), response(incomplete)]
        for reply in candidates:
            with self.subTest(body=reply.body[:80]):
                transport = ScriptedTransport(reply)
                with self.assertRaises(DeliveryError):
                    self.client(transport).deliver(prepared)
                self.assertEqual(len(transport.calls), 1)
                self.assertEqual(self.sleeps, [])

    def test_success_cannot_confirm_different_values_or_non_boolean_creation_flag(self):
        prepared = prepare_detection(ROBOT_ID, payload())
        variants = []
        for mutation in (
            lambda r: r.update(wasCreated=1),
            lambda r: r["detection"].update(confidence=True),
            lambda r: r["detection"].update(confidence=0.1234),
            lambda r: r["detection"]["gps"].update(latitude=0),
            lambda r: r["detection"]["alert"].update(status="unknown"),
        ):
            data = detection_body(prepared)
            mutation(data)
            variants.append(data)
        for data in variants:
            with self.subTest(data=data):
                transport = ScriptedTransport(response(data))
                with self.assertRaises(DeliveryError):
                    self.client(transport).deliver(prepared)
                self.assertEqual(len(transport.calls), 1)

    def test_server_rounded_values_and_already_reviewed_status_are_accepted(self):
        prepared = prepare_detection(ROBOT_ID, payload())
        for state in ("pending", "under-review", "verified", "false-positive"):
            with self.subTest(status=state):
                transport = ScriptedTransport(response(detection_body(prepared, False, state)))
                result = self.client(transport).deliver(prepared)
                self.assertEqual((result.detection_id, result.alert_id), (DETECTION_ID, ALERT_ID))
                self.assertFalse(result.detection_was_created)

    def test_snapshot_success_requires_matching_internal_id_and_evidence(self):
        prepared = prepare_detection(ROBOT_ID, payload(), snapshot())
        for mutate in (
            lambda r: r.update(detectionId=OTHER_ID),
            lambda r: r["media"].update(byteSize=99),
            lambda r: r["media"].update(mimeType="image/jpeg"),
            lambda r: r["media"].update(previewAvailable=False),
            lambda r: r.update(boundingBox=None),
            lambda r: r["media"].update(widthPx=True),
        ):
            data = snapshot_body(prepared)
            mutate(data)
            transport = ScriptedTransport(response(detection_body(prepared), 201), response(data, 201))
            with self.subTest(data=data), self.assertRaises(DeliveryError) as caught:
                self.client(transport).deliver(prepared)
            self.assertEqual(caught.exception.stage, "snapshot")
            self.assertEqual(caught.exception.detection_id, DETECTION_ID)
            self.assertEqual(len(transport.calls), 2)

    def test_prepared_data_is_detached_immutable_and_survives_restart(self):
        data = payload()
        image = snapshot()
        prepared = prepare_detection(ROBOT_ID, data, image)
        serialized = prepared.to_json()
        data["detectionId"] = OTHER_ID
        data["model"]["name"] = "mutated"
        image["boundingBox"]["x"] = 0.99
        image["dataBase64"] = "changed"
        self.assertEqual(prepared.to_json(), serialized)
        with self.assertRaises(FrozenInstanceError):
            prepared.robot_id = OTHER_ID
        restored = PreparedDetection.from_json(serialized)
        self.assertEqual(restored, prepared)
        self.assertEqual(restored.to_json(), serialized)
        transport = ScriptedTransport(response(detection_body(restored, False)),
                                      response(snapshot_body(restored, False)))
        self.client(transport).deliver(restored)
        self.assertEqual(transport.calls[0][3], prepared.detection_json.encode("utf-8"))
        self.assertEqual(transport.calls[1][3], prepared.snapshot_json.encode("utf-8"))
        self.assertNotIn("Cookie", serialized)

    def test_serialization_revalidates_corruption_and_direct_constructor_cannot_bypass(self):
        prepared = prepare_detection(ROBOT_ID, payload(), snapshot())
        envelope = json.loads(prepared.to_json())
        candidates = []
        for change in (
            lambda r: r.update(version=2),
            lambda r: r.update(robotId="broken"),
            lambda r: r["detection"].update(confidence=True),
            lambda r: r["snapshot"].update(dataBase64="not base64"),
        ):
            value = copy.deepcopy(envelope)
            change(value)
            candidates.append(json.dumps(value))
        for serialized in candidates:
            with self.subTest(serialized=serialized[:90]), self.assertRaises(ClientValidationError):
                PreparedDetection.from_json(serialized)
        transport = ScriptedTransport()
        with self.assertRaises(ClientValidationError):
            self.client(transport).deliver(PreparedDetection("invalid", "{}", None))
        self.assertEqual(transport.calls, [])

    def test_invalid_detection_never_sends_a_request(self):
        for change in (
            lambda r: r.update(confidence=True),
            lambda r: r.update(confidence=1.1),
            lambda r: r.update(confidence=float("nan")),
            lambda r: r.update(cameraId="not-a-uuid"),
            lambda r: r.update(detectionId="not-a-uuid"),
            lambda r: r.update(detectedAt="2026-09-29T12:00:01"),
            lambda r: r.update(severity="critical\x00"),
            lambda r: r.update(status="pending"),
            lambda r: r.update(gps={"latitude": 31, "observedAt": CAPTURED_AT}),
            lambda r: r["gps"].update(latitude=True),
        ):
            data = payload()
            change(data)
            with self.subTest(data=data), self.assertRaises(ClientValidationError):
                prepare_detection(ROBOT_ID, data)

    def test_invalid_snapshot_is_rejected_before_detection_post(self):
        for change in (
            lambda r: r.update(mimeType="image/gif"),
            lambda r: r.update(dataBase64="not base64"),
            lambda r: r.update(dataBase64=base64.b64encode(b"not PNG").decode("ascii")),
            lambda r: r.update(dataBase64=base64.b64encode(b"x" * (2 * 1024 * 1024 + 1)).decode("ascii")),
            lambda r: r.update(capturedAt="2026-09-29T12:00:02.000Z"),
            lambda r: r["boundingBox"].update(x=0.9),
            lambda r: r["boundingBox"].update(width=True),
        ):
            image = snapshot()
            change(image)
            with self.subTest(size=len(image["dataBase64"])), self.assertRaises(ClientValidationError):
                prepare_detection(ROBOT_ID, payload(), image)


class QuietServer(ThreadingHTTPServer):
    daemon_threads = True


class LocalTransportTests(unittest.TestCase):
    def start_server(self, callback):
        calls = []
        class Handler(BaseHTTPRequestHandler):
            def do_POST(handler):
                calls.append((handler.path, dict(handler.headers)))
                handler.request_body = handler.rfile.read(
                    int(handler.headers.get("Content-Length", "0")))
                try:
                    callback(handler)
                except (BrokenPipeError, ConnectionResetError):
                    pass

            def do_GET(handler):
                calls.append((handler.path, dict(handler.headers)))
                callback(handler)

            def log_message(handler, *args):
                pass
        server = QuietServer(("127.0.0.1", 0), Handler)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        return "http://127.0.0.1:" + str(server.server_port), calls

    @staticmethod
    def send_json(handler, body, status):
        content = json.dumps(body, separators=(",", ":")).encode("utf-8")
        handler.send_response(status)
        handler.send_header("Content-Type", "application/json")
        handler.send_header("Content-Length", str(len(content)))
        handler.end_headers()
        handler.wfile.write(content)

    def test_real_http_delivers_detection_then_exact_snapshot_to_internal_id(self):
        prepared = prepare_detection(ROBOT_ID, payload(), snapshot())
        detection_path = "/api/robots/" + ROBOT_ID + "/detections"
        snapshot_path = detection_path + "/" + DETECTION_ID + "/snapshot"
        received = []

        def accept(handler):
            received.append((handler.path, handler.request_body))
            if handler.path == detection_path:
                self.send_json(handler, detection_body(prepared), 201)
            elif handler.path == snapshot_path:
                self.send_json(handler, snapshot_body(prepared), 201)
            else:
                self.send_json(handler, {"error": "unexpected path"}, 404)

        origin, calls = self.start_server(accept)
        result = AegironAiClient(origin, lambda: {"Cookie": "fixture=value"},
                                timeout_seconds=1, max_attempts=1).deliver(prepared)

        self.assertEqual([path for path, _ in received],
                         [detection_path, snapshot_path])
        self.assertEqual(received[0][1], prepared.detection_json.encode("utf-8"))
        self.assertEqual(received[1][1], prepared.snapshot_json.encode("utf-8"))
        frame = json.loads(received[1][1])
        self.assertEqual(base64.b64decode(frame["dataBase64"]), png_bytes())
        self.assertEqual(frame["boundingBox"], snapshot()["boundingBox"])
        self.assertEqual(result.detection_id, DETECTION_ID)
        self.assertEqual(result.alert_id, ALERT_ID)
        self.assertEqual(result.snapshot_media_id, MEDIA_ID)
        self.assertTrue(result.detection_was_created)
        self.assertTrue(result.snapshot_was_created)
        self.assertEqual(len(calls), 2)
        for _, headers in calls:
            self.assertEqual(headers["Cookie"], "fixture=value")
            self.assertEqual(headers["Content-Type"], "application/json")

    def test_real_http_lost_committed_reply_retries_same_body_then_one_snapshot(self):
        prepared = prepare_detection(ROBOT_ID, payload(), snapshot())
        detection_path = "/api/robots/" + ROBOT_ID + "/detections"
        snapshot_path = detection_path + "/" + DETECTION_ID + "/snapshot"
        detection_bodies, snapshot_bodies, sleeps = [], [], []

        def accept(handler):
            if handler.path == detection_path:
                detection_bodies.append(handler.request_body)
                if len(detection_bodies) == 1:
                    # The fixture has read and "committed" this event. Lose only
                    # its response, just as a network interruption can do.
                    handler.close_connection = True
                    handler.connection.shutdown(socket.SHUT_RDWR)
                    handler.connection.close()
                    return
                self.send_json(handler, detection_body(prepared, created=False), 200)
            elif handler.path == snapshot_path:
                snapshot_bodies.append(handler.request_body)
                self.send_json(handler, snapshot_body(prepared), 201)
            else:
                self.send_json(handler, {"error": "unexpected path"}, 404)

        origin, calls = self.start_server(accept)
        result = AegironAiClient(origin, lambda: {"Cookie": "fixture=value"},
                                timeout_seconds=1, max_attempts=3,
                                sleep=sleeps.append).deliver(prepared)

        self.assertEqual([path for path, _ in calls],
                         [detection_path, detection_path, snapshot_path])
        self.assertEqual(detection_bodies,
                         [prepared.detection_json.encode("utf-8")] * 2)
        self.assertEqual(json.loads(detection_bodies[0])["detectionId"], EVENT_ID)
        self.assertEqual(snapshot_bodies,
                         [prepared.snapshot_json.encode("utf-8")])
        self.assertEqual(base64.b64decode(json.loads(snapshot_bodies[0])["dataBase64"]),
                         png_bytes())
        self.assertEqual(result.detection_id, DETECTION_ID)
        self.assertEqual(result.alert_id, ALERT_ID)
        self.assertEqual(result.snapshot_media_id, MEDIA_ID)
        self.assertFalse(result.detection_was_created)
        self.assertTrue(result.snapshot_was_created)
        self.assertEqual(sleeps, [0.25])

    def test_terminal_http_status_keeps_known_failure_when_error_body_stalls(self):
        prepared = prepare_detection(ROBOT_ID, payload(), snapshot())
        detection_path = "/api/robots/" + ROBOT_ID + "/detections"
        snapshot_path = detection_path + "/" + DETECTION_ID + "/snapshot"

        for status, stage in ((401, "detection"), (409, "snapshot")):
            with self.subTest(status=status, stage=stage):
                def stalled(handler):
                    if status == 409 and handler.path == detection_path:
                        self.send_json(handler, detection_body(prepared), 201)
                        return
                    handler.send_response(status)
                    handler.send_header("Content-Type", "application/json")
                    handler.send_header("Content-Length", "128")
                    handler.end_headers()
                    handler.wfile.flush()
                    # Failure is already known from the headers. Reading this
                    # body would cause a timeout and incorrectly trigger retry.
                    time.sleep(0.25)
                    handler.wfile.write(b" " * 128)

                origin, calls = self.start_server(stalled)
                sleeps = []
                client = AegironAiClient(origin, lambda: {"Cookie": "fixture=value"},
                                        timeout_seconds=0.05, max_attempts=3,
                                        sleep=sleeps.append)
                with self.assertRaises(DeliveryError) as caught:
                    client.deliver(prepared)

                error = caught.exception
                self.assertEqual((error.stage, error.status, error.attempts),
                                 (stage, status, 1))
                self.assertEqual(sleeps, [])
                self.assertEqual([path for path, _ in calls],
                                 [detection_path] if status == 401 else
                                 [detection_path, snapshot_path])
                self.assertEqual(error.detection_id,
                                 None if status == 401 else DETECTION_ID)
                self.assertEqual(error.alert_id,
                                 None if status == 401 else ALERT_ID)

    def test_redirect_is_terminal_and_never_leaks_credentials_to_target(self):
        def target(handler):
            handler.send_response(200)
            handler.end_headers()
        destination, target_calls = self.start_server(target)
        def redirect(handler):
            handler.send_response(302)
            handler.send_header("Location", destination + "/credential-target")
            handler.send_header("Content-Length", "0")
            handler.end_headers()
        origin, source_calls = self.start_server(redirect)
        client = AegironAiClient(origin, lambda: {"Cookie": "fixture_session=private",
                                                "Authorization": "Bearer fixture-private"}, max_attempts=1)
        with self.assertRaises(DeliveryError) as caught:
            client.deliver(prepare_detection(ROBOT_ID, payload()))
        self.assertEqual(caught.exception.status, 302)
        self.assertEqual(len(source_calls), 1)
        self.assertEqual(target_calls, [])

    def test_default_transport_limits_success_response_size(self):
        huge = b" " * (64 * 1024 + 1)
        def large(handler):
            handler.send_response(200)
            handler.send_header("Content-Type", "application/json")
            handler.send_header("Content-Length", str(len(huge)))
            handler.end_headers()
            handler.wfile.write(huge)
        origin, calls = self.start_server(large)
        client = AegironAiClient(origin, lambda: {"Cookie": "fixture=private"}, max_attempts=1)
        with self.assertRaises(DeliveryError) as caught:
            client.deliver(prepare_detection(ROBOT_ID, payload()))
        self.assertEqual(caught.exception.attempts, 1)
        self.assertNotIn("private", str(caught.exception))
        self.assertEqual(len(calls), 1)

    def test_read_timeout_after_headers_is_bounded_and_does_not_hang(self):
        body = json.dumps(detection_body()).encode("utf-8")
        def stalled(handler):
            handler.send_response(200)
            handler.send_header("Content-Type", "application/json")
            handler.send_header("Content-Length", str(len(body)))
            handler.end_headers()
            handler.wfile.flush()
            time.sleep(0.25)
            handler.wfile.write(body)
        origin, calls = self.start_server(stalled)
        client = AegironAiClient(origin, lambda: {"Cookie": "fixture=value"}, timeout_seconds=0.05, max_attempts=1)
        started = time.monotonic()
        with self.assertRaises(DeliveryError):
            client.deliver(prepare_detection(ROBOT_ID, payload()))
        self.assertLess(time.monotonic() - started, 1.5)
        self.assertEqual(len(calls), 1)


if __name__ == "__main__":
    unittest.main()
