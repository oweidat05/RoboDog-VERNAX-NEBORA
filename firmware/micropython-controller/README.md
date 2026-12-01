# MicroPython Controller — VERNEX NEBORA

للمبتدئين:

`/home/oweidat/cyber/VERNEX-NEBORA-بدون-دوكر/firmware/شرح-للمبتدئين-الكنترولر-والتشفير.md`

## المسارات

```text
/home/oweidat/cyber/VERNEX-NEBORA-بدون-دوكر/firmware/micropython-controller/lab_keys.py
/home/oweidat/cyber/VERNEX-NEBORA-بدون-دوكر/firmware/micropython-controller/controller.py
/home/oweidat/cyber/VERNEX-NEBORA-بدون-دوكر/firmware/micropython-controller/main.py
```

## تشغيل

```python
import main
main.start()
```

ثم: `F` `B` `L` `R` `S`

## الشبك مع روبوت بايثون

1. نفس المفاتيح في `lab_keys.py` عند الطرفين
2. الروبوت يسمح بـ MAC الكنترولر `DC:DA:0C:55:19:F0`
3. حزمة الهواء = 8 بايت
4. `ack=True` يعني الراديو وصل
