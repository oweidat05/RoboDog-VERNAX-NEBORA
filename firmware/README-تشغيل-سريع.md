# README سريع — كنترولر VERNEX

للاختصار التشغيلي فقط.  
للتعلّم العميق من الصفر بالعربي:

[`شرح-للمبتدئين-الكنترولر-والتشفير.md`](./شرح-للمبتدئين-الكنترولر-والتشفير.md)

---

## ماذا لدينا؟

- شريحة ESP32-S3
- عليها MicroPython
- ملفات المشروع: `lab_keys.py` + `controller.py` + `main.py`
- ترسل أوامر `F/B/L/R/S` عبر ESP-NOW مشفّر

---

## المسارات

```text
/home/oweidat/cyber/VERNEX-NEBORA-بدون-دوكر/firmware/micropython-controller/lab_keys.py
/home/oweidat/cyber/VERNEX-NEBORA-بدون-دوكر/firmware/micropython-controller/controller.py
/home/oweidat/cyber/VERNEX-NEBORA-بدون-دوكر/firmware/micropython-controller/main.py
/home/oweidat/cyber/VERNEX-NEBORA-بدون-دوكر/firmware/python-controller/
```

---

## أرقام مهمة

| الشيء | القيمة |
|---|---|
| MAC الكنترولر | `DC:DA:0C:55:19:F0` |
| المنفذ | `/dev/ttyACM0` |
| Serial | `115200` |
| حجم الحزمة | 8 بايت |
| الأوامر | `F B L R S` |

---

## تشغيل سريع

```bash
sudo chmod 666 /dev/ttyACM0
mpremote connect /dev/ttyACM0 cp lab_keys.py controller.py main.py :
```

```python
import main
main.start()
```

ثم اكتب الأمر واضغط Enter.

---

## إذا صار خطأ

- ما في منفذ → كيبل/USB
- Permission denied → صلاحيات
- `ack=False` → غالبًا الطرف المستقبِل مش جاهز أو مفاتيح/قناة
- تريد تفهم ليش بالعمق → ملف الشرح للمبتدئين
