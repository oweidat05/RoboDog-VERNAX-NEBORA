# ============================================================
# main.py
# نقطة التشغيل اللي تشغّلها أنت يدويًا
# Manual start entrypoint
#
# ليش ما يشتغل لحاله تلقائي عند الإقلاع؟
# Why not auto-run on boot?
#   لأن الحلقة اللانهائية كانت تمسك الـ REPL
#   ويصعب رفع ملفات جديدة أو التجربة.
#   So we keep USB REPL free for learning and uploads.
#
# كيف تشغّله؟
# How to start:
#   import main
#   main.start()
# ============================================================


def start(channel=1):
    # هالدالة هي "زر التشغيل" للتحكم
    # This function is the start button for control
    # channel=1 يعني قناة الراديو رقم 1 (قيمة لاب شائعة)
    # channel=1 is a common lab radio channel

    # نستورد العقل من controller.py وقت الاستدعاء
    # Import controller logic when start() is called
    from controller import Controller, run_repl_loop

    # ننشئ كنترولر جاهز (واي فاي + ESP-NOW + تشفير)
    # Create ready controller (Wi-Fi + ESP-NOW + encryption)
    ctrl = Controller(channel=channel)

    # ندخل حلقة قراءة الأوامر من Serial
    # Enter the serial command loop
    # من هنا تكتب F/B/L/R/S
    # From here you type F/B/L/R/S
    run_repl_loop(ctrl)


# السطور التالية تشتغل لما الملف ينعمل له import
# The following lines run when this file is imported
# هدفها رسالة ترحيب تعليمية فقط، بدون ما تعلّق اللوحة
# Educational welcome only; does not block the board
print("VERNEX controller loaded.")
print("Controller MAC should be DC:DA:0C:55:19:F0")
print("Start with: import main; main.start()")
