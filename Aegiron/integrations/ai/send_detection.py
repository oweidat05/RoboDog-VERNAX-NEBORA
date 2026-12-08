"""Prepare once, inspect offline, then explicitly deliver a saved AI event.

This CLI is an integration example, not an inference model or a camera reader.
No network request is made by prepare, demo, or inspect.
"""
import argparse
import base64
from dataclasses import asdict
from datetime import datetime, timezone
import getpass
import json
from pathlib import Path
import re
import struct
import sys
import time
from uuid import uuid4
import zlib

from aegiron_ai_client import (
    AegironAiClient, ClientValidationError, DeliveryError, PreparedDetection,
    prepare_detection,
)
from ai_outbox import AegironOutbox, OutboxBusyError, OutboxStorageError

MAX_IMAGE_BYTES = 2 * 1024 * 1024
MAX_PREPARED_BYTES = 4 * 1024 * 1024


def read_bounded(path, maximum):
    with Path(path).open("rb") as file:
        content = file.read(maximum + 1)
    if len(content) > maximum:
        raise ValueError("Input file exceeds the supported size.")
    return content


def save_prepared(prepared, output):
    destination = Path(output)
    destination.parent.mkdir(parents=True, exist_ok=True)
    # An existing event must not be replaced with a newly generated UUID on retry.
    with destination.open("x", encoding="utf-8") as file:
        file.write(prepared.to_json())
        file.write("\n")
    print("Prepared event saved: " + str(destination))
    inspect_prepared(prepared)


def inspect_prepared(prepared):
    event = json.loads(prepared.detection_json)
    snapshot = json.loads(prepared.snapshot_json) if prepared.snapshot_json else None
    summary = {
        "robotId": prepared.robot_id,
        "eventId": event["detectionId"],
        "cameraId": event["cameraId"],
        "model": event["model"],
        "objectType": event["objectType"],
        "detectedAt": event["detectedAt"],
        "hasSnapshot": snapshot is not None,
        "snapshotMimeType": snapshot["mimeType"] if snapshot else None,
        "snapshotByteSize": len(base64.b64decode(snapshot["dataBase64"])) if snapshot else None,
        "boundingBox": snapshot.get("boundingBox") if snapshot else None,
    }
    print(json.dumps(summary, ensure_ascii=False, indent=2))
    print("No network request has been made by this preparation/inspection.")


def prepare_file(args):
    source = Path(args.event)
    spec = json.loads(read_bounded(source, 64 * 1024).decode("utf-8"))
    if not isinstance(spec, dict) or set(spec) - {"robotId", "detection", "snapshot"}:
        raise ValueError("Event file must contain robotId, detection, and optional snapshot.")
    event = spec.get("detection")
    if not isinstance(event, dict):
        raise ValueError("detection must be an object.")
    event = dict(event)
    if "detectionId" not in event:
        event["detectionId"] = str(uuid4())
    snapshot_spec = spec.get("snapshot")
    snapshot = None
    if snapshot_spec is not None:
        if not isinstance(snapshot_spec, dict) or set(snapshot_spec) - {"imagePath", "mimeType", "capturedAt", "boundingBox"}:
            raise ValueError("snapshot must contain only imagePath, mimeType, capturedAt and optional boundingBox.")
        image_path = snapshot_spec.get("imagePath")
        if not isinstance(image_path, str) or not image_path:
            raise ValueError("snapshot.imagePath must identify the actual saved frame.")
        frame = Path(image_path)
        if not frame.is_absolute():
            frame = source.parent / frame
        snapshot = {key: value for key, value in snapshot_spec.items() if key != "imagePath"}
        snapshot["dataBase64"] = base64.b64encode(read_bounded(frame, MAX_IMAGE_BYTES)).decode("ascii")
    prepared = prepare_detection(spec.get("robotId"), event, snapshot)
    save_prepared(prepared, args.output)


