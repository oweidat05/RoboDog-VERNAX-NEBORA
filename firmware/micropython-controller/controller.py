# ============================================================
# controller.py
# عقل الكنترولر على ESP32-S3 (MicroPython)
# Controller brain on ESP32-S3 (MicroPython)
#
# شو يعمل هذا الملف؟
# What does this file do?
#   1) يشغّل واي فاي Station (لازم لـ ESP-NOW)
#   2) يفعّل ESP-NOW + التشفير
#   3) يبني رسالة 8 بايت (counter + حرف أمر)
#   4) يبعتها للروبوت لاسلكيًا
#
# كيف رح نشبكه مع الروبوت؟
# How do we connect it to the robot?
#   هذا الملف = المرسل
#   robot_CAM_final.ino = المستقبِل
#   الشرط: نفس المفاتيح + MAC مسموح + طول الرسالة 8
# ============================================================

# struct = مكتبة تعبئة أرقام/حروف إلى بايتات مرتبة
# struct packs numbers/chars into ordered bytes
import struct

# network = مكتبة واي فاي MicroPython
# network is the MicroPython Wi-Fi API
import network

# espnow = بروتوكول الإرسال المباشر بين لوحات ESP
# espnow = direct ESP-to-ESP radio protocol
import espnow

# نجيب المفاتيح وعنوان الروبوت من ملف lab_keys.py
# Load secrets and robot address from lab_keys.py
from lab_keys import ESPNOW_LMK, ESPNOW_PMK, ROBOT_MAC

# الأوامر المسموحة فقط (حروف كبيرة)
# Only these uppercase letters are valid lab commands
# F=قدام forward, B=ورا back, L=يسار left, R=يمين right, S=توقف stop
VALID_COMMANDS = set("FBLRS")


class Controller:
    # class = قالب/صنف يجمع بيانات ودوال الكنترولر مع بعض
    # A class groups controller state and methods together

    def __init__(self, channel=1):
        # __init__ تشتغل أول ما نسوي Controller(...)
        # Runs when we create Controller(...)
        # channel = قناة الراديو (رقم). لازم الطرفين يكونوا متقاربين
        # channel = Wi-Fi channel number; both boards should match closely

        # عداد الرسائل يبدأ من صفر
        # Message counter starts at zero
        # ليش؟ عشان الروبوت يرفض إعادة رسالة قديمة (Replay protection)
        # Why? robot rejects reused old counters (replay protection)
        self.counter = 0

        # نخزّن رقم القناة داخل الكائن
        # Store channel on the object
        self.channel = channel

        # نفتح واجهة الواي فاي كـ Station (عميل)، مو Access Point
        # Open Wi-Fi as Station (client), not Access Point
        # نوع: network.WLAN
        self.sta = network.WLAN(network.STA_IF)

        # نشغّل الواي فاي (ESP-NOW يحتاج الواجهة تكون active)
        # Turn Wi-Fi interface on (ESP-NOW needs it active)
        self.sta.active(True)

        # نحاول نفصل عن أي راوتر؛ ESP-NOW يشتغل بدون إنترنت
        # Disconnect from any router; ESP-NOW needs no internet
        try:
            self.sta.disconnect()
        except OSError:
            # إذا أصلًا مش متصل، نتجاهل الخطأ
            # Ignore if already disconnected
            pass

        # نثبت القناة إن قدرنا
        # Set radio channel when supported
        try:
            self.sta.config(channel=channel)
        except OSError as exc:
            # بعض اللوحات ترفض تغيير القناة بهالوضع؛ نطبع السبب ونكمّل
            # Some boards reject channel set here; print and continue
            print("channel config:", exc)

        # ننشئ كائن ESP-NOW
        # Create ESP-NOW object
        # نوع: espnow.ESPNow
        self.e = espnow.ESPNow()

        # نفعّل ESP-NOW
        # Enable ESP-NOW
        self.e.active(True)

        # نحط المفتاح الأساسي PMK
        # Set Primary Master Key
        # هذا أول جزء من التشفير
        # First part of encryption setup
        self.e.set_pmk(ESPNOW_PMK)

        # نسجّل الروبوت كـ peer مع LMK وتشغيل التشفير
        # Register robot as encrypted peer with LMK
        # encrypt=True يعني الرسائل مشفّرة بالهواء
        # encrypt=True means over-the-air payload encryption is on
        # كيف يأثر: بدون نفس LMK/PMK عند الروبوت، الرسالة ما تنفهم
        # Effect: robot must share same keys or decrypt fails
        self.e.add_peer(ROBOT_MAC, lmk=ESPNOW_LMK, channel=channel, encrypt=True)

        # نقرأ MAC الحقيقي لهاللوحة من ستاك الواي فاي
        # Read this board's real MAC from Wi-Fi stack
        mac = self.sta.config("mac")

        # نطبع معلومات تساعدك تتأكد إنك على الجهاز الصحيح
        # Print info so you can verify the right board/setup
        print("Controller MAC:", _mac_str(mac))
        print("Robot peer MAC:", _mac_str(ROBOT_MAC))
        print("Channel:", channel)
        print("Ready. Commands: F B L R S")

    def send_command(self, cmd):
        # هالدالة تبعت أمر واحد للروبوت
        # This method sends one command to the robot

        # إذا الأمر وصل كـ bytes نحوّله لنص
        # If command arrived as bytes, decode to text
        if isinstance(cmd, bytes):
            cmd = cmd.decode()

        # نشيل الفراغات ونحوّل لأحرف كبيرة
        # Strip spaces and uppercase
        cmd = cmd.strip().upper()

        # إذا فاضي أو مش من FBLRS نتجاهله
        # Ignore empty/invalid commands
        if not cmd or cmd[0] not in VALID_COMMANDS:
            print("ignored:", repr(cmd))
            return False

        # ناخذ أول حرف فقط
        # Keep only the first character
        cmd = cmd[0]

        # نبني الحمولة payload بطول 8 بايت
        # Build 8-byte payload
        # "<IB3x" معناها:
        #   <  = little-endian (ترتيب البايتات مثل ESP32)
        #   I  = unsigned int 32-bit = العداد counter
        #   B  = unsigned byte = رقم حرف الأمر
        #   3x = 3 بايت صفر للـ padding (محاذاة مثل Arduino sizeof)
        # ليش 8؟ لأن robot_CAM_final.ino يرفض أي طول غير sizeof(CommandMessage)
        # Why 8? robot rejects any length other than sizeof(CommandMessage)
        payload = struct.pack("<IB3x", self.counter, ord(cmd))

        # نرسل للروبوت
        # Send to robot
        # المعامل الأخير True = انتظر ACK من طبقة ESP-NOW radio
        # Last True = wait for radio ACK
        # إذا رجع False: غالبًا الروبوت مطفي / MAC غلط / مفاتيح غلط
        # False usually means robot off / wrong MAC / wrong keys
        ok = self.e.send(ROBOT_MAC, payload, True)

        # نطبع نتيجة الإرسال للتعلم والتشخيص
        # Print result for learning/debugging
        print("send", cmd, "counter=", self.counter, "ack=", ok)

        # نزيد العداد، ونلفّه ضمن 32-bit
        # Increment counter within 32-bit range
        # كيف يأثر: كل رسالة جديدة لازم counter أكبر عند الروبوت
        # Effect: robot expects newer counters than the last accepted one
        self.counter = (self.counter + 1) & 0xFFFFFFFF

        # نرجع True/False حسب نجاح الـ ACK الراديوي
        # Return whether radio ACK succeeded
        return bool(ok)


