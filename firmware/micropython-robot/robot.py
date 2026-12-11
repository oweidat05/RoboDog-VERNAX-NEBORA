# ============================================================
# robot.py
# عقل الاستقبال على لوحة الروبوت (MicroPython)
# Receiver brain on the robot board (MicroPython)
#
# شو يعمل؟
# What it does:
#   1) واي فاي Station + ESP-NOW + نفس PMK/LMK تبع الكنترولر
#   2) يسمح فقط بـ MAC الكنترولر
#   3) يفك حزمة 8 بايت: counter + F/B/L/R/S
#   4) يرفض replay (عداد قديم أو مكرر)
#   5) يطبع الأمر؛ ربط المحركات لاحقًا من apply_command()
# ============================================================

import struct
import time

from lab_keys import CONTROLLER_MAC, ESPNOW_LMK, ESPNOW_PMK

VALID_COMMANDS = set("FBLRS")
FRAME_FORMAT = "<IB3x"
FRAME_SIZE = struct.calcsize(FRAME_FORMAT)
MOTION_TIMEOUT_MS = 300
RECEIVE_POLL_MS = 25


def parse_lab_frame(raw):
    if not isinstance(raw, (bytes, bytearray)) or len(raw) != FRAME_SIZE:
        return None
    counter, cmd_byte = struct.unpack(FRAME_FORMAT, raw)
    try:
        cmd = chr(cmd_byte)
    except ValueError:
        return None
    if cmd not in VALID_COMMANDS:
        return None
    return counter, cmd


def accept_counter(last_counter, counter):
    if last_counter is None:
        return True
    return counter > last_counter


def mac_equal(a, b):
    return bytes(a) == bytes(b)


def _mac_str(mac):
    return ":".join("{:02X}".format(b) for b in mac)


class RobotReceiver:
    def __init__(self, channel=1):
        import network
        import espnow

        self.channel = channel
        self.last_counter = None
        self._last_motion_at = None
        self._stop_required = True
        self.sta = network.WLAN(network.STA_IF)
        self.sta.active(True)
        try:
            self.sta.disconnect()
        except OSError:
            pass
        try:
            self.sta.config(channel=channel)
        except OSError as exc:
            print("channel config:", exc)

        self.e = espnow.ESPNow()
        self.e.active(True)
        self.e.set_pmk(ESPNOW_PMK)
        self.e.add_peer(
            CONTROLLER_MAC,
            lmk=ESPNOW_LMK,
            channel=channel,
            encrypt=True,
        )

        mac = self.sta.config("mac")
        print("Robot MAC:", _mac_str(mac))
        print("Expect controller:", _mac_str(CONTROLLER_MAC))
        print("Channel:", channel)
        print("Listening for F/B/L/R/S. Send S before moving.")

    def apply_command(self, cmd):
        names = {
            "F": "forward",
            "B": "back",
            "L": "left",
            "R": "right",
            "S": "stop",
        }
        print("motion", names.get(cmd, cmd))

    def _stop_motion(self):
        self._stop_required = True
        self.apply_command("S")
        self._last_motion_at = None

    def _check_motion_timeout(self, now):
        """Stop overdue motion and bound the wait for the next check."""
        if self._last_motion_at is None:
            return RECEIVE_POLL_MS
        remaining = MOTION_TIMEOUT_MS - time.ticks_diff(now, self._last_motion_at)
        if remaining > 0:
            return min(RECEIVE_POLL_MS, remaining)
        self._stop_motion()
        return RECEIVE_POLL_MS

    def handle_frame(self, sender, raw):
        now = time.ticks_ms()
        self._check_motion_timeout(now)
        if not mac_equal(sender, CONTROLLER_MAC):
            print("reject mac", _mac_str(sender))
            return False
        parsed = parse_lab_frame(raw)
        if parsed is None:
            print("reject frame len=", len(raw) if raw else 0)
            return False
        counter, cmd = parsed
        if not accept_counter(self.last_counter, counter):
            print("reject replay counter=", counter, "last=", self.last_counter)
            return False
        self.last_counter = counter
        if cmd != "S" and self._stop_required:
            print("motion ignored: send S first")
            return False
        print("recv", cmd, "counter=", counter)
        if cmd == "S":
            self._stop_motion()
            self._stop_required = False
        else:
            self._last_motion_at = now
            self.apply_command(cmd)
        return True

    def listen_once(self):
        timeout = self._check_motion_timeout(time.ticks_ms())
        sender, raw = self.e.recv(timeout)
        if sender:
            return self.handle_frame(sender, raw)
        self._check_motion_timeout(time.ticks_ms())
        return False

    def listen(self):
        try:
            while True:
                self.listen_once()
        finally:
            if self._last_motion_at is not None:
                self._stop_motion()


def run_listen_loop(robot=None):
    robot = robot or RobotReceiver()
    robot.listen()
