"""Controller functions from RoboDog_Controller_Functions.pdf Rev 1.0.

Each public method mirrors a PDF row so the Python controller stays
compatible with the rest of the stack (camera Python + future robot logic).
"""

from __future__ import annotations

from dataclasses import dataclass, field
from enum import Enum
from typing import Optional

from .protocol import (
    ACK_IMU_FAULT,
    ACK_IMU_OK,
    ACK_IMU_UNAVAILABLE,
    ArmState,
    MotionAxes,
    build_cmd,
)


class PostureMode(str, Enum):
    STAND = "STAND"
    CROUCH = "CROUCH"
    SIT = "SIT"
    REST = "REST"


class GaitMode(str, Enum):
    CRAWL = "crawl"
    TROT = "trot"


class BalanceMode(str, Enum):
    OFF = "off"
    ASSIST = "assist"


@dataclass
class ControllerConfig:
    protocol_version: int = 2
    session_id: int = 1
    cmd_rate_hz: float = 20.0  # PDF: 50 ms / 20 Hz
    link_timeout_ms: int = 300
    speed_limit_pct: int = 100
    posture_mode: PostureMode = PostureMode.STAND
    gait_mode: GaitMode = GaitMode.CRAWL
    balance_mode: BalanceMode = BalanceMode.OFF


@dataclass
class ControllerInputs:
    """Raw handheld inputs (joysticks + buttons)."""

    left_x: int = 0   # lateral
    left_y: int = 0   # forward
    right_x: int = 0  # yaw
    right_y: int = 0  # height
    enable_held: bool = False
    bend_toggle: bool = False
    aux_pressed: bool = False
    stop_request: bool = False


@dataclass
class ControllerStatus:
    enabled: bool = False
    bend_active: bool = False
    aux_latched: bool = False
    sequence: int = 0
    last_ack_sequence: Optional[int] = None
    imu_state: int = ACK_IMU_UNAVAILABLE
    arm_state: ArmState = ArmState.DISARMED
    link_ok: bool = False
    last_axes: MotionAxes = field(default_factory=MotionAxes)
    rejected_reason: Optional[str] = None


