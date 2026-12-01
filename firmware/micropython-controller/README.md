# MicroPython Controller — VERNEX NEBORA

إذا أنت مبتدئ، ابدأ من هذا الملف:

Beginner start here:

`/home/oweidat/cyber/VERNEX-NEBORA-بدون-دوكر/firmware/شرح-للمبتدئين-الكنترولر-والتشفير.md`

## المسارات المطلقة

Absolute paths

```text
/home/oweidat/cyber/VERNEX-NEBORA-بدون-دوكر/firmware/micropython-controller/lab_keys.py
/home/oweidat/cyber/VERNEX-NEBORA-بدون-دوكر/firmware/micropython-controller/controller.py
/home/oweidat/cyber/VERNEX-NEBORA-بدون-دوكر/firmware/micropython-controller/main.py
```

كل ملف فيه تعليقات تحت/جنب الأسطر تشرح:

- شو يعمل السطر
- شو نوعه
- كيف يأثر
- وين يدخل التشفير
- كيف يرتبط بالروبوت

## تشغيل سريع

```python
import main
main.start()
```

ثم اكتب: `F` `B` `L` `R` `S`

## الشبك مع الروبوت

1. نفس المفاتيح في `lab_keys.py` و `espnow_lab_keys.h`
2. روبوت CAM فيه MAC الكنترولر `DC:DA:0C:55:19:F0`
3. حزمة الهواء = 8 بايت
4. إذا `ack=True` معناها الراديو وصل للروبوت
