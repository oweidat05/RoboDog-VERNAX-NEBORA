# Python Controller — PC package

مبني على `RoboDog_Controller_Functions.pdf`

## الدور

بايثون على **الكمبيوتر**: فنكشنات الكنترولر + ترميز الحزم + demo.

اللوحة نفسها: MicroPython في `../micropython-controller/`.

## تشغيل تجريبي (بدون جهاز)

```bash
cd /home/oweidat/cyber/VERNEX-NEBORA-بدون-دوكر/firmware/python-controller
python3 -m robodog_controller --demo --mode lab
python3 -m robodog_controller --demo --mode pdf
python3 -m unittest discover -s tests -v
```

- `--mode lab` → حروف `F/B/L/R/S`
- `--mode pdf` → حزم 16 بايت

## ربط Serial لاحقًا

```bash
python3 -m robodog_controller --transport serial --port /dev/ttyACM0 --mode lab
```

## الملفات

- `robodog_controller/protocol.py`
- `robodog_controller/functions.py`
- `robodog_controller/transport.py`
- `robodog_controller/app.py`
- `tests/`