def _mac_str(mac):
    # دالة مساعدة تطبع MAC بشكل مقروء مثل DC:DA:0C:55:19:F0
    # Helper to print MAC as DC:DA:0C:55:19:F0
    return ":".join("{:02X}".format(b) for b in mac)


def run_repl_loop(ctrl=None):
    # حلقة قراءة أوامر من USB Serial (الشاشة اللي تكتب فيها)
    # Loop reading commands from USB Serial
    # مناسب للتعلم اليدوي: تكتب F وتضغط Enter
    # Good for learning: type F then Enter

    # sys = دخل/خرج قياسي
    import sys

    # uselect = انتظار بيانات بدون تعليق أعمى طويل
    # uselect waits for input readiness
    import uselect

    # إذا ما انعطينا Controller جاهز، ننشئ واحد جديد
    # Create a Controller if caller did not pass one
    ctrl = ctrl or Controller()

    # poll يراقب لو في كتابة منك على Serial
    # poll watches for keyboard/serial input
    poll = uselect.poll()

    # نسجّل stdin (الكتابة من الكمبيوتر إلى اللوحة)
    # Register standard input
    poll.register(sys.stdin, uselect.POLLIN)

    print("Type F/B/L/R/S then Enter (Ctrl-C to stop)")

    # حلقة لا نهائية إلى أن تضغط Ctrl-C
    # Infinite loop until Ctrl-C
    while True:
        # ننتظر حتى 200ms إذا في إدخال
        # Wait up to 200 ms for input
        if poll.poll(200):
            # نقرأ سطر كامل
            # Read one line
            line = sys.stdin.readline()

            # إذا السطر فاضي نكمّل
            # Skip empty reads
            if not line:
                continue

            # أي حرف صالح بالسطر ينبعت كأمر
            # Every valid letter in the line is sent
            for ch in line:
                if ch in VALID_COMMANDS or ch in "fblrs":
                    ctrl.send_command(ch)
