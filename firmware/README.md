# Firmware — VERNEX controller (Python)

هذا المجلد لشغل **الكنترولر** بايثون.

## Stack

| جزء | لغة | مسار |
|---|---|---|
| كنترولر ESP32-S3 باليد (إرسال) | MicroPython | `micropython-controller/` |
| نفس ESP32-S3 على الروبوت (استقبال) | MicroPython | `micropython-robot/` |
| منطق/ديمو على الكمبيوتر | Python | `python-controller/` |

## وين تشغّل

1. الاستقبال: نفس قطعة ESP32-S3 المشبوكة على الروبوت — `micropython-robot/` (غالبًا `/dev/ttyACM1` إذا اليد على `ACM0`) → `import main; main.start()`
2. الإرسال: ESP32-S3 اللي باليد — `micropython-controller/` → `/dev/ttyACM0` → `import main; main.start()` ثم `F/B/L/R/S`

الكاميرا **مو** طرف أوامر ESP-NOW. الأوامر بين قطعتي S3.

التفاصيل: [`README-تشغيل-سريع.md`](./README-تشغيل-سريع.md) و [`كيف-تشغّل-الكنترولر-MicroPython.md`](./كيف-تشغّل-الكنترولر-MicroPython.md)

## Keys

نفس الملف على الطرفين: `micropython-controller/lab_keys.py` و `micropython-robot/lab_keys.py`

## Docs

- [Build verification — lab targets, pinned toolchains and no-flash checks](./BUILD-VERIFICATION.md)
- [Arduino test sender — local input timeout and host tests](./arduino-controller/README.md)

- تعلّم عميق من الصفر (بالعربي): [`شرح-للمبتدئين-الكنترولر-والتشفير.md`](./شرح-للمبتدئين-الكنترولر-والتشفير.md)
- تشغيل عملي مع ليش كل خطوة: [`كيف-تشغّل-الكنترولر-MicroPython.md`](./كيف-تشغّل-الكنترولر-MicroPython.md)
- اختصار أوامر: [`README-تشغيل-سريع.md`](./README-تشغيل-سريع.md)
- عقد lab vs PDF: [`تعارض-البروتوكول-والفنكشنات.md`](./تعارض-البروتوكول-والفنكشنات.md)
