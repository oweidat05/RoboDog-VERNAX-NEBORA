# Robot receiver — MicroPython

هذا الطرف **يستقبل** أوامر الكنترولر عبر ESP-NOW المشفّر.

الكنترولر (إرسال): `../micropython-controller/`  
الروبوت (استقبال): هذا المجلد.

اللوحة: **نفس ESP32-S3 تبع الإرسال**، مشبوكة على الروبوت (مو الكاميرا).

لما اليد على `/dev/ttyACM0`، هاللوحة غالبًا `/dev/ttyACM1`. تأكد بـ `ls /dev/ttyACM*`.

اطبع MAC من `main.start()` وحطّه `ROBOT_MAC` في `lab_keys.py` عند المرسل.

## رفع الملفات

```bash
mpremote connect /dev/ttyACM1 cp lab_keys.py robot.py main.py :
mpremote connect /dev/ttyACM1 ls :
```

`lab_keys.py` نفس ملف الكنترولر (PMK/LMK + MAC الطرفين).

## تشغيل

REPL:

```python
import main
main.start()
```

بعدها من الكنترولر اكتب `F` ثم Enter. هون لازم تشوف:

```text
recv F counter=0
motion forward
```

عداد مكرر أو أصغر ينرفض (`reject replay`). MAC غير الكنترولر ينرفض.

القناة الافتراضية `1` مثل الكنترولر. المحركات بعد ما تتعيّن GPIO، عدّل `apply_command()` في `robot.py`.
