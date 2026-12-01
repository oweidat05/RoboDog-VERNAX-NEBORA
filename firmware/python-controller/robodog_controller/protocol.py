"""Wire codecs for RoboDog controller ↔ robot.

Two formats live side-by-side:

1) PDF Rev 1.0 target format (little-endian ``<BBIIBbbbbB``, 16 bytes)
2) Current lab firmware format (``uint32 counter`` + ``char command``)

The PDF is the function contract. The lab codec lets us exercise today's
flashed ``robot_CAM_final.ino`` until the robot side speaks v2.
"""

from __future__ import annotations

import struct
from dataclasses import dataclass
from enum import IntEnum
from typing import Optional


# ---------------------------------------------------------------------------
# PDF Rev 1.0 — Existing v2 wire format
# ---------------------------------------------------------------------------

PDF_V2_STRUCT = struct.Struct("<BBIIBbbbbB")  # 16 bytes
PDF_V2_SIZE = PDF_V2_STRUCT.size

CMD_KIND = 1
ACK_KIND = 2

FLAG_BEND = 1
FLAG_AUX = 2

ACK_IMU_UNAVAILABLE = 0
ACK_IMU_OK = 1
ACK_IMU_FAULT = 2


class ArmState(IntEnum):
    DISARMED = 0
    ARMED = 1
    LOCAL_STOP = 2


@dataclass(frozen=True)
class MotionAxes:
    """Normalized stick requests from the PDF: -100 .. +100."""

    forward: int = 0
    lateral: int = 0
    yaw: int = 0
    height: int = 0

    def clamped(self) -> "MotionAxes":
        return MotionAxes(
            forward=_clamp_axis(self.forward),
            lateral=_clamp_axis(self.lateral),
            yaw=_clamp_axis(self.yaw),
            height=_clamp_axis(self.height),
        )


@dataclass
class CommandPacket:
    version: int
    kind: int
    session: int
    sequence: int
    state: int
    forward: int
    lateral: int
    yaw: int
    height: int
    flags: int

    def pack(self) -> bytes:
        axes = MotionAxes(
            self.forward, self.lateral, self.yaw, self.height
        ).clamped()
        return PDF_V2_STRUCT.pack(
            self.version & 0xFF,
            self.kind & 0xFF,
            self.session & 0xFFFFFFFF,
            self.sequence & 0xFFFFFFFF,
            self.state & 0xFF,
            axes.forward,
            axes.lateral,
            axes.yaw,
            axes.height,
            self.flags & 0xFF,
        )

    @classmethod
    def unpack(cls, raw: bytes) -> "CommandPacket":
        if len(raw) != PDF_V2_SIZE:
            raise ValueError(
                f"PDF v2 packet must be {PDF_V2_SIZE} bytes, got {len(raw)}"
            )
        values = PDF_V2_STRUCT.unpack(raw)
        return cls(*values)

    @property
    def bend(self) -> bool:
        return bool(self.flags & FLAG_BEND)

    @property
    def aux(self) -> bool:
        return bool(self.flags & FLAG_AUX)


@dataclass
class AckPacket:
    version: int
    kind: int
    session: int
    sequence: int
    state: int
    forward: int
    lateral: int
    yaw: int
    height: int
    flags: int

    def pack(self) -> bytes:
        return PDF_V2_STRUCT.pack(
            self.version & 0xFF,
            ACK_KIND,
            self.session & 0xFFFFFFFF,
            self.sequence & 0xFFFFFFFF,
            self.state & 0xFF,
            _clamp_axis(self.forward),
            _clamp_axis(self.lateral),
            _clamp_axis(self.yaw),
            _clamp_axis(self.height),
            self.flags & 0xFF,
        )

    @classmethod
    def unpack(cls, raw: bytes) -> "AckPacket":
        pkt = CommandPacket.unpack(raw)
        if pkt.kind != ACK_KIND:
            raise ValueError(f"Expected ACK kind={ACK_KIND}, got {pkt.kind}")
        return cls(
            pkt.version,
            pkt.kind,
            pkt.session,
            pkt.sequence,
            pkt.state,
            pkt.forward,
            pkt.lateral,
            pkt.yaw,
            pkt.height,
            pkt.flags,
        )

    @property
    def imu_state(self) -> int:
        return self.flags & 0xFF


