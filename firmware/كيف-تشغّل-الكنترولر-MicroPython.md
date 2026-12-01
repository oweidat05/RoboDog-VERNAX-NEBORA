# كيف تشغّل كنترولر MicroPython

How to run the MicroPython controller

## الفكرة

الكاميرا بايثون، والكنترولر كمان بايثون (MicroPython على ESP32-S3).

الأوامر الحالية على الراديو:

- `F` قدام
- `B` ورا
- `L` يسار
- `R` يمين
- `S` توقف

## الأجهزة

| دور | لوحة | منفذ عادة | MAC |
|---|---|---|---|
| كنترولر | ESP32-S3 + MicroPython | `/dev/ttyACM0` | `DC:DA:0C:55:19:F0` |
| كاميرا/روبوت | ESP + Python | غالبًا `/dev/ttyUSB0` أو `/dev/ttyACM1` | `78:42:1C:6C:CC:DC` (لاب) |

## الملفات

```text
firmware/micropython-controller/
```

- `lab_keys.py` — PMK/LMK + MAC
- `controller.py` — إرسال ESP-NOW
- `main.py` — تشغيل يدوي بدون ما يمسك الـ REPL عند البوت

## صلاحية المنفذ

```bash
sudo chmod 666 /dev/ttyACM0
```

أو دائم:

```bash
sudo usermod -aG dialout $USER
```

ثم تسجيل خروج/دخول.

## تشغيل

1. وصّل S3
2. Serial `115200`
3. نفّذ:

```python
import main
main.start()
```

4. اكتب حرف أمر ثم Enter

إذا `ack=False`:

- روبوت بايثون مطفي، أو
- مفاتيح/MAC غير متطابقة

## رفع الملفات

```bash
mpremote connect /dev/ttyACM0 cp lab_keys.py controller.py main.py :
```

## تجربة من REPL

```python
from controller import Controller
c = Controller(channel=1)
c.send_command("F")
c.send_command("S")
```

## ملاحظات

- MicroPython الحالي: v1.29.0 SPIRAM_OCT
- التشغيل اليدوي عبر `main.start()` عشان الـ REPL يبقى متاح
- بايثون الكمبيوتر `firmware/python-controller/` منفصل؛ ممكن لاحقًا يرسل حروف Serial للجسر
