"""Exercise the SLAM sender using disposable local HTTP servers only."""

from contextlib import contextmanager, redirect_stderr, redirect_stdout
import copy
from dataclasses import dataclass, field
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import io
import json
from pathlib import Path
import socket
import sys
import threading
import time
import unittest
from unittest.mock import patch


sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from send_map import (  # noqa: E402
    MapDeliveryError,
    MapValidationError,
    prepare_map,
    send_prepared_map,
)


ROBOT_ID = "00000000-0000-4000-8000-000000000001"
MAP_ID = "00000000-0000-4000-8000-000000000002"
MESSAGE_ID = "00000000-0000-4000-8000-000000000003"
OBSERVED_AT = "2026-10-04T12:00:00.123Z"
RECEIVED_AT = "2026-10-04T12:00:01.456Z"
MAX_RESPONSE_BYTES = 2 * 1024 * 1024
AUTH_MARKER = "local-test-secret-never-log"


def payload():
    return {
        "source": "slam-laptop",
        "messageId": MESSAGE_ID,
        "observedAt": OBSERVED_AT,
        "map": {
            "frameId": "map",
            "width": 2,
            "height": 2,
            "resolutionM": 0.1,
            "origin": {"xM": 0, "yM": 0, "yawRad": 0},
            "cells": [0, 100, -1, 50],
        },
        "robotPose": {"xM": 0.05, "yM": 0.05, "yawRad": 0},
    }


def acknowledgement(request=None):
    request = payload() if request is None else request
    return {"map": {
        "id": MAP_ID,
        "robotId": ROBOT_ID,
        "source": request["source"],
        "messageId": request["messageId"],
        "observedAt": OBSERVED_AT,
        "receivedAt": RECEIVED_AT,
        **copy.deepcopy(request["map"]),
        "robotPose": copy.deepcopy(request.get("robotPose")),
        "isStale": False,
    }}


def json_bytes(value):
    return json.dumps(value, separators=(",", ":"), allow_nan=False).encode("utf-8")


@dataclass
class Reply:
    status: int = 201
    body: bytes = field(default_factory=lambda: json_bytes(acknowledgement()))
    headers: dict = field(default_factory=dict)
    header_delay: float = 0
    chunk_size: int | None = None
    chunk_delay: float = 0
    content_length: int | str | None = "auto"


@contextmanager
def local_server(*replies):
    """Record exact requests; server errors and credentials never reach output."""
    requests = []
    stop = threading.Event()
    response_lock = threading.Lock()
    remaining = list(replies) or [Reply()]

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *_):
            pass

        def do_POST(self):
            length = int(self.headers.get("Content-Length", "0"))
            body = self.rfile.read(length)
            with response_lock:
                requests.append({"path": self.path, "headers": dict(self.headers), "body": body})
                reply = remaining.pop(0) if remaining else Reply(status=500, body=b"unexpected retry")
            if stop.wait(reply.header_delay):
                return
            try:
                self.send_response(reply.status)
                self.send_header("Content-Type", "application/json")
                if reply.content_length is not None:
                    length = len(reply.body) if reply.content_length == "auto" else reply.content_length
                    self.send_header("Content-Length", str(length))
                for key, value in reply.headers.items():
                    self.send_header(key, value)
                self.end_headers()
                size = reply.chunk_size or max(len(reply.body), 1)
                for offset in range(0, len(reply.body), size):
                    if stop.wait(reply.chunk_delay):
                        return
                    self.wfile.write(reply.body[offset:offset + size])
                    self.wfile.flush()
            except (BrokenPipeError, ConnectionResetError, OSError):
                pass

    class Server(ThreadingHTTPServer):
        daemon_threads = True

        def handle_error(self, *_):
            pass

    server = Server(("127.0.0.1", 0), Handler)
    worker = threading.Thread(target=server.serve_forever, kwargs={"poll_interval": 0.01}, daemon=True)
    worker.start()
    try:
        yield f"http://127.0.0.1:{server.server_port}", requests
    finally:
        stop.set()
        server.shutdown()
        server.server_close()
        worker.join(timeout=1)


