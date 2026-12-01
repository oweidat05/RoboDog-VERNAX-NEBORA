# README سريع — كنترولر VERNEX

Quick README — controller only

---

## أهم شغلات الكنترولر

1. ESP32-S3 عليه **MicroPython**
2. أوامر: `F` `B` `L` `R` `S`
3. تشفير ESP-NOW من `lab_keys.py` (PMK + LMK)
4. بايثون الكمبيوتر للـ demo: `python-controller/`

---

## المسارات

```text
/home/oweidat/cyber/VERNEX-NEBORA-بدون-دوكر/firmware/micropython-controller/lab_keys.py
/home/oweidat/cyber/VERNEX-NEBORA-بدون-دوكر/firmware/micropython-controller/controller.py
/home/oweidat/cyber/VERNEX-NEBORA-بدون-دوكر/firmware/micropython-controller/main.py
/home/oweidat/cyber/VERNEX-NEBORA-بدون-دوكر/firmware/python-controller/
/home/oweidat/cyber/VERNEX-NEBORA-بدون-دوكر/firmware/شرح-للمبتدئين-الكنترولر-والتشفير.md
/home/oweidat/cyber/VERNEX-NEBORA-بدون-دوكر/firmware/كيف-تشغّل-الكنترولر-MicroPython.md
/home/oweidat/cyber/VERNEX-NEBORA-بدون-دوكر/firmware/python-controller/RoboDog_Controller_Functions.pdf
```

---

## عناوين الكنترولر

| الشيء | القيمة |
|---|---|
| MAC | `DC:DA:0C:55:19:F0` |
| منفذ | `/dev/ttyACM0` |
| Serial | `115200` |
| أوامر | `F B L R S` |
| حجم الحزمة | 8 بايت |

---

## تشغيل

```bash
sudo chmod 666 /dev/ttyACM0
```

```python
import main
main.start()
```

رفع الملفات:

```bash
mpremote connect /dev/ttyACM0 cp lab_keys.py controller.py main.py :
```

---

## جاهز / ضايل (كنترولر)

**جاهز:** إرسال أوامر مشفّرة من S3

**ضايل:** تجربة ربط حية مع الطرف الثاني + لاحقًا بروتوكول PDF v2
