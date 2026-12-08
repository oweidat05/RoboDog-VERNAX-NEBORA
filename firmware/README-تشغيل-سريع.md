# README سريع — كنترولر VERNEX

للاختصار التشغيلي فقط.  
للتعلّم العميق من الصفر بالعربي:

[`شرح-للمبتدئين-الكنترولر-والتشفير.md`](./شرح-للمبتدئين-الكنترولر-والتشفير.md)

---

## ماذا لدينا؟

- إرسال: ESP32-S3 على `/dev/ttyACM0` — `micropython-controller/`
- استقبال: ESP32-CAM على `/dev/ttyUSB0` — `micropython-robot/`
- أوامر `F/B/L/R/S` عبر ESP-NOW مشفّر (نفس المفاتيح والقناة)

---

## المسارات

```text
firmware/micropython-controller/   ← وين تشغّل الإرسال
firmware/micropython-robot/        ← وين تشغّل الاستقبال
firmware/python-controller/        ← ديمو واختبارات على الكمبيوتر
```

على الجهاز:

```text
/home/oweidat/cyber/VERNEX-NEBORA-بدون-دوكر/firmware/micropython-controller/
/home/oweidat/cyber/VERNEX-NEBORA-بدون-دوكر/firmware/micropython-robot/
```

---

## أرقام مهمة

| الشيء | القيمة |
|---|---|
| MAC الكنترولر (مرسِل) | `DC:DA:0C:55:19:F0` |
| منفذ الكنترولر | `/dev/ttyACM0` |
| MAC الروبوت (مستقبِل) | `78:42:1C:6C:CC:DC` |
| منفذ الروبوت | `/dev/ttyUSB0` |
| Serial | `115200` |
| القناة | `1` |
| حجم الحزمة | 8 بايت |
| الأوامر | `F B L R S` |

---

## تشغيل سريع — الاستقبال أولًا ثم الإرسال

روبوت (استقبال):

```bash
sudo chmod 666 /dev/ttyUSB0
mpremote connect /dev/ttyUSB0 cp lab_keys.py robot.py main.py :
```

```python
import main
main.start()
```

كنترولر (إرسال):

```bash
sudo chmod 666 /dev/ttyACM0
mpremote connect /dev/ttyACM0 cp lab_keys.py controller.py main.py :
```

```python
import main
main.start()
```

على الكنترولر اكتب `F` ثم Enter. على الروبوت: `recv F counter=0`.

---

## إذا صار خطأ

- ما في منفذ → كيبل/USB
- Permission denied → صلاحيات
- `ack=False` → شغّل الاستقبال على `/dev/ttyUSB0` أول، أو راجع المفاتيح/القناة/MAC
- تريد تفهم ليش بالعمق → ملف الشرح للمبتدئين
