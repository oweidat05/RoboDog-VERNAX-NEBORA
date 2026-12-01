# كيف تشغّل كنترولر MicroPython

How to run the MicroPython controller

## الفكرة

Idea

الكاميرا ستاك بايثون، فخلّينا كنترولر ESP32-S3 كمان بايثون (MicroPython).

Camera stack is Python, so the ESP32-S3 controller is MicroPython too.

اللوحة تبعت أوامر مشفّرة ESP-NOW للروبوت:

The board sends encrypted ESP-NOW commands to the robot:

- `F` قدام / forward
- `B` ورا / back
- `L` يسار / left
- `R` يمين / right
- `S` توقف / stop

## الأجهزة

Hardware

| دور | لوحة | منفذ عادة | MAC |
|---|---|---|---|
| كنترولر | ESP32-S3 + MicroPython | `/dev/ttyACM0` | `DC:DA:0C:55:19:F0` |
| روبوت | ESP32-CAM + Arduino C | `/dev/ttyUSB0` | `78:42:1C:6C:CC:DC` |

## الملفات

Files

المسار:

Path:

`firmware/micropython-controller/`

- `lab_keys.py` — مفاتيح PMK/LMK + MAC (نفس `espnow_lab_keys.h`)
- `controller.py` — إرسال ESP-NOW
- `main.py` — يقلع مع البوت ويقرأ الأوامر من USB Serial
- `README.md` — ملخص إنجليزي قصير

## صلاحية المنفذ على هالجهاز

Serial permission on this machine

المستخدم مش بمجموعة `dialout`. قبل الشغل:

User is not in `dialout`. Before work:

```bash
sudo chmod 666 /dev/ttyACM0
```

أو دائم:

Or permanent:

```bash
sudo usermod -aG dialout $USER
```

(بعدها تسجيل خروج/دخول)

(Then log out/in)

## تشغيل سريع

Quick run

1. وصّل ESP32-S3 بالـ USB.
2. افتح Serial على `/dev/ttyACM0` بسرعة `115200`.
3. لازم تشوف سطر MicroPython و `Ready. Commands: F B L R S`.
4. اكتب حرف أمر ثم Enter: `F` أو `S` ...

إذا `ack=False`:

If `ack=False`:

- الروبوت مطفي، أو
- الروبوت لسا عليه MAC الكنترولر القديم `14:C1:9F:C1:36:5C`

لازم فلّش `robot_CAM_final.ino` بعد تحديث الـ MAC إلى:

You must flash `robot_CAM_final.ino` after updating MAC to:

`DC:DA:0C:55:19:F0`

(الملف بالمشروع محدّث؛ الفلاش على الكاميرا لسا مطلوب)

(Source is updated; CAM flash is still required)

## رفع الملفات من جديد

Re-upload files

```bash
mpremote connect /dev/ttyACM0 cp lab_keys.py controller.py main.py :
```

إذا `main.py` ماسك الـ REPL:

If `main.py` holds the REPL:

- اضغط Ctrl-C عدة مرات، أو
- سمّه مؤقتًا `main.py.off` على اللوحة

## تجربة من REPL

REPL test

```python
from controller import Controller
c = Controller(channel=1)
c.send_command("F")
c.send_command("S")
```

## ملاحظات فلاش

Flash notes

- حجم فلاش اللوحة: 16MB
- MicroPython الحالي: v1.29.0 `ESP32_GENERIC_S3-SPIRAM_OCT` (لوحة فيها 8MB PSRAM)
- التشغيل اليدوي: `import main; main.start()` (ما في loop تلقائي على البوت عشان الـ REPL ما ينمسك)
- على هالجهاز `esptool` عبر Serial غالبًا يفشل إلا بوضع BOOT؛ OpenOCD USB-JTAG ينجح لما الجهاز يظهر كـ `303a:1001`

## علاقة بايثون الكمبيوتر

PC Python relation

`firmware/python-controller/` = منطق أوامر على الكمبيوتر (PDF / lab).

الجسر الحالي = MicroPython على S3 يستقبل من USB ويمرّر ESP-NOW.

الخطوة الجاية الممكنة: ربط `robodog_controller --transport serial` مع نفس الحروف `F/B/L/R/S`.
