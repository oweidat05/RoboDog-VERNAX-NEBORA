import base64
import contextlib
import io
import json
from pathlib import Path
import struct
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import send_detection
from aegiron_ai_client import DeliveryError, DeliveryResult, PreparedDetection
from ai_outbox import AegironOutbox

ROBOT = "00000000-0000-4000-8000-000000000001"
CAMERA = "00000000-0000-4000-8000-000000000002"


class CliTests(unittest.TestCase):
    def invoke(self, arguments):
        output, error = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(output), contextlib.redirect_stderr(error):
            code = send_detection.main(arguments)
        return code, output.getvalue(), error.getvalue()

    def test_demo_is_offline_and_inspection_preserves_exact_saved_event(self):
        with tempfile.TemporaryDirectory() as directory:
            target = Path(directory) / "event.json"
            code, output, error = self.invoke(["demo", "--robot-id", ROBOT, "--camera-id", CAMERA, "--output", str(target)])
            self.assertEqual(code, 0, error)
            self.assertIn("Synthetic test event", output)
            self.assertIn("No network request", output)
            original = target.read_bytes()
            prepared = PreparedDetection.from_json(original.decode())
            self.assertEqual(prepared.robot_id, ROBOT)
            snapshot = json.loads(prepared.snapshot_json)
            image = base64.b64decode(snapshot["dataBase64"])
            self.assertEqual(image[:8], b"\x89PNG\r\n\x1a\n")
            self.assertEqual(struct.unpack(">II", image[16:24]), (320, 180))
            self.assertNotIn(snapshot["dataBase64"], output)
            self.assertNotIn("Cookie", original.decode())
            code, summary, error = self.invoke(["inspect", "--prepared", str(target)])
            self.assertEqual(code, 0, error)
            self.assertIn(json.loads(prepared.detection_json)["detectionId"], summary)
            self.assertEqual(target.read_bytes(), original)
            code, _, error = self.invoke(["demo", "--robot-id", ROBOT, "--camera-id", CAMERA, "--output", str(target)])
            self.assertEqual(code, 2)
            self.assertIn("Output already exists", error)
            self.assertEqual(target.read_bytes(), original)

    def test_prepare_freezes_image_bytes_and_keeps_caller_event_id(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            frame = root / "frame.png"
            frame.write_bytes(send_detection.synthetic_frame())
            spec = {"robotId": ROBOT, "detection": {
                "detectionId": "00000000-0000-4000-8000-000000000003", "cameraId": CAMERA,
                "model": {"name": "test", "version": "1"}, "objectType": "test",
                "confidence": 0.89, "severity": "caution", "detectedAt": "2026-10-01T00:00:00Z",
            }, "snapshot": {"imagePath": "frame.png", "mimeType": "image/png", "capturedAt": "2026-10-01T00:00:00Z"}}
            source, target = root / "input.json", root / "prepared.json"
            source.write_text(json.dumps(spec), encoding="utf-8")
            code, _, error = self.invoke(["prepare", "--event", str(source), "--output", str(target)])
            self.assertEqual(code, 0, error)
            frozen = target.read_bytes()
            prepared = PreparedDetection.from_json(frozen.decode())
            self.assertEqual(json.loads(prepared.detection_json)["detectionId"], spec["detection"]["detectionId"])
            frame.write_bytes(b"changed file")
            self.assertEqual(target.read_bytes(), frozen)
            self.assertEqual(base64.b64decode(json.loads(prepared.snapshot_json)["dataBase64"]), send_detection.synthetic_frame())

    def test_oversized_frame_and_invalid_event_do_not_produce_prepared_file(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            source, target = root / "input.json", root / "prepared.json"
            source.write_text('{"robotId":"bad","detection":{}}', encoding="utf-8")
            self.assertEqual(self.invoke(["prepare", "--event", str(source), "--output", str(target)])[0], 2)
            self.assertFalse(target.exists())
            (root / "large.png").write_bytes(b"x" * (send_detection.MAX_IMAGE_BYTES + 1))
            source.write_text(json.dumps({"robotId": ROBOT, "detection": {}, "snapshot": {"imagePath": "large.png"}}), encoding="utf-8")
            self.assertEqual(self.invoke(["prepare", "--event", str(source), "--output", str(target)])[0], 2)
            self.assertFalse(target.exists())

    def queued_event(self, root, name, database):
        target = root / (name + ".json")
        self.assertEqual(self.invoke(["demo", "--robot-id", ROBOT, "--camera-id", CAMERA,
                                     "--output", str(target)])[0], 0)
        prepared = PreparedDetection.from_json(target.read_text(encoding="utf-8"))
        self.assertEqual(self.invoke(["enqueue", "--prepared", str(target), "--db", str(database)])[0], 0)
        return target, prepared

    def test_outbox_commands_persist_one_event_and_flush_only_pending_work(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            database = root / "queue.sqlite3"
            target, prepared = self.queued_event(root, "one", database)
            code, output, error = self.invoke(["enqueue", "--prepared", str(target), "--db", str(database)])
            self.assertEqual(code, 0, error)
            self.assertNotIn(json.loads(prepared.snapshot_json)["dataBase64"], output)
            code, output, error = self.invoke(["status", "--db", str(database)])
            self.assertEqual(code, 0, error)
            self.assertEqual(json.loads(output), {"pending": 1, "sent": 0, "blocked": 0, "total": 1})
            calls = []
            class Client:
                def deliver(self, event):
                    calls.append(event)
                    return DeliveryResult(ROBOT, CAMERA, True, ROBOT, True)
            with patch.object(send_detection, "authenticated_client", return_value=Client()) as authenticate:
                self.assertEqual(self.invoke(["flush", "--db", str(database)])[0], 0)
                self.assertEqual(self.invoke(["flush", "--db", str(database)])[0], 0)
                authenticate.assert_called_once()
            self.assertEqual(calls, [prepared])
            self.assertEqual(AegironOutbox(database).summary()["sent"], 1)

    def test_flush_stops_on_authentication_failure_without_losing_other_events(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            database = root / "queue.sqlite3"
            self.queued_event(root, "one", database)
            self.queued_event(root, "two", database)
            calls = []
            class Client:
                def deliver(self, event):
                    calls.append(event)
                    raise DeliveryError("detection", 401, 1)
            with patch.object(send_detection, "authenticated_client", return_value=Client()):
                code, output, error = self.invoke(["flush", "--db", str(database)])
            self.assertEqual(code, 3)
            self.assertIn("Worker stopped", output)
            self.assertIn("HTTP status: 401", error)
            self.assertEqual(len(calls), 1)
            self.assertEqual(AegironOutbox(database).summary()["pending"], 2)


if __name__ == "__main__":
    unittest.main()
