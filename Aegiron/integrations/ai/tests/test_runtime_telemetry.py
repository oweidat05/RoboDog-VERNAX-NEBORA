"""Runtime telemetry tests use only local HTTP fixtures and standard Python."""

import copy
from dataclasses import FrozenInstanceError
from datetime import datetime, timedelta, timezone
from decimal import Decimal, ROUND_HALF_UP
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import socket
import sys
import threading
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from aegiron_ai_client import (  # noqa: E402
    AegironAiClient, ClientValidationError, DeliveryError, HttpResponse,
    PreparedTelemetry, TelemetryDeliveryResult, prepare_runtime_telemetry,
)


ROBOT_ID = "00000000-0000-4000-8000-000000000001"
TELEMETRY_ID = 123
OBSERVED_AT = "2026-09-29T12:00:01.123Z"
RECEIVED_AT = "2026-09-29T12:00:02.000Z"


def arguments():
    return {"message_id": "frame-workerA_123", "observed_at": OBSERVED_AT,
            "inference_engine": "ONNX Runtime", "processing_time_ms": 18.123456,
            "objects_detected": 0}


def prepare(**overrides):
    return prepare_runtime_telemetry(ROBOT_ID, **{**arguments(), **overrides})


def rounded(value, places):
    return float(Decimal(str(value)).quantize(Decimal(1).scaleb(-places),
                                             rounding=ROUND_HALF_UP))


def acknowledgement(prepared, *, observed_at=None):
    body = json.loads(prepared.telemetry_json)
    ai = body["data"]["ai"]
    return {"telemetry": {
        "id": TELEMETRY_ID, "observedAt": observed_at or body["observedAt"],
        "receivedAt": RECEIVED_AT,
        "ai": {"inferenceEngine": ai["inferenceEngine"],
               "processingTimeMs": rounded(ai["processingTimeMs"], 3),
               "objectsDetected": ai["objectsDetected"],
               "inferenceLoadPercentage": None if "inferenceLoadPercentage" not in ai
               else rounded(ai["inferenceLoadPercentage"], 2)},
        # Other source groups are nullable in the existing telemetry response.
        "orientation": {"rollDeg": None, "pitchDeg": None, "yawDeg": None},
    }}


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
            raise AssertionError("Unexpected telemetry request")
        action = self.actions.pop(0)
        if isinstance(action, BaseException):
            raise action
        return action


