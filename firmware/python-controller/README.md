# Python Controller — VERNEX NEBORA / RoboDog

مبني على مواصفات:

`RoboDog_Controller_Functions.pdf` (Rev 1.0 — 30 Nov 2026)

الهدف: نفس **فنكشنات الكنترولر** بالبايثون عشان يتجمع مع ستاك الكاميرا (بايثون) بدون تعارض أسماء/بروتوكول.

## مهم تفهمه

| طبقة | لغة الآن | الدور |
|---|---|---|
| مواصفات PDF | — | العقد: forward/lateral/yaw/height/BEND/ENABLE/AUX + ACK |
| هالباكيج بايثون | Python | ينفّذ الفنكشنات ويجهّز الحزم |
| فيرموير اللاب الحالي | C (`.ino`) | لسا `counter + F/B/L/R/S` على ESP-NOW |
| كاميرا / بث | Python (منفصل) | **مش** عبر ESP-NOW حسب الـ PDF |

يعني: بايثون هون = منطق الكنترولر + ترميز الحزم.  
الراديو ESP-NOW لسا على اللوحة إلى أن نربط جسر Serial أو MicroPython لاحقًا.

## المسار

`/home/oweidat/cyber/VERNEX-NEBORA-بدون-دوكر/firmware/python-controller/`

## تشغيل تجريبي (بدون جهاز)

```bash
cd /home/oweidat/cyber/VERNEX-NEBORA-بدون-دوكر/firmware/python-controller
python3 -m robodog_controller --demo --mode lab
python3 -m robodog_controller --demo --mode pdf
python3 -m unittest discover -s tests -v
```

- `--mode lab` → يحول المحاور لأوامر `F/B/L/R/S` المتوافقة مع `robot_CAM_final.ino` الحالي
- `--mode pdf` → حزم 16 بايت حسب جدول الـ PDF (`<BBIIBbbbbB`)

## لما نربط الجهاز

1. فلّش روبوت اللاب الحالي إن لزم: `robot_CAM_final.ino`
2. جسر لاحق: ESP32-S3 يستقبل من USB/Serial بايثون ويمرّر ESP-NOW  
   أو ننقل الحلقة لـ MicroPython على الـ S3
3. شغّل:

```bash
python3 -m robodog_controller --transport serial --port /dev/ttyACM0 --mode lab
```

(يتطلب `pip install pyserial` ووضع جسر على البورت)

## الفنكشنات المنفَّذة من الـ PDF

- `set_forward` / `set_lateral` / `set_yaw` / `set_height`
- `toggle_bend` / `press_aux`
- `set_enable` مع neutral re-arm
- `request_stop`
- `set_speed_limit` / `set_posture_mode` / `set_gait_mode` / `set_balance_mode`
- `next_cmd_bytes` @ 20 Hz
- `on_ack` + `ui_snapshot` (حقول OLED)

## الملفات

- `robodog_controller/protocol.py` — ترميز PDF v2 + Lab
- `robodog_controller/functions.py` — فنكشنات الـ PDF
- `robodog_controller/transport.py` — mock / serial
- `robodog_controller/app.py` — حلقة التشغيل
- `tests/` — اختبارات وحدة
- `RoboDog_Controller_Functions.pdf` — المرجع
