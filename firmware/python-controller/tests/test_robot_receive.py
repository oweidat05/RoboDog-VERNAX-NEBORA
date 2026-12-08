import struct
import sys
import unittest
from pathlib import Path

ROBOT_DIR = Path(__file__).resolve().parents[2] / "micropython-robot"
sys.path.insert(0, str(ROBOT_DIR))

from robot import accept_counter, parse_lab_frame  # noqa: E402


class RobotReceiveTests(unittest.TestCase):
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