class RuntimeTelemetryTests(unittest.TestCase):
    def client(self, transport, **kwargs):
        self.sleeps = []
        return AegironAiClient("http://127.0.0.1:3000",
                               lambda: {"Cookie": "fixture_session=value"},
                               transport=transport, sleep=self.sleeps.append, **kwargs)

    def test_preparation_keeps_one_completed_frame_and_zero_object_count(self):
        prepared = prepare(inference_engine="  ONNX Runtime\u00a0",
                           observed_at="2026-09-29T14:00:01.123456+02:00")
        self.assertEqual(json.loads(prepared.telemetry_json), {
            "source": "ai-worker", "messageId": arguments()["message_id"],
            "observedAt": OBSERVED_AT, "data": {"ai": {
                "inferenceEngine": "ONNX Runtime", "processingTimeMs": 18.123456,
                "objectsDetected": 0}},
        })
        self.assertNotIn("detection", prepared.telemetry_json)
        self.assertNotIn("alert", prepared.telemetry_json)

    def test_prepared_observation_is_immutable_detached_and_roundtrips_exactly(self):
        prepared = prepare(inference_load_percentage=79.12345)
        serialized = prepared.to_json()
        source = json.loads(prepared.telemetry_json)
        source["data"]["ai"]["objectsDetected"] = 100
        source["messageId"] = "changed"
        self.assertEqual(prepared.to_json(), serialized)
        with self.assertRaises(FrozenInstanceError):
            prepared.telemetry_json = "{}"
        restored = PreparedTelemetry.from_json(serialized)
        self.assertEqual(restored, prepared)
        self.assertEqual(restored.telemetry_json, prepared.telemetry_json)
        self.assertEqual(restored.to_json(), serialized)
        self.assertNotIn("Cookie", serialized)
        self.assertNotIn("ONNX Runtime", repr(prepared))

    def test_valid_maxima_and_utf16_engine_boundary_are_supported(self):
        prepared = prepare(message_id="A" * 128, inference_engine="\U0001f680" * 50,
                           processing_time_ms=9_999_999.999,
                           objects_detected=2_147_483_647, inference_load_percentage=100)
        ai = json.loads(prepared.telemetry_json)["data"]["ai"]
        self.assertEqual(ai["objectsDetected"], 2_147_483_647)
        self.assertEqual(ai["processingTimeMs"], 9_999_999.999)

    def test_invalid_arguments_are_rejected_before_transport(self):
        future = (datetime.now(timezone.utc) + timedelta(minutes=10)).isoformat()
        cases = {
            "message_id": ["", " bad", "_first", "a/b", "A" * 129, 1],
            "observed_at": ["2026-09-29T12:00:01", "2026-02-30T12:00:01Z", future],
            "inference_engine": [None, "", "  ", "A" * 101, "\U0001f680" * 51, "ONNX\x00Runtime"],
            "processing_time_ms": [True, False, None, "1", -0.01, 10_000_000, float("nan"), float("inf")],
            "objects_detected": [True, False, None, "0", -1, 1.0, 2_147_483_648],
            "inference_load_percentage": [True, "50", -1, 100.1, float("nan"), float("inf")],
        }
        for name, values in cases.items():
            for value in values:
                with self.subTest(name=name, value=value), self.assertRaises(ClientValidationError):
                    prepare(**{name: value})
        with self.assertRaises(ClientValidationError):
            prepare_runtime_telemetry("not-a-robot", **arguments())

    def test_serialized_data_cannot_bypass_required_coeval_fields_or_source(self):
        record = json.loads(prepare().to_json())
        mutations = [
            lambda r: r.update(version=True),
            lambda r: r.update(robotId="invalid"),
            lambda r: r["telemetry"].update(source="esp32"),
            lambda r: r["telemetry"]["data"].update(gps={"latitude": 0}),
            lambda r: r["telemetry"]["data"]["ai"].pop("inferenceEngine"),
            lambda r: r["telemetry"]["data"]["ai"].pop("processingTimeMs"),
            lambda r: r["telemetry"]["data"]["ai"].pop("objectsDetected"),
            lambda r: r["telemetry"]["data"]["ai"].update(objectsDetected=True),
            lambda r: r["telemetry"]["data"]["ai"].update(inferenceLoadPercentage=None),
        ]
        for mutate in mutations:
            value = copy.deepcopy(record)
            mutate(value)
            with self.subTest(value=value), self.assertRaises(ClientValidationError):
                PreparedTelemetry.from_json(json.dumps(value))
        with self.assertRaises(ClientValidationError):
            PreparedTelemetry(ROBOT_ID, '{"source":"ai-worker","source":"ai-worker"}')
        with self.assertRaises(ClientValidationError):
            PreparedTelemetry(ROBOT_ID, "{}")

    def test_created_and_retry_acknowledgements_accept_server_decimal_precision(self):
        prepared = prepare(inference_load_percentage=79.12345)
        for status in (201, 200):
            transport = ScriptedTransport(response(acknowledgement(prepared,
                observed_at="2026-09-29T14:00:01.123000+02:00"), status))
            with self.subTest(status=status):
                result = self.client(transport).send_runtime_telemetry(prepared)
                self.assertEqual(result, TelemetryDeliveryResult(
                    TELEMETRY_ID, OBSERVED_AT, RECEIVED_AT, status == 201))
                self.assertEqual(transport.calls[0][3], prepared.telemetry_json.encode("utf-8"))
                self.assertEqual(self.sleeps, [])

    def test_acknowledgement_id_matches_positive_postgresql_integer_contract(self):
        prepared = prepare()
        for sample_id in (1, 123, 2_147_483_647):
            body = acknowledgement(prepared)
            body["telemetry"]["id"] = sample_id
            transport = ScriptedTransport(response(body, 201))
            with self.subTest(sample_id=sample_id):
                result = self.client(transport).send_runtime_telemetry(prepared)
                self.assertEqual(result.telemetry_id, sample_id)
                self.assertIs(type(result.telemetry_id), int)
        for sample_id in (True, False, 0, -1, 2_147_483_648, 1.0, "123", None,
                          "00000000-0000-4000-8000-000000000009"):
            body = acknowledgement(prepared)
            body["telemetry"]["id"] = sample_id
            transport = ScriptedTransport(response(body, 201))
            with self.subTest(sample_id=sample_id), self.assertRaises(DeliveryError):
                self.client(transport).send_runtime_telemetry(prepared)
            self.assertEqual(len(transport.calls), 1)
            self.assertEqual(self.sleeps, [])

    def test_retry_budget_and_retry_after_keep_exact_prepared_bytes_and_identity(self):
        prepared = prepare()
        transport = ScriptedTransport(OSError("private-transport-value"),
            response({}, 429, {"Retry-After": "999999"}),
            response(acknowledgement(prepared), 200))
        auth_calls = []
        sleeps = []
        def auth():
            auth_calls.append(len(auth_calls) + 1)
            return {"Cookie": "fixture=" + str(auth_calls[-1])}
        result = AegironAiClient("http://127.0.0.1:3000", auth, max_attempts=3,
                                transport=transport, sleep=sleeps.append).send_runtime_telemetry(prepared)
        self.assertFalse(result.was_created)
        self.assertEqual(auth_calls, [1, 2, 3])
        self.assertEqual(sleeps, [0.25, 5.0])
        self.assertEqual([call[3] for call in transport.calls], [prepared.telemetry_json.encode("utf-8")] * 3)
        self.assertTrue(all(call[0] == "POST" and call[1].endswith(
            "/api/robots/" + ROBOT_ID + "/telemetry/samples") for call in transport.calls))

    def test_transient_failures_stop_at_budget_without_exposing_credentials(self):
        prepared = prepare()
        transport = ScriptedTransport(*(OSError("private-session-value") for _ in range(2)))
        with self.assertRaises(DeliveryError) as caught:
            self.client(transport, max_attempts=2).send_runtime_telemetry(prepared)
        self.assertEqual((caught.exception.stage, caught.exception.status,
                          caught.exception.attempts), ("runtime telemetry", None, 2))
        self.assertNotIn("private-session-value", str(caught.exception))
        self.assertIsNone(caught.exception.detection_id)
        self.assertIsNone(caught.exception.alert_id)
        self.assertEqual([call[3] for call in transport.calls], [prepared.telemetry_json.encode()] * 2)
        self.assertEqual(self.sleeps, [0.25])

    def test_auth_conflict_and_validation_http_failures_are_terminal(self):
        for status in (400, 401, 403, 409, 422):
            transport = ScriptedTransport(response({}, status))
            with self.subTest(status=status), self.assertRaises(DeliveryError) as caught:
                self.client(transport).send_runtime_telemetry(prepare())
            self.assertEqual((caught.exception.status, caught.exception.attempts), (status, 1))
            self.assertEqual(len(transport.calls), 1)
            self.assertEqual(self.sleeps, [])

    def test_malformed_or_mismatched_success_is_not_confirmation(self):
        prepared = prepare()
        for mutate in (
            lambda r: r["telemetry"].update(id="bad"),
            lambda r: r["telemetry"].update(observedAt=RECEIVED_AT),
            lambda r: r["telemetry"].update(receivedAt="no-timezone"),
            lambda r: r["telemetry"]["ai"].update(inferenceEngine="Different engine"),
            lambda r: r["telemetry"]["ai"].update(processingTimeMs=0),
            lambda r: r["telemetry"]["ai"].update(objectsDetected=1),
            lambda r: r["telemetry"]["ai"].update(objectsDetected=True),
            lambda r: r["telemetry"]["ai"].pop("processingTimeMs"),
        ):
            body = acknowledgement(prepared)
            mutate(body)
            transport = ScriptedTransport(response(body, 201))
            with self.subTest(body=body), self.assertRaises(DeliveryError):
                self.client(transport).send_runtime_telemetry(prepared)
            self.assertEqual(len(transport.calls), 1)
            self.assertEqual(self.sleeps, [])
        transport = ScriptedTransport(HttpResponse(201, {"Content-Type": "text/plain"}, b"{}"))
        with self.assertRaises(DeliveryError):
            self.client(transport).send_runtime_telemetry(prepared)

    def test_wrong_prepared_type_never_sends_a_request(self):
        transport = ScriptedTransport()
        with self.assertRaises(ClientValidationError):
            self.client(transport).send_runtime_telemetry({"data": {"ai": {}}})
        self.assertEqual(transport.calls, [])