class SenderTests(unittest.TestCase):
    def send(self, base_url, prepared=None, **kwargs):
        if prepared is None:
            prepared = prepare_map(payload())
        return send_prepared_map(base_url, ROBOT_ID, prepared,
                                 auth_headers=lambda: {"Cookie": AUTH_MARKER}, **kwargs)

    def assert_safe_delivery_error(self, callback, status):
        output = io.StringIO()
        with redirect_stdout(output), redirect_stderr(output):
            with self.assertRaises(MapDeliveryError) as caught:
                callback()
        self.assertEqual(caught.exception.status, status)
        self.assertNotIn(AUTH_MARKER, str(caught.exception))
        self.assertNotIn(AUTH_MARKER, repr(caught.exception))
        self.assertEqual(output.getvalue(), "")
        return caught.exception

    def test_preparation_is_utf8_bytes_and_freezes_the_supplied_message(self):
        original = payload()
        prepared = prepare_map(original)
        self.assertIs(type(prepared), bytes)
        self.assertEqual(json.loads(prepared.decode("utf-8")), original)
        original["map"]["cells"][0] = 90
        original["robotPose"]["xM"] = 12
        original["messageId"] = "changed-after-preparation"
        self.assertEqual(json.loads(prepared), payload())
        self.assertEqual(prepared, prepare_map(payload()))

    def test_exact_frozen_request_and_valid_created_receipt(self):
        prepared = prepare_map(payload())
        auth_calls = []

        def auth_headers():
            auth_calls.append(True)
            return {"Cookie": AUTH_MARKER}

        with local_server(Reply()) as (base_url, requests):
            result = send_prepared_map(base_url, ROBOT_ID, prepared, auth_headers=auth_headers)
        self.assertEqual(result, {"map_id": MAP_ID, "was_created": True,
                                  "observed_at": OBSERVED_AT, "received_at": RECEIVED_AT})
        self.assertEqual(len(requests), 1)
        self.assertEqual(requests[0]["path"], f"/api/robots/{ROBOT_ID}/slam/maps")
        self.assertEqual(requests[0]["body"], prepared)
        self.assertEqual(requests[0]["headers"]["Cookie"], AUTH_MARKER)
        self.assertTrue(requests[0]["headers"]["Content-Type"].startswith("application/json"))
        self.assertEqual(len(auth_calls), 1)

    def test_explicit_retry_resends_identical_bytes_and_accepts_existing_map(self):
        prepared = prepare_map(payload())
        with local_server(Reply(status=201), Reply(status=200)) as (base_url, requests):
            created = self.send(base_url, prepared)
            existing = self.send(base_url, prepared)
        self.assertTrue(created["was_created"])
        self.assertFalse(existing["was_created"])
        self.assertEqual(created["map_id"], existing["map_id"])
        self.assertEqual(created["received_at"], existing["received_at"])
        self.assertEqual([request["body"] for request in requests], [prepared, prepared])

    def test_all_unsuccessful_statuses_are_preserved_without_retry_or_body_leak(self):
        for status in (400, 401, 403, 404, 409, 413, 429, 500, 503):
            with self.subTest(status=status):
                body = json_bytes({"error": AUTH_MARKER})
                with local_server(Reply(status=status, body=body)) as (base_url, requests):
                    self.assert_safe_delivery_error(lambda: self.send(base_url), status)
                self.assertEqual(len(requests), 1)

    def test_redirect_response_is_not_followed(self):
        with local_server(Reply(status=307, headers={"Location": "/redirect-target"})) as (base_url, requests):
            self.assert_safe_delivery_error(lambda: self.send(base_url), 307)
        self.assertEqual(len(requests), 1)
        self.assertEqual(requests[0]["path"], f"/api/robots/{ROBOT_ID}/slam/maps")

    def test_acknowledgement_requires_the_exact_robot_and_message_identity(self):
        changes = {
            "id": "not-a-uuid",
            "robotId": "00000000-0000-4000-8000-000000000099",
            "source": "ros-bridge",
            "messageId": "a-different-message",
            "observedAt": "2026-10-04T12:00:00.124Z",
        }
        for key, value in changes.items():
            with self.subTest(key=key):
                body = acknowledgement()
                body["map"][key] = value
                with local_server(Reply(body=json_bytes(body))) as (base_url, requests):
                    self.assert_safe_delivery_error(lambda: self.send(base_url), 201)
                self.assertEqual(len(requests), 1)

    def test_acknowledgement_requires_exact_grid_and_pose_content(self):
        mutations = {
            "frame": lambda m: m.update(frameId="odom"),
            "width": lambda m: m.update(width=3),
            "height": lambda m: m.update(height=3),
            "resolution": lambda m: m.update(resolutionM=0.1000000001),
            "origin": lambda m: m["origin"].update(xM=0.001),
            "pose": lambda m: m["robotPose"].update(yawRad=0.001),
            "missing-pose": lambda m: m.update(robotPose=None),
            "cell": lambda m: m["cells"].__setitem__(0, 1),
            "short-cells": lambda m: m.update(cells=[0, 100, -1]),
        }
        for name, mutate in mutations.items():
            with self.subTest(name=name):
                body = acknowledgement()
                mutate(body["map"])
                with local_server(Reply(body=json_bytes(body))) as (base_url, _):
                    self.assert_safe_delivery_error(lambda: self.send(base_url), 201)

    def test_boolean_numbers_cannot_masquerade_as_matching_acknowledgement_values(self):
        mutations = {
            "origin": lambda m: m["origin"].update(xM=False),
            "pose": lambda m: m["robotPose"].update(yawRad=False),
            "cells": lambda m: m["cells"].__setitem__(0, False),
            "width": lambda m: m.update(width=True),
            "resolution": lambda m: m.update(resolutionM=True),
        }
        for name, mutate in mutations.items():
            with self.subTest(name=name):
                body = acknowledgement()
                mutate(body["map"])
                with local_server(Reply(body=json_bytes(body))) as (base_url, _):
                    self.assert_safe_delivery_error(lambda: self.send(base_url), 201)

    def test_acknowledgement_received_at_must_be_valid_canonical_utc_milliseconds(self):
        invalid_dates = ("2026-02-30T12:00:01.456Z", "2026-10-04T12:00:01.456",
                         "2026-10-04T12:00:01.456+25:00", "2026-10-04T12:00:61.456Z",
                         "2026-10-04T12:00:01Z", "2026-10-04T15:00:01.456+03:00",
                         None, 1791115201456)
        for value in invalid_dates:
            with self.subTest(value=value):
                body = acknowledgement()
                body["map"]["receivedAt"] = value
                with local_server(Reply(body=json_bytes(body))) as (base_url, _):
                    self.assert_safe_delivery_error(lambda: self.send(base_url), 201)

    def test_input_offset_timestamp_accepts_the_canonical_backend_observation(self):
        original = payload()
        original["observedAt"] = "2026-10-04T15:00:00.123987+03:00"
        prepared = prepare_map(original)
        with local_server(Reply(body=json_bytes(acknowledgement(original)))) as (base_url, _):
            result = self.send(base_url, prepared)
        self.assertEqual(result["observed_at"], OBSERVED_AT)

    def test_malformed_or_incomplete_success_bodies_are_never_confirmation(self):
        missing_received_at = acknowledgement()
        del missing_received_at["map"]["receivedAt"]
        malformed = (b"", b"not-json " + AUTH_MARKER.encode(), b"\xff", b"[]", b"null",
                     b'{"map":null}', b'{"map":[]}', json_bytes(missing_received_at),
                     json_bytes({"map": acknowledgement()["map"], "mapId": MAP_ID})[:-1],
                     json_bytes(acknowledgement()).replace(b'{"map":', b'{"map":{},"map":', 1))
        for index, body in enumerate(malformed):
            with self.subTest(index=index):
                with local_server(Reply(body=body)) as (base_url, _):
                    self.assert_safe_delivery_error(lambda: self.send(base_url), 201)

    def test_response_limit_accepts_two_mebibytes_and_rejects_one_extra_byte(self):
        body = json_bytes(acknowledgement())
        at_limit = body + b" " * (MAX_RESPONSE_BYTES - len(body))
        with local_server(Reply(body=at_limit)) as (base_url, _):
            self.assertEqual(self.send(base_url)["map_id"], MAP_ID)
        with local_server(Reply(body=at_limit + b" ")) as (base_url, requests):
            self.assert_safe_delivery_error(lambda: self.send(base_url), 201)
        self.assertEqual(len(requests), 1)

    def test_response_without_content_length_accepts_a_complete_json_acknowledgement(self):
        with local_server(Reply(status=200, content_length=None)) as (base_url, requests):
            result = self.send(base_url)
        self.assertEqual(result["map_id"], MAP_ID)
        self.assertFalse(result["was_created"])
        self.assertEqual(len(requests), 1)

    def test_truncated_content_length_cannot_confirm_even_with_parseable_json(self):
        body = json_bytes(acknowledgement())
        with local_server(Reply(body=body, content_length=len(body) + 10)) as (base_url, requests):
            self.assert_safe_delivery_error(lambda: self.send(base_url), 201)
        self.assertEqual(len(requests), 1)

    def test_prepare_rejects_nonfinite_numbers_and_embedded_credentials(self):
        for nonfinite in (float("nan"), float("inf"), float("-inf")):
            with self.subTest(nonfinite=nonfinite):
                original = payload()
                original["map"]["resolutionM"] = nonfinite
                with self.assertRaises(MapValidationError):
                    prepare_map(original)
        for key in ("token", "authorization", "password", "cookie"):
            with self.subTest(key=key):
                original = payload()
                original[key] = AUTH_MARKER
                with self.assertRaises(MapValidationError) as caught:
                    prepare_map(original)
                self.assertNotIn(AUTH_MARKER, str(caught.exception))

    def test_prepare_rejects_numeric_booleans_and_invalid_observation_dates(self):
        for name, mutate in (
            ("width", lambda p: p["map"].update(width=True)),
            ("origin", lambda p: p["map"]["origin"].update(xM=False)),
            ("cells", lambda p: p["map"]["cells"].__setitem__(0, False)),
            ("date", lambda p: p.update(observedAt="2026-02-30T12:00:00.123Z")),
            ("no-timezone", lambda p: p.update(observedAt="2026-10-04T12:00:00.123")),
        ):
            with self.subTest(name=name):
                original = payload()
                mutate(original)
                with self.assertRaises(MapValidationError):
                    prepare_map(original)

    def test_invalid_prepared_json_is_rejected_before_network_or_authentication(self):
        prepared = prepare_map(payload())
        invalid = (bytearray(prepared), prepared.decode(), b"[]", b"{}",
                   prepared.replace(b'"resolutionM":0.1', b'"resolutionM":NaN'),
                   prepared.replace(b'"source":"slam-laptop"',
                                    b'"source":"slam-laptop","source":"slam-laptop"'))
        for value in invalid:
            with self.subTest(kind=type(value).__name__, size=len(value)):
                with patch("send_map.http.client.HTTPConnection") as connection:
                    callback = unittest.mock.Mock(return_value={"Cookie": AUTH_MARKER})
                    with self.assertRaises(MapValidationError):
                        send_prepared_map("http://127.0.0.1:9", ROBOT_ID, value, auth_headers=callback)
                    callback.assert_not_called()
                    connection.assert_not_called()

    def test_invalid_origin_robot_and_timeout_are_rejected_before_network(self):
        origins = ("file:///tmp", "ftp://127.0.0.1", "http://", "http://localhost:invalid",
                   "http://localhost:65536", "http://user:password@localhost", "http://localhost/api",
                   "http://localhost?query=secret", "http://localhost#fragment", "http://localhost/\n")
        for base_url in origins:
            with self.subTest(base_url=base_url):
                with patch("send_map.http.client.HTTPConnection") as connection:
                    with self.assertRaises(MapValidationError):
                        self.send(base_url)
                    connection.assert_not_called()
        for timeout in (True, 0, -1, 30.01, "1", float("inf"), float("nan")):
            with self.subTest(timeout=timeout):
                with self.assertRaises(MapValidationError):
                    self.send("http://127.0.0.1:9", timeout_seconds=timeout)
        with self.assertRaises(MapValidationError):
            send_prepared_map("http://127.0.0.1:9", "not-a-robot-id", prepare_map(payload()),
                              auth_headers=lambda: {})

    def test_header_delay_and_body_drip_share_a_bounded_total_deadline(self):
        for name, reply, status in (
            ("headers", Reply(header_delay=1), None),
            ("drip", Reply(chunk_size=8, chunk_delay=0.035), 201),
        ):
            with self.subTest(name=name):
                with local_server(reply) as (base_url, requests):
                    started = time.monotonic()
                    self.assert_safe_delivery_error(lambda: self.send(base_url, timeout_seconds=0.15), status)
                    elapsed = time.monotonic() - started
                    self.assertLess(elapsed, 0.8, "A drip-fed body must not reset the total request deadline.")
                self.assertEqual(len(requests), 1)

    def test_connection_failure_exposes_no_http_confirmation(self):
        with socket.socket() as reserved:
            reserved.bind(("127.0.0.1", 0))
            port = reserved.getsockname()[1]
        self.assert_safe_delivery_error(
            lambda: self.send(f"http://127.0.0.1:{port}", timeout_seconds=0.3), None)

    def test_authentication_provider_failures_and_invalid_headers_are_sanitized(self):
        def failing_provider():
            raise RuntimeError(AUTH_MARKER)

        for provider in (failing_provider, lambda: {"Cookie": AUTH_MARKER + "\r\nInjected: yes"}):
            with self.subTest(provider=provider):
                with local_server() as (base_url, requests):
                    self.assert_safe_delivery_error(
                        lambda: send_prepared_map(base_url, ROBOT_ID, prepare_map(payload()),
                                                  auth_headers=provider), None)
                self.assertEqual(requests, [])


if __name__ == "__main__":
    unittest.main()
