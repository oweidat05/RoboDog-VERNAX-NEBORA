# ============================================================
# main.py — تشغيل مستقبِل الروبوت يدويًا
# Manual start for the robot receiver
#
#   import main
#   main.start()
# ============================================================


def start(channel=1):
    from robot import RobotReceiver, run_listen_loop

    robot = RobotReceiver(channel=channel)
    run_listen_loop(robot)


print("VERNEX robot receiver loaded.")
print("This firmware runs on the ESP32-S3 plugged into the robot, not the camera.")
print("Start with: import main; main.start()")