def synthetic_frame():
    """Create a small PNG fixture from scratch without image libraries."""
    width, height = 320, 180
    rows = bytearray()
    for y in range(height):
        rows.append(0)
        for x in range(width):
            rows.extend((72, 156, 184) if 112 <= x < 202 and 35 <= y < 150 else (17, 32, 44))

    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xffffffff)

    return (b"\x89PNG\r\n\x1a\n"
            + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(bytes(rows))) + chunk(b"IEND", b""))


def prepare_demo(args):
    observed = datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")
    event = {
        "detectionId": str(uuid4()), "cameraId": args.camera_id,
        "model": {"name": "aegiron-integration-demo", "version": "synthetic-1"},
        "objectType": "synthetic-integration-test", "confidence": 0.89,
        "severity": "caution", "detectedAt": observed,
    }
    snapshot = {
        "mimeType": "image/png", "dataBase64": base64.b64encode(synthetic_frame()).decode("ascii"),
        "capturedAt": observed, "boundingBox": {"x": 0.35, "y": 0.19, "width": 0.29, "height": 0.65},
    }
    save_prepared(prepare_detection(args.robot_id, event, snapshot), args.output)
    print("Synthetic test event only: no camera or AI model was used.")


def load_prepared(path):
    return PreparedDetection.from_json(read_bounded(path, MAX_PREPARED_BYTES).decode("utf-8"))


def deliver_file(args):
    prepared = load_prepared(args.prepared)
    client = authenticated_client(args.base_url)
    result = client.deliver(prepared)
    print("Delivery confirmed by the backend.")
    print(json.dumps({
        "detectionId": result.detection_id, "alertId": result.alert_id,
        "detectionWasCreated": result.detection_was_created,
        "snapshotMediaId": result.snapshot_media_id,
        "snapshotWasCreated": result.snapshot_was_created,
    }, indent=2))


def authenticated_client(base_url):
    # Existing authentication is supplied at run time and never written in the event file.
    if not sys.stdin.isatty():
        raise ValueError("Interactive session entry requires a terminal.")
    client = AegironAiClient(base_url, auth_headers=lambda: {"Cookie": "aegiron_session=" + token})
    token = getpass.getpass("Existing aegiron_session token (not your password): ")
    if not re.fullmatch(r"[A-Za-z0-9_-]{43}", token):
        raise ValueError("A valid existing session token is required.")
    return client


def positive_integer(value):
    if not re.fullmatch(r"[1-9][0-9]*", value):
        raise argparse.ArgumentTypeError("Expected a positive integer.")
    result = int(value)
    if result > 1_000_000:
        raise argparse.ArgumentTypeError("Value exceeds the supported limit.")
    return result


def enqueue_file(args):
    entry = AegironOutbox(args.db).enqueue(load_prepared(args.prepared))
    print(json.dumps(asdict(entry), indent=2))
    print("Event saved in the local outbox. No network request has been made.")


def outbox_status(args):
    outbox = AegironOutbox(args.db)
    value = asdict(outbox.get(args.local_id)) if args.local_id else outbox.summary()
    print(json.dumps(value, indent=2))


def retry_event(args):
    entry = AegironOutbox(args.db).retry_blocked(args.local_id)
    print(json.dumps(asdict(entry), indent=2))
    print("Original event is pending again. No network request has been made.")


def flush_outbox(args):
    outbox = AegironOutbox(args.db)
    with outbox.worker_lock():
        initial_pending = outbox.summary()["pending"]
        if not args.watch and initial_pending == 0:
            print("No pending events in the local outbox.")
            return
        client = authenticated_client(args.base_url)
        limit = args.max_events if args.max_events else (None if args.watch else initial_pending)
        processed = 0
        attention_ids = set()
        while limit is None or processed < limit:
            result = outbox.process_one(client)
            if result.outcome == "idle":
                if not args.watch:
                    break
                time.sleep(args.poll_seconds)
                continue
            processed += 1
            print(json.dumps(asdict(result), indent=2))
            if result.outcome in ("retry", "blocked"):
                attention_ids.add(result.local_id)
            elif result.outcome == "sent":
                attention_ids.discard(result.local_id)
            if result.outcome == "auth-required":
                print("Worker stopped: supply a valid existing session before restarting. Events remain pending.")
                raise DeliveryError("authentication", result.failure.get("status"), 1)
        print(json.dumps(outbox.summary(), indent=2))
        return 3 if attention_ids else 0


