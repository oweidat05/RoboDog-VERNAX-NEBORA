# README سريع — كنترولر VERNEX / ESP-NOW

Quick README — Python-only stack

---

## أهم شغلات

1. كنترولر ESP32-S3 على **MicroPython**
2. أوامر lab: `F` `B` `L` `R` `S`
3. تشفير ESP-NOW بـ **PMK + LMK** من `lab_keys.py`
4. الكاميرا/الروبوت كمان **بايثون** (كود المهندس الثاني يُضاف للريبو)
5. بايثون الكمبيوتر: `python-controller` للـ demo والجسر لاحقًا

---

## المسارات

### الأساسي

```text
/home/oweidat/cyber/VERNEX-NEBORA-بدون-دوكر/firmware/
```

### كنترولر

```text
/home/oweidat/cyber/VERNEX-NEBORA-بدون-دوكر/firmware/micropython-controller/lab_keys.py
/home/oweidat/cyber/VERNEX-NEBORA-بدون-دوكر/firmware/micropython-controller/controller.py
/home/oweidat/cyber/VERNEX-NEBORA-بدون-دوكر/firmware/micropython-controller/main.py
```

### بايثون الكمبيوتر

```text
/home/oweidat/cyber/VERNEX-NEBORA-بدون-دوكر/firmware/python-controller/
```

### شروحات

```text
/home/oweidat/cyber/VERNEX-NEBORA-بدون-دوكر/firmware/شرح-للمبتدئين-الكنترولر-والتشفير.md
/home/oweidat/cyber/VERNEX-NEBORA-بدون-دوكر/firmware/تعارض-البروتوكول-والفنكشنات.md
/home/oweidat/cyber/VERNEX-NEBORA-بدون-دوكر/firmware/كيف-تشغّل-الكنترولر-MicroPython.md
```

### مرجع الفنكشنات

```text
/home/oweidat/cyber/VERNEX-NEBORA-بدون-دوكر/firmware/python-controller/RoboDog_Controller_Functions.pdf
```

---

## عناوين

| الشيء | القيمة |
|---|---|
| كنترولر MAC | `DC:DA:0C:55:19:F0` |
| روبوت MAC (لاب) | `78:42:1C:6C:CC:DC` |
| منفذ الكنترولر | `/dev/ttyACM0` |
| Serial | `115200` |
| أوامر lab | `F B L R S` |
| حجم حزمة lab | **8 بايت** |

---

## تشغيل الكنترولر

1. وصّل ESP32-S3 بكيبل data
2. Serial `/dev/ttyACM0` @ `115200`
3. إذا المنفذ مقفول:

```bash
sudo chmod 666 /dev/ttyACM0
```

4. شغّل:

```python
import main
main.start()
```

5. اكتب `F` / `B` / `L` / `R` / `S`
6. أوقف بـ `Ctrl-C`

### رفع الملفات على اللوحة

```bash
mpremote connect /dev/ttyACM0 cp lab_keys.py controller.py main.py :
```

---

## الشبك مع روبوت بايثون

1. شغّل فيرموير بايثون الكاميرا بنفس المفاتيح وMAC الكنترولر
2. شغّل الكنترولر
3. ابعت `S` ثم `F`
4. النجاح = `ack=True` + الروبوت يقبل الأمر

---

## التشفير باختصار

- النوع: ESP-NOW + PMK/LMK
- الملف: `lab_keys.py` (نفس القيم على الطرفين)
- مناسب للاب؛ غيّر المفاتيح قبل تجارب حقيقية

---

## جاهز / ضايل

**جاهز**

- كنترولر MicroPython يرسل أوامر مشفّرة
- توثيق التشغيل

**ضايل**

1. إضافة كود بايثون الكاميرا للريبو
2. تجربة `ack=True` بين الجهازين
3. ربط الحركة الفعلية
4. لاحقًا بروتوكول PDF v2 (16 بايت)

---

**GeomRavage — VERNEX NEBORA**
