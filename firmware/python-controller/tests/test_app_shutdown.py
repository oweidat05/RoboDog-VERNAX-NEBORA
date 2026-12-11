import io
import sys
import unittest
from contextlib import redirect_stdout
from types import SimpleNamespace
from unittest.mock import patch

from robodog_controller import app
from robodog_controller.protocol import ArmState, CommandPacket, LabCommand
from robodog_controller.transport import MockTransport, SerialTransport


class RecordingTransport(MockTransport):
    def __init__(self, fail_write=None):
        super().__init__()
        self.events = []
        self.fail_write = fail_write

    def send(self, payload):
        self.events.append(("send", payload))
        if sum(kind == "send" for kind, _ in self.events) == self.fail_write:
            raise OSError("Synthetic write failed")
        super().send(payload)

    def close(self):
        self.events.append(("close", None))


class ControllerShutdownTests(unittest.TestCase):
    def run_mock(self, args, transport, keyboard=""):
        with patch.object(app, "_build_transport", return_value=transport), patch.object(
            app.time, "sleep"
        ), patch.object(sys, "stdin", io.StringIO(keyboard)), redirect_stdout(io.StringIO()):
            return app.main(args)

    def assert_stop_before_close(self, transport, mode):
        self.assertEqual(transport.events[-1], ("close", None))
        self.assertEqual(sum(kind == "close" for kind, _ in transport.events), 1)
        kind, payload = transport.events[-2]
        self.assertEqual(kind, "send")
        if mode == "pdf":
            stop = CommandPacket.unpack(payload)
            self.assertEqual(stop.state, ArmState.LOCAL_STOP)
            self.assertEqual((stop.forward, stop.lateral, stop.yaw, stop.height, stop.flags), (0, 0, 0, 0, 0))
        else:
            self.assertEqual(LabCommand.unpack(payload).command, "S")

    def test_demo_sends_a_final_stop_in_each_mode(self):
        for mode in ("pdf", "lab"):
            with self.subTest(mode=mode):
                transport = RecordingTransport()
                self.assertEqual(self.run_mock(["--demo", "--mode", mode, "--ticks", "2"], transport), 0)
                self.assertEqual(len(transport.sent), 3)
                self.assert_stop_before_close(transport, mode)

    def test_interactive_quit_and_eof_both_send_stop(self):
        for keyboard in ("e\nw\nq\n", "e\nw\n"):
            with self.subTest(keyboard=keyboard):
                transport = RecordingTransport()
                self.assertEqual(self.run_mock(["--transport", "serial", "--mode", "lab"], transport, keyboard), 0)
                self.assertEqual(len(transport.sent), 3)
                self.assert_stop_before_close(transport, "lab")

    def test_transport_failure_during_motion_still_attempts_stop_and_closes(self):
        transport = RecordingTransport(fail_write=1)
        with self.assertRaisesRegex(OSError, "Synthetic write failed"):
            self.run_mock(["--demo", "--mode", "pdf", "--ticks", "2"], transport)
        self.assert_stop_before_close(transport, "pdf")

    def test_failed_final_stop_still_closes_and_reports_the_failure(self):
        transport = RecordingTransport(fail_write=3)
        with self.assertRaisesRegex(OSError, "Synthetic write failed"):
            self.run_mock(["--demo", "--mode", "lab", "--ticks", "2"], transport)
        self.assert_stop_before_close(transport, "lab")

    def test_serial_bridge_bounds_writes_and_detects_a_partial_frame(self):
        class FakeSerial:
            def __init__(self, _port, **options):
                self.options = options

            def write(self, frame):
                return len(frame) - 1

        with patch.dict(sys.modules, {"serial": SimpleNamespace(Serial=FakeSerial)}):
            transport = SerialTransport("synthetic-port")
            self.assertGreater(transport._serial.options["write_timeout"], 0)
            self.assertLessEqual(transport._serial.options["write_timeout"], 0.5)
            with self.assertRaisesRegex(OSError, "complete frame"):
                transport.send(b"synthetic")
