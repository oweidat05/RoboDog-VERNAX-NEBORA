"""20 Hz controller loop — keyboard bench UI.

Keys (laptop dry-run / until joysticks are wired):

  W/S     forward / back
  A/D     lateral left / right
  J/L     yaw
  I/K     height
  E       hold enable (arm if sticks neutral)
  B       toggle bend
  X       aux press
  Space   stop request
  Q       quit
"""

from __future__ import annotations

import argparse
import sys
import time
from typing import Optional

from .functions import ControllerFunctions, ControllerInputs
from .protocol import (
    AckPacket,
    axes_to_lab_command,
    decode_incoming,
)
from .transport import MockTransport, SerialTransport, Transport


def _parse_args(argv: Optional[list[str]] = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="VERNEX NEBORA Python controller (PDF function contract)",
    )
    parser.add_argument(
        "--mode",
        choices=("pdf", "lab"),
        default="lab",
        help="pdf = 16-byte PDF v2 frames; lab = F/B/L/R/S for current robot_CAM firmware",
    )
    parser.add_argument(
        "--transport",
        choices=("mock", "serial"),
        default="mock",
        help="mock = dry-run log; serial = USB bridge port",
    )
    parser.add_argument("--port", default="/dev/ttyACM0", help="serial port")
    parser.add_argument("--baud", type=int, default=115200)
    parser.add_argument(
        "--demo",
        action="store_true",
        help="run a short non-interactive demo then exit (no keyboard)",
    )
    parser.add_argument("--ticks", type=int, default=40, help="demo ticks at 20 Hz")
    return parser.parse_args(argv)


def _build_transport(args: argparse.Namespace) -> Transport:
    if args.transport == "serial":
        return SerialTransport(args.port, args.baud)
    return MockTransport()


def _read_keyboard(inputs: ControllerInputs) -> bool:
    """Non-blocking-ish stdin line commands for bench (portable)."""
    # Portable fallback: blocking line mode instructions printed once by caller.
    return True


def run_demo(ctrl: ControllerFunctions, transport: Transport, mode: str, ticks: int) -> None:
    """Deterministic demo proving PDF functions → packets."""
    print("=== VERNEX NEBORA controller demo ===")
    print("mode=", mode, "ticks=", ticks)

    # Neutral + enable arm
    ctrl.apply_inputs(ControllerInputs(enable_held=True))
    print("armed:", ctrl.ui_snapshot())

    # Walk forward with bend
    ctrl.set_bend(True)
    for i in range(ticks):
        if i < ticks // 2:
            ctrl.set_forward(80)
            ctrl.set_lateral(0)
        else:
            ctrl.set_forward(40)
            ctrl.set_yaw(30)
        ctrl.set_enable(True)
        if mode == "pdf":
            payload = ctrl.next_cmd_bytes()
            transport.send(payload)
            label = payload.hex()
        else:
            ctrl.status.sequence += 1
            cmd = axes_to_lab_command(ctrl.scaled_axes(), enabled=ctrl.status.enabled)
            from .protocol import LabCommand

            payload = LabCommand(counter=ctrl.status.sequence, command=cmd).pack()
            transport.send(payload)
            label = f"{cmd} counter={ctrl.status.sequence}"
        if i % 10 == 0:
            print(f"tick={i:02d} ui={ctrl.ui_snapshot()} wire={label}")
        time.sleep(1.0 / ctrl.config.cmd_rate_hz)

    ctrl.request_stop()
    print("stopped:", ctrl.ui_snapshot())
    if isinstance(transport, MockTransport):
        print(f"packets_sent={len(transport.sent)}")
        if transport.sent:
            print("first=", transport.sent[0].hex())
            print("last =", transport.sent[-1].hex())
    print("=== demo done — connect device when ready ===")


def run_interactive(ctrl: ControllerFunctions, transport: Transport, mode: str) -> None:
    print(__doc__)
    print("Type commands then Enter. Example: w / s / a / d / e / b / x / space / q")
    inputs = ControllerInputs()
    enable = False
    try:
        while True:
            line = sys.stdin.readline()
            if not line:
                break
            key = line.strip().lower()
            if key in ("q", "quit", "exit"):
                break
            inputs = ControllerInputs(enable_held=enable)
            if key == "w":
                inputs.left_y = 80
            elif key == "s":
                inputs.left_y = -80
            elif key == "a":
                inputs.left_x = -80
            elif key == "d":
                inputs.left_x = 80
            elif key == "j":
                inputs.right_x = -60
            elif key == "l":
                inputs.right_x = 60
            elif key == "i":
                inputs.right_y = 40
            elif key == "k":
                inputs.right_y = -40
            elif key == "e":
                enable = not enable
                inputs.enable_held = enable
                # re-arm needs neutral first
                if enable:
                    ctrl.apply_inputs(ControllerInputs(enable_held=True))
            elif key == "b":
                inputs.bend_toggle = True
            elif key == "x":
                inputs.aux_pressed = True
            elif key in ("", "space", " "):
                inputs.stop_request = True
                enable = False
            else:
                print("unknown key")
                continue

            inputs.enable_held = enable and not inputs.stop_request
            ctrl.apply_inputs(inputs)

            if mode == "pdf":
                payload = ctrl.next_cmd_bytes()
            else:
                ctrl.status.sequence += 1
                from .protocol import LabCommand

                cmd = axes_to_lab_command(
                    ctrl.scaled_axes(), enabled=ctrl.status.enabled
                )
                payload = LabCommand(
                    counter=ctrl.status.sequence, command=cmd
                ).pack()
            transport.send(payload)

            incoming = transport.receive()
            if incoming:
                decoded = decode_incoming(incoming)
                if isinstance(decoded, AckPacket):
                    ctrl.on_ack(
                        sequence=decoded.sequence,
                        state=decoded.state,
                        imu_state=decoded.imu_state,
                    )
            print(ctrl.ui_snapshot(), "tx", payload.hex())
    finally:
        ctrl.request_stop()
        transport.close()


def main(argv: Optional[list[str]] = None) -> int:
    args = _parse_args(argv)
    ctrl = ControllerFunctions()
    transport = _build_transport(args)
    try:
        # Mock bring-up defaults to a deterministic demo so CI/humans can verify ready.
        if args.demo or args.transport == "mock":
            run_demo(ctrl, transport, args.mode, args.ticks)
        else:
            run_interactive(ctrl, transport, args.mode)
    finally:
        transport.close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
