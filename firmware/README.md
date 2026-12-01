# Firmware ESP-NOW — VERNEX NEBORA

## الكنترولر الحالي (Python)

Current controller (Python)

- المسار: `micropython-controller/`
- الشرح: [`كيف-تشغّل-الكنترولر-MicroPython.md`](./كيف-تشغّل-الكنترولر-MicroPython.md)
- README تشغيل سريع: [`README-تشغيل-سريع.md`](./README-تشغيل-سريع.md)
- شرح للمبتدئين (مسارات + تشفير + شبك روبوت): [`شرح-للمبتدئين-الكنترولر-والتشفير.md`](./شرح-للمبتدئين-الكنترولر-والتشفير.md)
- تعارض الفنكشنات/البروتوكول قبل الشبك مع الروبوت: [`تعارض-البروتوكول-والفنكشنات.md`](./تعارض-البروتوكول-والفنكشنات.md)
- مرجع الفنكشنات: `python-controller/RoboDog_Controller_Functions.pdf`
- اللوحة: ESP32-S3 + MicroPython v1.29.0 SPIRAM_OCT
- MAC: `DC:DA:0C:55:19:F0`

## Arduino (قديم / روبوت)

Legacy Arduino / robot

المفاتيح من `espnow_lab_keys.h` (ونسخة بايثون `micropython-controller/lab_keys.py`).

- `controller_S3_final.ino` — ESP32-S3 (استُبدل عمليًا بـ MicroPython)
- `robot_CAM_final.ino` — ESP32-CAM (لسا C؛ لازم MAC الكنترولر الجديد)

فلّش الروبوت بعد أي تغيير بالهيدر أو MAC. المفاتيح الحالية لاب.
