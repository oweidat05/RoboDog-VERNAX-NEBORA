import io
import runpy
import struct
import sys
import unittest
from contextlib import ExitStack, redirect_stdout
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock, patch

ROBOT_DIR = Path(__file__).resolve().parents[2] / "micropython-robot"
sys.path.insert(0, str(ROBOT_DIR))

import robot  # noqa: E402
from robot import accept_counter, parse_lab_frame  # noqa: E402


class RobotReceiveTests(unittest.TestCase):
    def test_import_and_parse_with_micropython_struct_functions(self):
        portable_struct = SimpleNamespace(calcsize=struct.calcsize, unpack=struct.unpack)
        with patch.dict(sys.modules, {"struct": portable_struct}):
            receiver = runpy.run_path(str(ROBOT_DIR / "robot.py"))
        self.assertEqual(receiver["parse_lab_frame"](struct.pack("<IB3x", 7, ord("F"))), (7, "F"))

    def test_parse_8_byte_lab_frame(self):
        raw = struct.pack("<IB3x", 7, ord("F"))
        self.assertEqual(parse_lab_frame(raw), (7, "F"))

    def test_reject_wrong_size_or_letter(self):
        self.assertIsNone(parse_lab_frame(b"\x00\x00\x00\x00F"))
        self.assertIsNone(parse_lab_frame(struct.pack("<IB3x", 1, ord("Z"))))

    def test_replay_counter(self):
        self.assertTrue(accept_counter(None, 0))
        self.assertTrue(accept_counter(0, 1))
        self.assertFalse(accept_counter(5, 5))
        self.assertFalse(accept_counter(5, 4))


class RobotMotionTimeoutTests(unittest.TestCase):
    peer = b"\x02\x00\x00\x00\x00\x01"
    tick_period = 65536

    def setUp(self):
        self.now = 0
        self.radio = Mock()
        self.radio.recv.return_value = (None, None)
        station = Mock()
        station.config.return_value = self.peer
        clock = SimpleNamespace(
            ticks_ms=lambda: self.now % self.tick_period,
            ticks_diff=lambda newer, older: (newer - older + self.tick_period // 2)
            % self.tick_period - self.tick_period // 2,
        )
        context = ExitStack()
        self.addCleanup(context.close)
        context.enter_context(redirect_stdout(io.StringIO()))
        context.enter_context(patch.object(robot, "time", clock, create=True))
        context.enter_context(patch.object(robot, "CONTROLLER_MAC", self.peer))
        with patch.dict(sys.modules, {
            "network": SimpleNamespace(WLAN=lambda _mode: station, STA_IF=0),
            "espnow": SimpleNamespace(ESPNow=lambda: self.radio),
        }):
            self.receiver = robot.RobotReceiver()
        self.commands = []
        self.receiver.apply_command = self.commands.append

    def send(self, counter, command):
        return self.receiver.handle_frame(self.peer, struct.pack("<IB3x", counter, ord(command)))

    def start_motion(self):
        self.assertTrue(self.send(0, "S"))
        self.assertTrue(self.send(1, "F"))

    def test_start_requires_an_accepted_stop(self):
        self.assertFalse(self.send(0, "F"))
        self.assertEqual(self.commands, [])
        self.assertTrue(self.send(1, "S"))
        self.assertTrue(self.send(2, "F"))
        self.assertEqual(self.commands, ["S", "F"])

    def test_silence_stops_motion_and_requires_stop_before_resuming(self):
        self.start_motion()
        self.now = 299
        self.receiver.listen_once()
        self.radio.recv.assert_called_once_with(1)
        self.assertEqual(self.commands, ["S", "F"])
        self.now = 300
        self.receiver.listen_once()
        self.assertFalse(self.send(2, "F"))
        self.assertEqual(self.commands, ["S", "F", "S"])
        self.assertTrue(self.send(3, "S"))
        self.assertTrue(self.send(4, "F"))
        self.assertEqual(self.commands, ["S", "F", "S", "S", "F"])

    def test_valid_motion_renews_lease_and_explicit_stop_clears_it(self):
        self.start_motion()
        self.now = 250
        self.assertTrue(self.send(2, "L"))
        self.now = 500
        self.receiver.listen_once()
        self.assertEqual(self.commands, ["S", "F", "L"])
        self.assertTrue(self.send(3, "S"))
        self.now = 900
        self.receiver.listen_once()
        self.assertEqual(self.commands, ["S", "F", "L", "S"])

    def test_clock_wrap_and_invalid_frame_do_not_extend_motion(self):
        self.now = self.tick_period - 100
        self.start_motion()
        self.now += 299
        self.radio.recv.return_value = (self.peer, b"invalid")
        self.assertFalse(self.receiver.listen_once())
        self.assertEqual(self.commands, ["S", "F"])
        self.now += 1
        self.assertFalse(self.receiver.listen_once())
        self.assertEqual(self.commands, ["S", "F", "S"])

    def test_receive_error_stops_active_motion(self):
        self.start_motion()
        self.radio.recv.side_effect = OSError("fixture radio stopped")
        with self.assertRaisesRegex(OSError, "fixture radio stopped"):
            self.receiver.listen()
        self.assertEqual(self.commands, ["S", "F", "S"])

    def test_interruption_during_stop_output_retries_stop_on_exit(self):
        self.start_motion()
        self.radio.recv.return_value = (self.peer, struct.pack("<IB3x", 2, ord("S")))
        attempts = []

        def apply(command):
            attempts.append(command)
            if len(attempts) == 1:
                raise KeyboardInterrupt("fixture output interrupted")
            self.commands.append(command)

        self.receiver.apply_command = apply
        with self.assertRaisesRegex(KeyboardInterrupt, "fixture output interrupted"):
            self.receiver.listen()
        self.assertEqual(attempts, ["S", "S"])
        self.assertEqual(self.commands, ["S", "F", "S"])