class QuietServer(ThreadingHTTPServer):
    daemon_threads = True


class RuntimeTelemetryHttpTests(unittest.TestCase):
    def start_server(self, callback):
        calls = []
        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *_arguments):
                pass
            def do_POST(self):
                self.request_body = self.rfile.read(int(self.headers["Content-Length"]))
                calls.append((self.command, self.path, dict(self.headers), self.request_body))
                callback(self)
        server = QuietServer(("127.0.0.1", 0), Handler)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        def stop():
            server.shutdown()
            server.server_close()
            thread.join(timeout=2)
        self.addCleanup(stop)
        return f"http://127.0.0.1:{server.server_port}", calls

    @staticmethod
    def send_json(handler, body, status):
        content = json.dumps(body).encode("utf-8")
        handler.send_response(status)
        handler.send_header("Content-Type", "application/json")
        handler.send_header("Content-Length", str(len(content)))
        handler.end_headers()
        handler.wfile.write(content)

    def test_actual_http_zero_frame_201_then_200_uses_existing_auth_and_samples_only(self):
        prepared = prepare()
        def accept(handler):
            self.send_json(handler, acknowledgement(prepared), 201 if len(calls) == 1 else 200)
        origin, calls = self.start_server(accept)
        client = AegironAiClient(origin, lambda: {"Cookie": "fixture_session=value",
                                                "Authorization": "Bearer fixture-value"})
        first = client.send_runtime_telemetry(prepared)
        retry = client.send_runtime_telemetry(PreparedTelemetry.from_json(prepared.to_json()))
        self.assertTrue(first.was_created)
        self.assertFalse(retry.was_created)
        self.assertEqual(first.telemetry_id, retry.telemetry_id)
        self.assertEqual([call[0:2] for call in calls],
                         [("POST", "/api/robots/" + ROBOT_ID + "/telemetry/samples")] * 2)
        self.assertEqual([call[3] for call in calls], [prepared.telemetry_json.encode()] * 2)
        for _, _, headers, body in calls:
            self.assertEqual(headers["Cookie"], "fixture_session=value")
            self.assertEqual(headers["Authorization"], "Bearer fixture-value")
            self.assertEqual(headers["Content-Type"], "application/json")
            self.assertEqual(json.loads(body)["data"]["ai"]["objectsDetected"], 0)

    def test_actual_http_lost_committed_reply_retries_exact_frame_without_detection(self):
        prepared = prepare()
        def accept(handler):
            if len(calls) == 1:
                handler.close_connection = True
                handler.connection.shutdown(socket.SHUT_RDWR)
                handler.connection.close()
                return
            self.send_json(handler, acknowledgement(prepared), 200)
        origin, calls = self.start_server(accept)
        sleeps = []
        result = AegironAiClient(origin, lambda: {"Cookie": "fixture=value"},
                                timeout_seconds=1, max_attempts=2,
                                sleep=sleeps.append).send_runtime_telemetry(prepared)
        self.assertFalse(result.was_created)
        self.assertEqual(len(calls), 2)
        self.assertEqual([call[3] for call in calls], [prepared.telemetry_json.encode()] * 2)
        self.assertTrue(all(call[1].endswith("/telemetry/samples") for call in calls))
        self.assertEqual(sleeps, [0.25])


if __name__ == "__main__":
    unittest.main()