class ControllerFunctions:
    """High-level API matching the PDF motion & posture table."""

    def __init__(self, config: Optional[ControllerConfig] = None) -> None:
        self.config = config or ControllerConfig()
        self.status = ControllerStatus()
        self._bend = False
        self._aux_edge_sent = False
        self._was_enable_held = False

    # ----- PDF motion fields -----

    def set_forward(self, value: int) -> None:
        """Left joystick Y: -100 backward .. +100 forward."""
        self.status.last_axes = MotionAxes(
            forward=value,
            lateral=self.status.last_axes.lateral,
            yaw=self.status.last_axes.yaw,
            height=self.status.last_axes.height,
        )

    def set_lateral(self, value: int) -> None:
        """Left joystick X: -100 left .. +100 right."""
        self.status.last_axes = MotionAxes(
            forward=self.status.last_axes.forward,
            lateral=value,
            yaw=self.status.last_axes.yaw,
            height=self.status.last_axes.height,
        )

    def set_yaw(self, value: int) -> None:
        """Right joystick X: -100 CCW .. +100 CW."""
        self.status.last_axes = MotionAxes(
            forward=self.status.last_axes.forward,
            lateral=self.status.last_axes.lateral,
            yaw=value,
            height=self.status.last_axes.height,
        )

    def set_height(self, value: int) -> None:
        """Right joystick Y: -100 lower .. +100 raise (normalized)."""
        self.status.last_axes = MotionAxes(
            forward=self.status.last_axes.forward,
            lateral=self.status.last_axes.lateral,
            yaw=self.status.last_axes.yaw,
            height=value,
        )

    def set_axes(self, axes: MotionAxes) -> None:
        self.status.last_axes = axes.clamped()

    # ----- buttons / enable -----

    def toggle_bend(self) -> None:
        """BEND button toggle — lowered stance request."""
        self._bend = not self._bend
        self.status.bend_active = self._bend

    def set_bend(self, active: bool) -> None:
        self._bend = bool(active)
        self.status.bend_active = self._bend

    def press_aux(self) -> None:
        """AUX press event (edge). No repeat while held — caller must edge-detect."""
        self.status.aux_latched = True

    def clear_aux_latch(self) -> None:
        self.status.aux_latched = False

    def set_enable(self, held: bool) -> None:
        """RUN/STOP: hold enable to arm motion; release zeros motion."""
        if held and not self._was_enable_held:
            # Neutral re-arm: only arm if sticks near zero
            if self._sticks_near_neutral():
                self.status.enabled = True
                self.status.arm_state = ArmState.ARMED
                self.status.rejected_reason = None
            else:
                self.status.enabled = False
                self.status.rejected_reason = "neutral_rearm_required"
        if not held:
            self.status.enabled = False
            self.status.arm_state = ArmState.DISARMED
            self.status.last_axes = MotionAxes()
        self._was_enable_held = held

    def request_stop(self) -> None:
        """Dedicated stop — latch remote stop; requires neutral re-arm later."""
        self.status.enabled = False
        self.status.arm_state = ArmState.LOCAL_STOP
        self.status.last_axes = MotionAxes()
        self.status.rejected_reason = "stop_request"

    # ----- proposed configuration (PDF *) -----

    def set_speed_limit(self, limit_pct: int) -> int:
        self.config.speed_limit_pct = max(0, min(100, int(limit_pct)))
        return self.config.speed_limit_pct

    def set_posture_mode(self, mode: PostureMode) -> PostureMode:
        self.config.posture_mode = mode
        return mode

    def set_gait_mode(self, mode: GaitMode) -> GaitMode:
        self.config.gait_mode = mode
        return mode

    def set_balance_mode(self, mode: BalanceMode) -> BalanceMode:
        if mode != BalanceMode.OFF and self.status.imu_state == ACK_IMU_FAULT:
            self.status.rejected_reason = "imu_fault_balance_rejected"
            return self.config.balance_mode
        self.config.balance_mode = mode
        return mode

    # ----- ingest full input frame -----

    def apply_inputs(self, inputs: ControllerInputs) -> None:
        self.set_axes(
            MotionAxes(
                forward=inputs.left_y,
                lateral=inputs.left_x,
                yaw=inputs.right_x,
                height=inputs.right_y,
            )
        )
        if inputs.stop_request:
            self.request_stop()
        else:
            self.set_enable(inputs.enable_held)
        if inputs.bend_toggle:
            self.toggle_bend()
        if inputs.aux_pressed and not self._aux_edge_sent:
            self.press_aux()
            self._aux_edge_sent = True
        if not inputs.aux_pressed:
            self._aux_edge_sent = False

    def scaled_axes(self) -> MotionAxes:
        """Apply speed_limit to planar motion; height/yaw keep signed range."""
        axes = self.status.last_axes.clamped()
        if not self.status.enabled:
            return MotionAxes(height=axes.height)
        scale = self.config.speed_limit_pct / 100.0
        return MotionAxes(
            forward=int(axes.forward * scale),
            lateral=int(axes.lateral * scale),
            yaw=int(axes.yaw * scale),
            height=axes.height,
        )

    def next_cmd_bytes(self) -> bytes:
        """Build next PDF v2 CMD packet (20 Hz caller)."""
        self.status.sequence = (self.status.sequence + 1) & 0xFFFFFFFF
        aux = self.status.aux_latched
        if aux:
            self.clear_aux_latch()
        axes = self.scaled_axes()
        self.status.last_axes = axes
        return build_cmd(
            version=self.config.protocol_version,
            session=self.config.session_id,
            sequence=self.status.sequence,
            state=int(self.status.arm_state),
            axes=axes,
            bend=self.status.bend_active,
            aux=aux,
        )

    def on_ack(
        self,
        *,
        sequence: int,
        state: int,
        imu_state: int,
    ) -> None:
        """Controller displays acknowledged status — never assumes success."""
        self.status.last_ack_sequence = sequence
        try:
            self.status.arm_state = ArmState(state)
        except ValueError:
            pass
        self.status.imu_state = imu_state
        self.status.link_ok = True
        if imu_state == ACK_IMU_OK:
            self.status.rejected_reason = None
        elif imu_state == ACK_IMU_FAULT:
            self.status.rejected_reason = "imu_fault"

    def mark_link_lost(self) -> None:
        self.status.link_ok = False
        self.status.enabled = False
        self.status.arm_state = ArmState.DISARMED
        self.status.last_axes = MotionAxes()
        self.status.rejected_reason = "link_loss"

    def _sticks_near_neutral(self, threshold: int = 15) -> bool:
        a = self.status.last_axes
        return (
            abs(a.forward) <= threshold
            and abs(a.lateral) <= threshold
            and abs(a.yaw) <= threshold
        )

    def ui_snapshot(self) -> dict:
        """OLED main-page fields from the PDF."""
        a = self.status.last_axes
        direction = "IDLE"
        if self.status.enabled:
            if abs(a.forward) >= abs(a.lateral) and abs(a.forward) >= abs(a.yaw):
                direction = "FWD" if a.forward > 0 else ("BACK" if a.forward < 0 else "IDLE")
            elif abs(a.lateral) >= abs(a.yaw):
                direction = "RIGHT" if a.lateral > 0 else ("LEFT" if a.lateral < 0 else "IDLE")
            else:
                direction = "YAW+" if a.yaw > 0 else ("YAW-" if a.yaw < 0 else "IDLE")
        imu = {
            ACK_IMU_UNAVAILABLE: "N/A",
            ACK_IMU_OK: "OK",
            ACK_IMU_FAULT: "FAULT",
        }.get(self.status.imu_state, "N/A")
        return {
            "link": "UP" if self.status.link_ok else "DOWN",
            "enabled": "RUN" if self.status.enabled else "STOP",
            "direction": direction,
            "bend": "ON" if self.status.bend_active else "OFF",
            "imu": imu,
            "arm": self.status.arm_state.name,
            "seq": self.status.sequence,
            "ack_seq": self.status.last_ack_sequence,
            "posture": self.config.posture_mode.value,
            "gait": self.config.gait_mode.value,
            "speed_limit": self.config.speed_limit_pct,
            "reason": self.status.rejected_reason or "",
        }
