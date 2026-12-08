# Robot receiver — MicroPython

هذا الطرف **يستقبل** أوامر الكنترولر عبر ESP-NOW المشفّر.

الكنترولر (إرسال): `../micropython-controller/`  
الروبوت (استقبال): هذا المجلد.

لوحة المختبر: ESP32-CAM على `/dev/ttyUSB0`  
MAC المتوقع: `78:42:1C:6C:CC:DC`

## رفع الملفات

```bash
mpremote connect /dev/ttyUSB0 cp lab_keys.py robot.py main.py :
mpremote connect /dev/ttyUSB0 ls :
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
