# README سريع — كنترولر VERNEX

للاختصار التشغيلي فقط.  
للتعلّم العميق من الصفر بالعربي:

[`شرح-للمبتدئين-الكنترولر-والتشفير.md`](./شرح-للمبتدئين-الكنترولر-والتشفير.md)

---

## ماذا لدينا؟

- إرسال: ESP32-S3 باليد على `/dev/ttyACM0` — `micropython-controller/`
- استقبال: **نفس نوع اللوحة** ESP32-S3 المشبوكة على الروبوت — `micropython-robot/` (غالبًا `/dev/ttyACM1`)
- الكاميرا منفصلة؛ ما تستقبل أوامر الحركة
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
| MAC الكنترولر (مرسِل، باليد) | `DC:DA:0C:55:19:F0` |
| منفذ الإرسال | `/dev/ttyACM0` |
| لوحة الاستقبال | ESP32-S3 على جسم الروبوت |
| منفذ الاستقبال | ثاني `ttyACM*` (غالبًا `/dev/ttyACM1`) |
| MAC المستقبِل | اطبعه من `main.start()` وحطه في `ROBOT_MAC` عند المرسل |
| Serial | `115200` |
| القناة | `1` |
| حجم الحزمة | 8 بايت |
| الأوامر | `F B L R S` |

---

## تشغيل سريع — الاستقبال أولًا ثم الإرسال

روبوت — نفس الـ S3 المشبوكة عليه (استقبال):

```bash
ls /dev/ttyACM*
sudo chmod 666 /dev/ttyACM1
mpremote connect /dev/ttyACM1 cp lab_keys.py robot.py main.py :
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

على الكنترولر اكتب `S` ثم Enter، وبعدها `F` ثم Enter. على الروبوت: `recv F counter=1` عند البدء من العداد صفر.

---

## إذا صار خطأ

- ما في منفذ → كيبل/USB
- Permission denied → صلاحيات
- `ack=False` → شغّل الاستقبال على S3 الروبوت أول، أو راجع المفاتيح/القناة/`ROBOT_MAC`
- تريد تفهم ليش بالعمق → ملف الشرح للمبتدئين
