# README سريع — كنترولر VERNEX / ESP-NOW

Quick README — what we built and how to run it

---

## أهم شغلات اشتغلناها

What we did

1. ثبّتنا **MicroPython** على ESP32-S3 (نسخة SPIRAM_OCT).
2. كتبنا كنترولر بايثون يرسل أوامر مشفّرة عبر **ESP-NOW**.
3. الأوامر الحالية (lab): `F` `B` `L` `R` `S`.
4. التشفير: **PMK + LMK** في `lab_keys.py`.
5. قرار الفريق: **الكنترولر والكاميرا بايثون** — ملفات Arduino C اتشطبت من `firmware/`.
6. كود بايثون للكاميرا عند الصاحب؛ لازم ينضاف للريبو لما يعطينا المسار.
7. وثّقنا التعارض مع بروتوكول PDF الكامل (لسا مرحلة لاحقة).

---

## المسارات المهمة

Important paths

### مشروع الفيرموير (الأساسي)

```text
/home/oweidat/cyber/VERNEX-NEBORA-بدون-دوكر/firmware/
```

### كود الكنترولر (MicroPython)

```text
/home/oweidat/cyber/VERNEX-NEBORA-بدون-دوكر/firmware/micropython-controller/lab_keys.py
/home/oweidat/cyber/VERNEX-NEBORA-بدون-دوكر/firmware/micropython-controller/controller.py
/home/oweidat/cyber/VERNEX-NEBORA-بدون-دوكر/firmware/micropython-controller/main.py
```

### روبوت / كاميرا (Python — مش في الريبو بعد)

كود الكاميرا بايثون عند المهندس/الصاحب. ملفات C القديمة اتشطبت.

### شروحات

```text
/home/oweidat/cyber/VERNEX-NEBORA-بدون-دوكر/firmware/شرح-للمبتدئين-الكنترولر-والتشفير.md
/home/oweidat/cyber/VERNEX-NEBORA-بدون-دوكر/firmware/تعارض-البروتوكول-والفنكشنات.md
/home/oweidat/cyber/VERNEX-NEBORA-بدون-دوكر/firmware/كيف-تشغّل-الكنترولر-MicroPython.md
/home/oweidat/cyber/VERNEX-NEBORA-بدون-دوكر/كيف-تشغّل.md
```

### مرجع الفنكشنات (PDF)

```text
/home/oweidat/cyber/VERNEX-NEBORA-بدون-دوكر/firmware/python-controller/RoboDog_Controller_Functions.pdf
```

### C مشطوب من firmware

`controller_S3_final.ino` و `robot_CAM_final.ino` و `espnow_lab_keys.h` اتحذفوا من شجرة المشروع على البرنش.

---

## عناوين وأرقام احفظها

IDs to remember

| الشيء | القيمة |
|---|---|
| كنترولر MAC | `DC:DA:0C:55:19:F0` |
| روبوت MAC | `78:42:1C:6C:CC:DC` |
| منفذ الكنترولر عادة | `/dev/ttyACM0` |
| سرعة Serial | `115200` |
| أوامر lab | `F B L R S` |
| حجم حزمة ESP-NOW الحالية | **8 بايت** |

---

## كيف تشغّل الكنترولر

How to run the controller

1. وصّل ESP32-S3 بكيبل **data**.
2. افتح Serial على `/dev/ttyACM0` @ `115200`.
3. إذا المنفذ مقفول:

```bash
sudo chmod 666 /dev/ttyACM0
```

4. شغّل التحكم:

```python
import main
main.start()
```

5. اكتب أمر ثم Enter:

```text
F
B
L
R
S
```

6. أوقف الحلقة: `Ctrl-C`

### رفع الملفات على اللوحة (إذا تغيّر الكود)

```bash
export PATH="$HOME/.local/bin:$PATH"
mpremote connect /dev/ttyACM0 cp lab_keys.py controller.py main.py :
```

أو عبر Docker إذا ما عندك صلاحية `dialout`:

```bash
docker run --rm --device=/dev/ttyACM0 --security-opt label=disable \
  -v "/home/oweidat/cyber/VERNEX-NEBORA-بدون-دوكر/firmware/micropython-controller":/src:ro \
  python:3.12-slim bash -lc '
    pip install -q mpremote &&
    mpremote connect /dev/ttyACM0 cp /src/lab_keys.py /src/controller.py /src/main.py :
  '
```

---

## كيف تشبك مع الروبوت

Link to robot

1. فلّش/شغّل **فيرموير بايثون الكاميرا** (كود الصاحب) مع نفس المفاتيح/MAC.
2. شغّل كنترولر MicroPython كما فوق.
3. ابعت `S` بعدين `F`.
4. النجاح = `ack=True` + الكاميرا/الروبوت يقبل الأمر.

إذا `ack=False`: روبوت مطفي / MAC قديم / مفاتيح مختلفة / مسافة.

---

## التشفير باختصار

Encryption short

- النوع: ESP-NOW مشفّر (PMK + LMK)
- الملفات: `lab_keys.py` و `espnow_lab_keys.h` لازم نفس القيم
- مناسب للاب
- قبل تجارب موتورات جدية: غيّر المفاتيح

---

## شو جاهز / شو ضايل

Status

**جاهز**

- كنترولر MicroPython يرسل أوامر مشفّرة
- الشروحات والمسارات

**ضايل**

1. إضافة كود بايثون الكاميرا إلى الريبو وربطه بنفس المفاتيح
2. تجربة `ack=True` بين الجهازين
3. ربط الحركة/السيرفو الحقيقي
4. لاحقًا: بروتوكول PDF v2 (16 بايت + ACK)

---

## ملاحظة GitHub

GitHub note

هالشغل موجود محليًا بالمسار فوق.  
لسا مش مرفوع على GitHub كريبو مستقل.

---

**GeomRavage — VERNEX NEBORA**
