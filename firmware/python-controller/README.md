# Python Controller — VERNEX NEBORA / RoboDog

مبني على:

`RoboDog_Controller_Functions.pdf` (Rev 1.0 — 30 Nov 2026)

## الطبقات (كلها بايثون)

| طبقة | الدور |
|---|---|
| مواصفات PDF | فنكشنات + عقد 16 بايت لاحقًا |
| هالباكيج على الكمبيوتر | فنكشنات + ترميز حزم + demo |
| MicroPython على ESP32-S3 | إرسال ESP-NOW مشفّر |
| بايثون الكاميرا/الروبوت | استقبال الأوامر وتنفيذها |

## المسار

```text
/home/oweidat/cyber/VERNEX-NEBORA-بدون-دوكر/firmware/python-controller/
```

## تشغيل تجريبي (بدون جهاز)

```bash
cd /home/oweidat/cyber/VERNEX-NEBORA-بدون-دوكر/firmware/python-controller
python3 -m robodog_controller --demo --mode lab
python3 -m robodog_controller --demo --mode pdf
python3 -m unittest discover -s tests -v
```

- `--mode lab` → يحول المحاور لأوامر `F/B/L/R/S` (حزمة lab 8 بايت على الراديو)
- `--mode pdf` → حزم 16 بايت حسب جدول الـ PDF (`<BBIIBbbbbB`)

## لما نربط الجهاز

1. كنترولر MicroPython شغال على S3
2. بايثون الكاميرا/الروبوت شغال وبنفس المفاتيح
3. اختياري من الكمبيوتر:

```bash
python3 -m robodog_controller --transport serial --port /dev/ttyACM0 --mode lab
```

(يتطلب `pip install pyserial`)

## الفنكشنات من الـ PDF

- `set_forward` / `set_lateral` / `set_yaw` / `set_height`
- `toggle_bend` / `press_aux`
- `set_enable` مع neutral re-arm
- `request_stop`
- `set_speed_limit` / `set_posture_mode` / `set_gait_mode` / `set_balance_mode`
- `next_cmd_bytes` @ 20 Hz
- `on_ack` + `ui_snapshot`

## الملفات

- `robodog_controller/protocol.py`
- `robodog_controller/functions.py`
- `robodog_controller/transport.py`
- `robodog_controller/app.py`
- `tests/`
- `RoboDog_Controller_Functions.pdf`
