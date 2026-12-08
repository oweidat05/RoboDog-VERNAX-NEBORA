# Firmware — VERNEX controller (Python)

هذا المجلد لشغل **الكنترولر** بايثون.

## Stack

| جزء | لغة | مسار |
|---|---|---|
| كنترولر ESP32-S3 (إرسال) | MicroPython | `micropython-controller/` |
| روبوت ESP32-CAM (استقبال) | MicroPython | `micropython-robot/` |
| منطق/ديمو على الكمبيوتر | Python | `python-controller/` |

## وين تشغّل

1. الاستقبال على الكاميرا: `micropython-robot/` → `/dev/ttyUSB0` → `import main; main.start()`
2. الإرسال على الـ S3: `micropython-controller/` → `/dev/ttyACM0` → `import main; main.start()` ثم `F/B/L/R/S`

التفاصيل: [`README-تشغيل-سريع.md`](./README-تشغيل-سريع.md) و [`كيف-تشغّل-الكنترولر-MicroPython.md`](./كيف-تشغّل-الكنترولر-MicroPython.md)

## Keys

نفس الملف على الطرفين: `micropython-controller/lab_keys.py` و `micropython-robot/lab_keys.py`

## Docs

- تعلّم عميق من الصفر (بالعربي): [`شرح-للمبتدئين-الكنترولر-والتشفير.md`](./شرح-للمبتدئين-الكنترولر-والتشفير.md)
- تشغيل عملي مع ليش كل خطوة: [`كيف-تشغّل-الكنترولر-MicroPython.md`](./كيف-تشغّل-الكنترولر-MicroPython.md)
- اختصار أوامر: [`README-تشغيل-سريع.md`](./README-تشغيل-سريع.md)
- عقد lab vs PDF: [`تعارض-البروتوكول-والفنكشنات.md`](./تعارض-البروتوكول-والفنكشنات.md)