def _clamp_axis(value: int) -> int:
    return max(-100, min(100, int(value)))


def build_cmd(
    *,
    version: int,
    session: int,
    sequence: int,
    state: int,
    axes: MotionAxes,
    bend: bool = False,
    aux: bool = False,
) -> bytes:
    flags = 0
    if bend:
        flags |= FLAG_BEND
    if aux:
        flags |= FLAG_AUX
    axes = axes.clamped()
    return CommandPacket(
        version=version,
        kind=CMD_KIND,
        session=session,
        sequence=sequence,
        state=state,
        forward=axes.forward,
        lateral=axes.lateral,
        yaw=axes.yaw,
        height=axes.height,
        flags=flags,
    ).pack()


# ---------------------------------------------------------------------------
# Current lab firmware — counter + single command char
# ---------------------------------------------------------------------------

# Logical payload is 5 bytes (uint32 + char). On ESP32/Arduino without
# ``__attribute__((packed))``, ``sizeof(CommandMessage)`` is **8** because of
# alignment padding after ``char``. ``robot_CAM_final.ino`` rejects any other
# length. MicroPython ESP-NOW must use ``pack_esp32()`` (8 bytes), not ``pack()``.
LAB_SIZE = 5
LAB_ESP32_SIZE = 8
LAB_ESP32_STRUCT = struct.Struct("<IB3x")  # counter + command + 3 pad bytes


@dataclass
class LabCommand:
    counter: int
    command: str  # 'F' | 'B' | 'L' | 'R' | 'S'

    def pack(self) -> bytes:
        """Minimal 5-byte form (tests / logs). Not for ESP-NOW to current robot."""
        cmd = self.command.encode("ascii")[:1]
        if not cmd:
            raise ValueError("lab command char required")
        return self.counter.to_bytes(4, "little") + cmd

    def pack_esp32(self) -> bytes:
        """Wire format matching Arduino ``sizeof(CommandMessage) == 8``."""
        cmd = self.command.encode("ascii")[:1]
        if not cmd:
            raise ValueError("lab command char required")
        return LAB_ESP32_STRUCT.pack(self.counter & 0xFFFFFFFF, cmd[0])

    @classmethod
    def unpack(cls, raw: bytes) -> "LabCommand":
        if len(raw) < LAB_SIZE:
            raise ValueError(f"lab packet too short: {len(raw)}")
        counter = int.from_bytes(raw[0:4], "little")
        command = chr(raw[4])
        return cls(counter=counter, command=command)


def axes_to_lab_command(axes: MotionAxes, *, enabled: bool) -> str:
    """Map PDF axes onto today's single-letter lab commands.

    Used only while the robot still runs ``robot_CAM_final.ino``.
    """
    if not enabled:
        return "S"
    axes = axes.clamped()
    # Dominant-axis mapping keeps bench tests predictable.
    dominant = max(
        abs(axes.forward),
        abs(axes.lateral),
        abs(axes.yaw),
    )
    if dominant < 20:
        return "S"
    if abs(axes.forward) >= abs(axes.lateral) and abs(axes.forward) >= abs(axes.yaw):
        return "F" if axes.forward > 0 else "B"
    if abs(axes.lateral) >= abs(axes.yaw):
        return "R" if axes.lateral > 0 else "L"
    # yaw: treat + as right / - as left for bench
    return "R" if axes.yaw > 0 else "L"


def decode_incoming(raw: bytes) -> Optional[object]:
    """Best-effort decode for ACKs or unknown frames."""
    if len(raw) == PDF_V2_SIZE:
        kind = raw[1]
        if kind == ACK_KIND:
            return AckPacket.unpack(raw)
        if kind == CMD_KIND:
            return CommandPacket.unpack(raw)
    if len(raw) >= LAB_SIZE:
        try:
            return LabCommand.unpack(raw[:LAB_SIZE])
        except Exception:
            return None
    return None
