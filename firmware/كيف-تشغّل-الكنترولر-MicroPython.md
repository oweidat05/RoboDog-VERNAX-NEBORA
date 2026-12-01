# كيف تشغّل كنترولر MicroPython

How to run the MicroPython controller

## الفكرة

ESP32-S3 يرسل أوامر `F/B/L/R/S` عبر ESP-NOW مشفّر.

## الجهاز

| دور | لوحة | منفذ | MAC |
|---|---|---|---|
| كنترولر | ESP32-S3 + MicroPython | `/dev/ttyACM0` | `DC:DA:0C:55:19:F0` |

## الملفات

```text
firmware/micropython-controller/
```

- `lab_keys.py`
- `controller.py`
- `main.py`

## تشغيل

```bash
sudo chmod 666 /dev/ttyACM0
```

```python
import main
main.start()
```

اكتب حرف أمر ثم Enter. أوقف بـ `Ctrl-C`.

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

- MicroPython: v1.29.0 SPIRAM_OCT
- شغّل بـ `main.start()` عشان الـ REPL ما ينمسك
- `python-controller/` على الكمبيوتر منفصل (demo فنكشنات)