def parser():
    result = argparse.ArgumentParser(description=__doc__)
    commands = result.add_subparsers(dest="command", required=True)
    prepare = commands.add_parser("prepare", help="Freeze a real result and optional saved frame; no network.")
    prepare.add_argument("--event", required=True)
    prepare.add_argument("--output", required=True)
    prepare.set_defaults(action=prepare_file)
    demo = commands.add_parser("demo", help="Prepare a clearly labeled synthetic event; no network.")
    demo.add_argument("--robot-id", required=True)
    demo.add_argument("--camera-id", required=True)
    demo.add_argument("--output", required=True)
    demo.set_defaults(action=prepare_demo)
    inspect = commands.add_parser("inspect", help="Read a prepared event summary; no network.")
    inspect.add_argument("--prepared", required=True)
    inspect.set_defaults(action=lambda args: inspect_prepared(load_prepared(args.prepared)))
    send = commands.add_parser("send", help="Send one previously prepared event using an existing session.")
    send.add_argument("--prepared", required=True)
    send.add_argument("--base-url", default="http://127.0.0.1:3000")
    send.set_defaults(action=deliver_file)
    enqueue = commands.add_parser("enqueue", help="Save a prepared event in a durable local outbox; no network.")
    enqueue.add_argument("--prepared", required=True)
    enqueue.add_argument("--db", default="outbox/ai.sqlite3")
    enqueue.set_defaults(action=enqueue_file)
    status = commands.add_parser("status", help="Inspect local outbox counts or one event; no network.")
    status.add_argument("--db", default="outbox/ai.sqlite3")
    status.add_argument("--local-id", type=positive_integer)
    status.set_defaults(action=outbox_status)
    retry = commands.add_parser("retry", help="Requeue one blocked original event after manual reconciliation; no network.")
    retry.add_argument("--db", default="outbox/ai.sqlite3")
    retry.add_argument("--local-id", required=True, type=positive_integer)
    retry.set_defaults(action=retry_event)
    flush = commands.add_parser("flush", help="Deliver due outbox events using one existing session.")
    flush.add_argument("--db", default="outbox/ai.sqlite3")
    flush.add_argument("--base-url", default="http://127.0.0.1:3000")
    flush.add_argument("--watch", action="store_true", help="Keep watching for due events until interrupted.")
    flush.add_argument("--max-events", type=positive_integer)
    flush.add_argument("--poll-seconds", type=positive_integer, default=2)
    flush.set_defaults(action=flush_outbox)
    return result


def main(argv=None):
    args = parser().parse_args(argv)
    try:
        result = args.action(args)
        return result if type(result) is int else 0
    except DeliveryError as error:
        print("Delivery was not fully confirmed.", file=sys.stderr)
        print("Stage: " + error.stage + "; HTTP status: " + str(error.status), file=sys.stderr)
        if error.detection_id:
            print("Confirmed detection: " + error.detection_id, file=sys.stderr)
        if error.alert_id:
            print("Confirmed alert: " + error.alert_id, file=sys.stderr)
        print("Keep the prepared file. Retry that same event after addressing the reported failure.", file=sys.stderr)
        return 3
    except FileExistsError:
        print("Output already exists. Use that existing prepared file for retries, or choose a new path for a new event.", file=sys.stderr)
        return 2
    except OutboxBusyError:
        print("Another worker is using this outbox. Stop it or use its existing queue.", file=sys.stderr)
        return 2
    except OutboxStorageError:
        print("Local outbox could not be read or updated. Keep it and check storage before restarting.", file=sys.stderr)
        return 2
    except (ClientValidationError, ValueError, OSError) as error:
        # Avoid raw OS/network errors that could contain credentials or request data.
        print("Invalid input or unreadable file. Check the event, image, session, and output path.", file=sys.stderr)
        return 2
    except (KeyboardInterrupt, EOFError):
        print("Cancelled. The prepared event was not replaced.", file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
