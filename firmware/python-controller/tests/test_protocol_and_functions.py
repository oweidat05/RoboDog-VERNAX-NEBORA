import unittest

from robodog_controller.functions import ControllerFunctions, ControllerInputs
from robodog_controller.protocol import (
    CMD_KIND,
    FLAG_BEND,
    PDF_V2_SIZE,
    CommandPacket,
    LabCommand,
    MotionAxes,
    axes_to_lab_command,
    build_cmd,
)


class ProtocolTests(unittest.TestCase):
    def test_pdf_packet_roundtrip(self):
        raw = build_cmd(
            version=2,
            session=7,
            sequence=99,
            state=1,
            axes=MotionAxes(forward=50, lateral=-20, yaw=10, height=0),
            bend=True,
            aux=False,
        )
        self.assertEqual(len(raw), PDF_V2_SIZE)
        pkt = CommandPacket.unpack(raw)
        self.assertEqual(pkt.kind, CMD_KIND)
        self.assertEqual(pkt.forward, 50)
        self.assertEqual(pkt.lateral, -20)
        self.assertTrue(pkt.flags & FLAG_BEND)

    def test_axis_clamp(self):
        raw = build_cmd(
            version=2,
            session=1,
            sequence=1,
            state=0,
            axes=MotionAxes(forward=500, lateral=-500, yaw=0, height=0),
        )
        pkt = CommandPacket.unpack(raw)
        self.assertEqual(pkt.forward, 100)
        self.assertEqual(pkt.lateral, -100)

    def test_lab_pack(self):
        raw = LabCommand(counter=42, command="F").pack()
        self.assertEqual(len(raw), 5)
        msg = LabCommand.unpack(raw)
        self.assertEqual(msg.counter, 42)
        self.assertEqual(msg.command, "F")

    def test_lab_pack_esp32_matches_robot_sizeof(self):
        raw = LabCommand(counter=7, command="F").pack_esp32()
        self.assertEqual(len(raw), 8)
        self.assertEqual(raw[:5], b"\x07\x00\x00\x00F")
        self.assertEqual(raw[5:], b"\x00\x00\x00")
        msg = LabCommand.unpack(raw)
        self.assertEqual(msg.counter, 7)
        self.assertEqual(msg.command, "F")

    def test_axes_to_lab(self):
        self.assertEqual(
            axes_to_lab_command(MotionAxes(forward=80), enabled=True), "F"
        )
        self.assertEqual(
            axes_to_lab_command(MotionAxes(forward=-80), enabled=True), "B"
        )
        self.assertEqual(
            axes_to_lab_command(MotionAxes(forward=80), enabled=False), "S"
        )


class FunctionTests(unittest.TestCase):
    def test_enable_requires_neutral(self):
        ctrl = ControllerFunctions()
        ctrl.set_forward(80)
        ctrl.set_enable(True)
        self.assertFalse(ctrl.status.enabled)
        ctrl.set_forward(0)
        ctrl.set_enable(False)
        ctrl.set_enable(True)
        self.assertTrue(ctrl.status.enabled)

    def test_stop_zeros_motion(self):
        ctrl = ControllerFunctions()
        ctrl.apply_inputs(ControllerInputs(enable_held=True))
        ctrl.set_forward(60)
        ctrl.request_stop()
        self.assertEqual(ctrl.status.last_axes.forward, 0)
        self.assertFalse(ctrl.status.enabled)

    def test_next_cmd_increments_sequence(self):
        ctrl = ControllerFunctions()
        ctrl.apply_inputs(ControllerInputs(enable_held=True))
        a = CommandPacket.unpack(ctrl.next_cmd_bytes())
        b = CommandPacket.unpack(ctrl.next_cmd_bytes())
        self.assertEqual(b.sequence, a.sequence + 1)

    def test_speed_limit_uses_the_same_raw_input_for_successive_packets(self):
        ctrl = ControllerFunctions()
        ctrl.set_enable(True)
        ctrl.set_forward(80)
        ctrl.set_lateral(-40)
        ctrl.set_yaw(30)
        ctrl.set_height(-20)
        ctrl.set_speed_limit(50)

        def axes():
            packet = CommandPacket.unpack(ctrl.next_cmd_bytes())
            return packet.forward, packet.lateral, packet.yaw, packet.height

        self.assertEqual(axes(), (40, -20, 15, -20))
        self.assertEqual(axes(), (40, -20, 15, -20))
        ctrl.set_speed_limit(0)
        self.assertEqual(axes(), (0, 0, 0, -20))
        self.assertEqual(ctrl.ui_snapshot()["direction"], "IDLE")
        ctrl.set_speed_limit(100)
        self.assertEqual(axes(), (80, -40, 30, -20))

    def test_disabled_packets_do_not_lose_input_needed_for_neutral_rearm(self):
        ctrl = ControllerFunctions()
        ctrl.set_forward(80)
        packet = CommandPacket.unpack(ctrl.next_cmd_bytes())
        self.assertEqual(packet.forward, 0)
        ctrl.set_enable(True)
        self.assertFalse(ctrl.status.enabled)
        self.assertEqual(ctrl.status.rejected_reason, "neutral_rearm_required")


if __name__ == "__main__":
    unittest.main()
