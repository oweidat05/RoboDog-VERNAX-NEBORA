"""Durable sender tests using temporary SQLite files and local fake delivery only."""

import base64
from contextlib import closing
import json
from pathlib import Path
import queue
import sqlite3
import subprocess
import sys
import tempfile
import threading
import unittest
from unittest.mock import patch

AI_DIRECTORY = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(AI_DIRECTORY))

from aegiron_ai_client import (  # noqa: E402
    AegironAiClient,
    ClientValidationError,
    DeliveryError,
    DeliveryResult,
    HttpResponse,
    PreparedDetection,
    prepare_detection,
)
from ai_outbox import (  # noqa: E402
    AegironOutbox,
    OutboxBusyError,
)
from send_detection import synthetic_frame  # noqa: E402


ROBOT_ID = "00000000-0000-4000-8000-000000000001"
CAMERA_ID = "00000000-0000-4000-8000-000000000002"
EVENT_ID = "00000000-0000-4000-8000-000000000003"
DETECTION_ID = "00000000-0000-4000-8000-000000000004"
ALERT_ID = "00000000-0000-4000-8000-000000000005"
MEDIA_ID = "00000000-0000-4000-8000-000000000006"
NEXT_EVENT_ID = "00000000-0000-4000-8000-000000000007"
STAMP = "2026-09-29T12:00:00.000Z"


def payload(event_id=EVENT_ID):
    return {
        "detectionId": event_id,
        "cameraId": CAMERA_ID,
        "model": {"name": "outbox-fixture", "version": "1"},
        "objectType": "synthetic-integration-test",
        "confidence": 0.89,
        "severity": "caution",
        "detectedAt": STAMP,
    }


def prepared_event(event_id=EVENT_ID, with_snapshot=False):
    snapshot = None
    if with_snapshot:
        snapshot = {
            "mimeType": "image/png",
            "dataBase64": base64.b64encode(synthetic_frame()).decode("ascii"),
            "capturedAt": STAMP,
            "boundingBox": {"x": 0.35, "y": 0.19, "width": 0.29, "height": 0.65},
        }
    return prepare_detection(ROBOT_ID, payload(event_id), snapshot)


def success(with_snapshot=False):
    return DeliveryResult(DETECTION_ID, ALERT_ID, False,
                          MEDIA_ID if with_snapshot else None,
                          False if with_snapshot else None)


class RecordingClient:
    """Exercises persistence without making any network or project DB request."""

    def __init__(self, *actions):
        self.actions = list(actions)
        self.calls = []

    def deliver(self, prepared):
        self.calls.append(prepared)
        if not self.actions:
            raise AssertionError("Unexpected delivery call")
        action = self.actions.pop(0)
        if isinstance(action, BaseException):
            raise action
        return action


class OutboxTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory(prefix="aegiron-outbox-tests-")
        self.addCleanup(temporary.cleanup)
        self.db_path = Path(temporary.name) / "outbox.sqlite3"
        self.outbox = AegironOutbox(self.db_path)

    def test_restart_delivers_same_frozen_event_and_frame_then_persists_receipt(self):
        source = payload()
        image = {
            "mimeType": "image/png",
            "dataBase64": base64.b64encode(synthetic_frame()).decode("ascii"),
            "capturedAt": STAMP,
        }
        prepared = prepare_detection(ROBOT_ID, source, image)
        frozen_json = prepared.to_json()
        entry = self.outbox.enqueue(prepared)
        source["objectType"] = "mutated caller data"
        image["dataBase64"] = "mutated caller image"

        restarted = AegironOutbox(self.db_path)
        client = RecordingClient(success(with_snapshot=True))
        result = restarted.process_one(client, now=entry.next_attempt_at)

        self.assertEqual(result.outcome, "sent")
        self.assertEqual(result.local_id, entry.local_id)
        self.assertEqual(result.event_id, EVENT_ID)
        self.assertEqual(len(client.calls), 1)
        self.assertEqual(client.calls[0].to_json(), frozen_json)
        self.assertEqual(client.calls[0].detection_json, prepared.detection_json)
        self.assertEqual(client.calls[0].snapshot_json, prepared.snapshot_json)
        receipt = AegironOutbox(self.db_path).get(entry.local_id)
        self.assertEqual(receipt.state, "sent")
        self.assertEqual(receipt.attempts, 1)
        self.assertEqual(receipt.receipt, result.receipt)
        self.assertEqual(receipt.receipt, {
            "detection_id": DETECTION_ID,
            "alert_id": ALERT_ID,
            "detection_was_created": False,
            "snapshot_media_id": MEDIA_ID,
            "snapshot_was_created": False,
        })
        self.assertIsNone(receipt.failure)
        self.assertEqual(restarted.summary(), {"pending": 0, "sent": 1, "blocked": 0, "total": 1})
        self.assertEqual(restarted.process_one(client, now=entry.next_attempt_at + 3600).outcome, "idle")
        self.assertEqual(len(client.calls), 1)

    def test_exact_enqueue_is_idempotent_and_changed_payload_cannot_replace_original(self):
        prepared = prepared_event(with_snapshot=True)
        first = self.outbox.enqueue(prepared)
        duplicate = self.outbox.enqueue(PreparedDetection.from_json(prepared.to_json()))
        self.assertEqual(first.local_id, duplicate.local_id)
        self.assertEqual(self.outbox.summary()["total"], 1)

        changed_payload = payload()
        changed_payload["confidence"] = 0.5
        changed = prepare_detection(ROBOT_ID, changed_payload,
                                   json.loads(prepared.snapshot_json))
        with self.assertRaises(ClientValidationError):
            self.outbox.enqueue(changed)

        changed_image = json.loads(prepared.snapshot_json)
        changed_image["boundingBox"]["x"] = 0.30
        with self.assertRaises(ClientValidationError):
            self.outbox.enqueue(prepare_detection(ROBOT_ID, payload(), changed_image))
        self.assertEqual(self.outbox.summary()["total"], 1)
        client = RecordingClient(success(with_snapshot=True))
        self.outbox.process_one(client, now=first.next_attempt_at)
        self.assertEqual(client.calls[0].to_json(), prepared.to_json())

    def test_sent_event_cannot_be_requeued_by_enqueue_or_explicit_retry(self):
        prepared = prepared_event()
        first = self.outbox.enqueue(prepared)
        client = RecordingClient(success())
        self.outbox.process_one(client, now=first.next_attempt_at)
        duplicate = self.outbox.enqueue(prepared)
        self.assertEqual(duplicate.local_id, first.local_id)
        self.assertEqual(duplicate.state, "sent")
        with self.assertRaises(ClientValidationError):
            self.outbox.retry_blocked(first.local_id)
        self.assertEqual(self.outbox.process_one(client, now=first.next_attempt_at + 3600).outcome, "idle")
        self.assertEqual(len(client.calls), 1)

    def test_transient_backoff_survives_restart_and_skips_event_until_due(self):
        prepared = prepared_event(with_snapshot=True)
        entry = self.outbox.enqueue(prepared)
        now = entry.next_attempt_at
        failure = DeliveryError("snapshot", 503, 3, DETECTION_ID, ALERT_ID)
        client = RecordingClient(failure, failure, success(with_snapshot=True))
        first = self.outbox.process_one(client, now=now)
        self.assertEqual(first.outcome, "retry")
        pending = AegironOutbox(self.db_path).get(entry.local_id)
        self.assertEqual(pending.state, "pending")
        self.assertEqual(pending.attempts, 1)
        self.assertGreater(pending.next_attempt_at, now)
        self.assertIsNone(pending.receipt)
        self.assertEqual(pending.failure["stage"], "snapshot")
        self.assertEqual(pending.failure["status"], 503)
        self.assertEqual(pending.failure["attempts"], 3)
        self.assertEqual(pending.failure["detection_id"], DETECTION_ID)
        self.assertEqual(pending.failure["alert_id"], ALERT_ID)
        self.assertEqual(AegironOutbox(self.db_path).process_one(client, now=pending.next_attempt_at - 0.01).outcome, "idle")
        self.assertEqual(len(client.calls), 1)

        second = AegironOutbox(self.db_path).process_one(client, now=pending.next_attempt_at)
        self.assertEqual(second.outcome, "retry")
        again = AegironOutbox(self.db_path).get(entry.local_id)
        self.assertEqual(again.attempts, 2)
        self.assertGreater(again.next_attempt_at - pending.next_attempt_at,
                           pending.next_attempt_at - now)
        result = AegironOutbox(self.db_path).process_one(client, now=again.next_attempt_at)
        self.assertEqual(result.outcome, "sent")
        self.assertEqual([item.to_json() for item in client.calls], [prepared.to_json()] * 3)
        self.assertEqual(AegironOutbox(self.db_path).get(entry.local_id).attempts, 3)

    def test_connection_loss_persists_pending_job_without_exposing_transport_details(self):
        entry = self.outbox.enqueue(prepared_event())
        client = RecordingClient(DeliveryError("detection", None, 3))
        result = self.outbox.process_one(client, now=entry.next_attempt_at)
        self.assertEqual(result.outcome, "retry")
        stored = AegironOutbox(self.db_path).get(entry.local_id)
        self.assertEqual(stored.state, "pending")
        self.assertIsNotNone(stored.failure)
        self.assertIsNone(stored.receipt)
        self.assertGreater(stored.next_attempt_at, entry.next_attempt_at)

    def test_backoff_starts_after_slow_delivery_finishes_instead_of_request_start(self):
        prepared = prepared_event(with_snapshot=True)
        entry = self.outbox.enqueue(prepared)
        start = entry.next_attempt_at + 1
        finish = start + 20
        clock = {"now": start}
        failed_calls = []

        class SlowFailureClient:
            def deliver(client, event):
                failed_calls.append(event)
                clock["now"] = finish
                raise DeliveryError("snapshot", 503, 3, DETECTION_ID, ALERT_ID)

        with patch("ai_outbox.time.time", side_effect=lambda: clock["now"]):
            result = self.outbox.process_one(SlowFailureClient())

        self.assertEqual(result.outcome, "retry")
        pending = AegironOutbox(self.db_path).get(entry.local_id)
        self.assertEqual(pending.state, "pending")
        self.assertEqual(pending.updated_at, finish)
        self.assertGreaterEqual(pending.next_attempt_at, finish + 1)
        retry_client = RecordingClient(success(with_snapshot=True))
        restarted = AegironOutbox(self.db_path)
        self.assertEqual(restarted.process_one(retry_client, now=finish).outcome, "idle")
        self.assertEqual(retry_client.calls, [])
        self.assertEqual(restarted.process_one(retry_client, now=pending.next_attempt_at).outcome, "sent")
        self.assertEqual([item.to_json() for item in failed_calls + retry_client.calls],
                         [prepared.to_json()] * 2)

    def test_repeated_transient_failures_keep_backoff_bounded_without_losing_job(self):
        entry = self.outbox.enqueue(prepared_event())
        client = RecordingClient(*(DeliveryError("detection", 503, 3) for _ in range(8)))
        now = entry.next_attempt_at
        delays = []
        for attempt in range(1, 9):
            result = AegironOutbox(self.db_path).process_one(client, now=now)
            self.assertEqual(result.outcome, "retry")
            pending = self.outbox.get(entry.local_id)
            self.assertEqual(pending.attempts, attempt)
            self.assertEqual(pending.state, "pending")
            delay = pending.next_attempt_at - now
            self.assertGreater(delay, 0)
            self.assertLessEqual(delay, 60)
            delays.append(delay)
            now = pending.next_attempt_at
        self.assertEqual(delays[-2:], [60, 60])
        self.assertEqual(self.outbox.summary(), {"pending": 1, "sent": 0, "blocked": 0, "total": 1})

    def test_auth_denials_retain_exact_pending_event_for_existing_auth_refresh(self):
        for status in (401, 403):
            with self.subTest(status=status):
                prepared = prepared_event(EVENT_ID if status == 401 else NEXT_EVENT_ID,
                                          with_snapshot=True)
                entry = self.outbox.enqueue(prepared)
                client = RecordingClient(DeliveryError("snapshot", status, 1,
                                                       DETECTION_ID, ALERT_ID),
                                         success(with_snapshot=True))
                result = self.outbox.process_one(client, now=entry.next_attempt_at)
                self.assertEqual(result.outcome, "auth-required")
                pending = AegironOutbox(self.db_path).get(entry.local_id)
                self.assertEqual(pending.state, "pending")
                self.assertEqual(pending.next_attempt_at, entry.next_attempt_at)
                self.assertEqual(pending.attempts, 1)
                self.assertIsNone(pending.receipt)
                self.assertEqual(pending.failure["stage"], "snapshot")
                self.assertEqual(pending.failure["status"], status)
                self.assertEqual(pending.failure["detection_id"], DETECTION_ID)
                self.assertEqual(pending.failure["alert_id"], ALERT_ID)
                with self.assertRaises(ClientValidationError):
                    self.outbox.retry_blocked(entry.local_id)
                recovered = AegironOutbox(self.db_path).process_one(client, now=pending.next_attempt_at)
                self.assertEqual(recovered.outcome, "sent")
                self.assertEqual([item.to_json() for item in client.calls],
                                 [prepared.to_json()] * 2)

    def test_terminal_snapshot_failure_is_blocked_and_keeps_confirmed_partial_ids(self):
        prepared = prepared_event(with_snapshot=True)
        entry = self.outbox.enqueue(prepared)
        client = RecordingClient(DeliveryError("snapshot", 409, 1, DETECTION_ID, ALERT_ID))
        result = self.outbox.process_one(client, now=entry.next_attempt_at)
        self.assertEqual(result.outcome, "blocked")
        stored = AegironOutbox(self.db_path).get(entry.local_id)
        self.assertEqual(stored.state, "blocked")
        self.assertEqual(stored.failure, result.failure)
        self.assertEqual(stored.failure["stage"], "snapshot")
        self.assertEqual(stored.failure["status"], 409)
        self.assertEqual(stored.failure["attempts"], 1)
        self.assertEqual(stored.failure["detection_id"], DETECTION_ID)
        self.assertEqual(stored.failure["alert_id"], ALERT_ID)
        self.assertIsNone(stored.receipt)
        self.assertEqual(self.outbox.summary(), {"pending": 0, "sent": 0, "blocked": 1, "total": 1})
        self.assertEqual(self.outbox.process_one(client, now=entry.next_attempt_at + 3600).outcome, "idle")
        self.assertEqual(len(client.calls), 1)

    def test_malformed_success_cannot_mark_job_sent_or_automatically_retry_it(self):
        entry = self.outbox.enqueue(prepared_event())
        calls = []

        def transport(method, url, headers, body, timeout_seconds):
            calls.append(body)
            return HttpResponse(200, {"Content-Type": "application/json"}, b"{}")

        client = AegironAiClient("http://127.0.0.1:1", lambda: {"Cookie": "fixture=value"},
                                max_attempts=1, transport=transport)
        result = self.outbox.process_one(client, now=entry.next_attempt_at)
        self.assertEqual(result.outcome, "blocked")
        self.assertEqual(self.outbox.get(entry.local_id).state, "blocked")
        self.assertIsNone(self.outbox.get(entry.local_id).receipt)
        self.assertEqual(self.outbox.process_one(client, now=entry.next_attempt_at + 3600).outcome, "idle")
        self.assertEqual(len(calls), 1)

    def test_explicit_blocked_retry_reuses_original_identity_without_new_row(self):
        prepared = prepared_event(with_snapshot=True)
        entry = self.outbox.enqueue(prepared)
        client = RecordingClient(DeliveryError("snapshot", 409, 1, DETECTION_ID, ALERT_ID),
                                 success(with_snapshot=True))
        self.outbox.process_one(client, now=entry.next_attempt_at)
        retried = AegironOutbox(self.db_path).retry_blocked(entry.local_id)
        self.assertEqual(retried.local_id, entry.local_id)
        self.assertEqual(retried.event_id, EVENT_ID)
        self.assertEqual(retried.state, "pending")
        self.assertEqual(self.outbox.summary()["total"], 1)
        result = self.outbox.process_one(client, now=retried.next_attempt_at)
        self.assertEqual(result.outcome, "sent")
        self.assertEqual([item.to_json() for item in client.calls], [prepared.to_json()] * 2)

    def test_corrupt_persisted_event_is_blocked_before_any_delivery_call(self):
        entry = self.outbox.enqueue(prepared_event(with_snapshot=True))
        with closing(sqlite3.connect(self.db_path)) as connection, connection:
            connection.execute("UPDATE outbox_events SET prepared_json = ? WHERE local_id = ?",
                               ('{"broken":true}', entry.local_id))
        client = RecordingClient()
        result = AegironOutbox(self.db_path).process_one(client, now=entry.next_attempt_at)
        self.assertEqual(result.outcome, "blocked")
        self.assertEqual(AegironOutbox(self.db_path).get(entry.local_id).state, "blocked")
        self.assertEqual(client.calls, [])
        self.assertIsNone(result.receipt)

    def test_valid_json_with_changed_stored_identity_is_blocked_before_transport(self):
        entry = self.outbox.enqueue(prepared_event())
        different_event = prepared_event(NEXT_EVENT_ID)
        with closing(sqlite3.connect(self.db_path)) as connection, connection:
            connection.execute("UPDATE outbox_events SET prepared_json = ? WHERE local_id = ?",
                               (different_event.to_json(), entry.local_id))
        client = RecordingClient()
        result = AegironOutbox(self.db_path).process_one(client, now=entry.next_attempt_at)
        self.assertEqual(result.outcome, "blocked")
        self.assertEqual(result.event_id, EVENT_ID)
        self.assertEqual(self.outbox.get(entry.local_id).state, "blocked")
        self.assertEqual(client.calls, [])

    def test_explicit_worker_lock_supports_owner_but_rejects_other_instance(self):
        entry = self.outbox.enqueue(prepared_event())
        other = AegironOutbox(self.db_path)
        client = RecordingClient(success())
        with self.outbox.worker_lock():
            with self.assertRaises(OutboxBusyError):
                other.process_one(client, now=entry.next_attempt_at)
            self.assertEqual(self.outbox.process_one(client, now=entry.next_attempt_at).outcome, "sent")
        self.assertEqual(len(client.calls), 1)
        with other.worker_lock():
            self.assertEqual(other.process_one(client, now=entry.next_attempt_at).outcome, "idle")

    def test_delivery_callback_cannot_recursively_process_its_in_flight_event(self):
        entry = self.outbox.enqueue(prepared_event())
        nested_client = RecordingClient(success())
        calls = []
        test = self

        class ReentrantClient:
            def deliver(client, event):
                calls.append(event)
                with test.assertRaises(OutboxBusyError):
                    test.outbox.process_one(nested_client, now=entry.next_attempt_at)
                return success()

        result = self.outbox.process_one(ReentrantClient(), now=entry.next_attempt_at)
        self.assertEqual(result.outcome, "sent")
        self.assertEqual(len(calls), 1)
        self.assertEqual(nested_client.calls, [])
        self.assertEqual(self.outbox.get(entry.local_id).attempts, 1)

    def test_long_delivery_keeps_exclusive_lock_and_does_not_block_enqueue(self):
        prepared = prepared_event()
        entry = self.outbox.enqueue(prepared)
        entered, release = threading.Event(), threading.Event()
        calls, outcomes, failures = [], [], []

        class WaitingClient:
            def deliver(client, event):
                calls.append(event)
                entered.set()
                if not release.wait(15):
                    raise AssertionError("Test delivery was not released")
                return success()

        def work():
            try:
                outcomes.append(self.outbox.process_one(WaitingClient(), now=entry.next_attempt_at))
            except BaseException as error:
                failures.append(error)

        worker = threading.Thread(target=work)
        worker.start()
        try:
            self.assertTrue(entered.wait(10), "First worker did not start delivery")
            other = AegironOutbox(self.db_path)
            self.assertEqual(other.get(entry.local_id).state, "pending")
            self.assertEqual(other.get(entry.local_id).attempts, 1)
            # A wall-clock jump must not turn the long-running owner into an
            # expired lease and allow a second delivery of the same event.
            with self.assertRaises(OutboxBusyError):
                other.process_one(RecordingClient(), now=entry.next_attempt_at + 24 * 3600)
            with self.assertRaises(OutboxBusyError):
                self.outbox.process_one(RecordingClient(), now=entry.next_attempt_at)
            queued = other.enqueue(prepared_event(NEXT_EVENT_ID))
            self.assertEqual(queued.state, "pending")
            self.assertEqual(other.summary()["total"], 2)
            self.assertEqual(len(calls), 1)
        finally:
            release.set()
            worker.join(10)
        self.assertFalse(worker.is_alive())
        self.assertEqual(failures, [])
        self.assertEqual([item.outcome for item in outcomes], ["sent"])
        self.assertEqual(calls[0].to_json(), prepared.to_json())

    def test_worker_lock_is_exclusive_across_processes_and_released_on_exit(self):
        child_code = """
import sys
sys.path.insert(0, sys.argv[1])
from ai_outbox import AegironOutbox, OutboxBusyError
try:
    with AegironOutbox(sys.argv[2]).worker_lock():
        print('ACQUIRED', flush=True)
except OutboxBusyError:
    print('BUSY', flush=True)
"""
        command = [sys.executable, "-c", child_code, str(AI_DIRECTORY), str(self.db_path)]
        with self.outbox.worker_lock():
            result = subprocess.run(command, capture_output=True, text=True, timeout=15)
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual(result.stdout.strip(), "BUSY")
        result = subprocess.run(command, capture_output=True, text=True, timeout=15)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout.strip(), "ACQUIRED")

    def test_crashed_worker_leaves_recoverable_frozen_job_and_releases_os_lock(self):
        prepared = prepared_event(with_snapshot=True)
        entry = self.outbox.enqueue(prepared)
        child_code = """
import sys
sys.path.insert(0, sys.argv[1])
from ai_outbox import AegironOutbox
class WaitingClient:
    def deliver(self, prepared):
        print('DELIVERY_STARTED', flush=True)
        sys.stdin.read(1)
        raise RuntimeError('Test child should be terminated')
AegironOutbox(sys.argv[2]).process_one(WaitingClient(), now=float(sys.argv[3]))
"""
        child = subprocess.Popen(
            [sys.executable, "-c", child_code, str(AI_DIRECTORY), str(self.db_path),
             str(entry.next_attempt_at)],
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
            text=True,
        )
        lines = queue.Queue()
        reader = threading.Thread(target=lambda: lines.put(child.stdout.readline()), daemon=True)
        reader.start()
        try:
            self.assertEqual(lines.get(timeout=15).strip(), "DELIVERY_STARTED")
            recovered = AegironOutbox(self.db_path)
            self.assertEqual(recovered.get(entry.local_id).state, "pending")
            self.assertEqual(recovered.get(entry.local_id).attempts, 1)
            with self.assertRaises(OutboxBusyError):
                recovered.process_one(RecordingClient(), now=entry.next_attempt_at + 3600)
        finally:
            if child.poll() is None:
                child.kill()
            child.communicate(timeout=10)
            reader.join(5)
        client = RecordingClient(success(with_snapshot=True))
        result = AegironOutbox(self.db_path).process_one(client, now=entry.next_attempt_at + 3600)
        self.assertEqual(result.outcome, "sent")
        self.assertEqual(client.calls[0].to_json(), prepared.to_json())
        self.assertEqual(self.outbox.get(entry.local_id).attempts, 2)


if __name__ == "__main__":
    unittest.main()
