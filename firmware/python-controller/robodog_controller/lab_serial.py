"""Talk to the current C controller firmware over USB serial.

``controller_S3_final.ino`` reads plain characters ``F/B/L/R/S`` from Serial
and forwards them over ESP-NOW. This helper maps PDF axes → those chars.
"""

from __future__ import annotations

import argparse
import sys
import time
from pathlib import Path
from typing import Optional

from .functions import ControllerFunctions, ControllerInputs
from .protocol import axes_to_lab_command


def list_ports() -> list[str]:
    found = [str(p) for p in sorted(Path("/dev").glob("ttyACM*"))]
    found += [str(p) for p in sorted(Path("/dev").glob("ttyUSB*"))]
    return found


def open_serial(port: str, baud: int = 115200):
    import serial

    ser = serial.Serial(port, baudrate=baud, timeout=0.2)
    time.sleep(0.4)
    ser.reset_input_buffer()
    return ser


def drain(ser, seconds: float = 0.5) -> str:
    end = time.time() + seconds
    chunks: list[bytes] = []
    while time.time() < end:
        waiting = ser.in_waiting
        if waiting:
            chunks.append(ser.read(waiting))
        else:
            time.sleep(0.05)
    return b"".join(chunks).decode("utf-8", errors="replace")


def send_char(ser, cmd: str) -> None:
    ser.write(cmd.encode("ascii"))
    ser.flush()


def run_smoke(port: str, baud: int = 115200) -> int:
    print(f"opening {port} @ {baud}")
    ser = open_serial(port, baud)
    try:
        boot = drain(ser, 1.0)
        if boot.strip():
            print("--- board said ---")
            print(boot.rstrip())
            print("------------------")

        ctrl = ControllerFunctions()
        # arm at neutral then walk forward briefly
        ctrl.apply_inputs(ControllerInputs(enable_held=True))
        plan = [
            ("neutral/stop", "S", 0.3),
            ("forward", "F", 1.0),
            ("left", "L", 0.8),
            ("right", "R", 0.8),
            ("back", "B", 0.8),
            ("stop", "S", 0.3),
        ]
        # also prove PDF mapping
        ctrl.set_forward(80)
        mapped = axes_to_lab_command(ctrl.scaled_axes(), enabled=True)
        print(f"PDF forward=80 maps to lab '{mapped}'")

        for name, cmd, hold in plan:
            print(f"TX {cmd} ({name})")
            send_char(ser, cmd)
            time.sleep(hold)
            reply = drain(ser, 0.25)
            if reply.strip():
                print(reply.rstrip())
        print("smoke done")
        return 0
    finally:
        ser.close()


def main(argv: Optional[list[str]] = None) -> int:
    parser = argparse.ArgumentParser(description="USB serial smoke test for lab C controller")
    parser.add_argument("--port", default="", help="e.g. /dev/ttyACM0")
    parser.add_argument("--baud", type=int, default=115200)
    parser.add_argument("--list", action="store_true")
    args = parser.parse_args(argv)

    ports = list_ports()
    if args.list or not args.port:
        print("ports:", ports or "(none)")
        if args.list:
            return 0
        if not ports:
            print(
                "NO SERIAL DEVICE. Plug the ESP32-S3 controller USB data cable, "
                "then re-run with --port /dev/ttyACM0 (or ttyUSB0)."
            )
            return 2
        args.port = ports[0]
        print(f"auto-selected {args.port}")

    return run_smoke(args.port, args.baud)


if __name__ == "__main__":
    raise SystemExit(main())
