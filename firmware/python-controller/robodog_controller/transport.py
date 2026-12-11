"""Outbound transports for the Python controller.

ESP-NOW stays on the radio boards. This Python layer can:

- dry-run / log packets (MockTransport)
- speak to a future USB-serial ESP-NOW bridge (SerialTransport)
"""

from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from typing import List, Optional


class Transport(ABC):
    @abstractmethod
    def send(self, payload: bytes) -> None:
        raise NotImplementedError

    def receive(self, timeout: float = 0.0) -> Optional[bytes]:
        return None

    def close(self) -> None:
        return None


@dataclass
class MockTransport(Transport):
    """Records packets for bench tests without hardware."""

    sent: List[bytes] = field(default_factory=list)

    def send(self, payload: bytes) -> None:
        self.sent.append(bytes(payload))

    def last(self) -> Optional[bytes]:
        return self.sent[-1] if self.sent else None


class SerialTransport(Transport):
    """Send framed packets to a serial bridge (optional dependency: pyserial)."""

    def __init__(self, port: str, baud: int = 115200) -> None:
        try:
            import serial  # type: ignore
        except ImportError as exc:
            raise RuntimeError(
                "pyserial is required for SerialTransport. pip install pyserial"
            ) from exc
        self._serial = serial.Serial(port, baudrate=baud, timeout=0.05, write_timeout=0.25)

    def send(self, payload: bytes) -> None:
        # Simple length-prefixed frame: 0xAA 0x55 | len | payload
        frame = b"\xaa\x55" + bytes([len(payload) & 0xFF]) + payload
        if self._serial.write(frame) != len(frame):
            raise OSError("The serial bridge did not accept the complete frame.")

    def receive(self, timeout: float = 0.0) -> Optional[bytes]:
        waiting = self._serial.in_waiting
        if waiting <= 0:
            return None
        return self._serial.read(waiting)

    def close(self) -> None:
        self._serial.close()
