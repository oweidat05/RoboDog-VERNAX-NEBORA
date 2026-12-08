# كيف تشغّل الكنترولر — مع فهم كل خطوة

قبل التشغيل السريع، اقرأ الشرح العميق:

[`شرح-للمبتدئين-الكنترولر-والتشفير.md`](./شرح-للمبتدئين-الكنترولر-والتشفير.md)

هذا الملف يترجم الفهم إلى خطوات عملية، مع **ليش** كل خطوة.

---

## 1) حضّر المنفذ

```bash
ls -l /dev/ttyACM0
```

ماذا نتوقع؟  
وجود جهاز يمثل قناة USB Serial للشريحة.

إذا ما موجود:

- افحص الكيبل (data مو شحن فقط)
- جرّب منفذ USB ثاني
- `lsusb` وابحث عن Espressif

إذا موجود بس Permission denied:

```bash
sudo chmod 666 /dev/ttyACM0
```

ليش؟ لينكس يمنع الكتابة على أجهزة النظام بدون صلاحية.  
بديل دائم: إضافة المستخدم لـ `dialout` ثم relogin.

---

## 2) تأكد إن الملفات على الشريحة

من مجلد:

```text
firmware/micropython-controller/
```

```bash
mpremote connect /dev/ttyACM0 cp lab_keys.py controller.py main.py :
mpremote connect /dev/ttyACM0 ls :
```

ماذا يحدث؟  
`mpremote` يفتح الجلسة مع MicroPython وينسخ الملفات إلى نظام ملفات الشريحة.

ليش الثلاثة مع بعض؟

- `lab_keys.py` أسرار/عناوين
- `controller.py` منطق الإرسال
- `main.py` نقطة التشغيل

لو رفعت `controller.py` بدون `lab_keys.py`: الاستيراد يفشل.

---

## 3) شغّل التحكم

افتح REPL ثم:

```python
import main
main.start()
```

ماذا يحدث خلف الكواليس؟

1. استيراد الموديول
2. إنشاء `Controller` (راديو + ESP-NOW + مفاتيح)
3. دخول حلقة قراءة الأوامر من Serial

ليش مو تشغيل تلقائي؟  
حتى ما تنحبس داخل حلقة وتفقد سهولة التشخيص/الرفع.

---

## 4) شغّل الاستقبال على الروبوت (قبل أو مع الإرسال)

الإرسال لحاله ما يحرّك شي. لازم لوحة ثانية تسمع.

| الدور | اللوحة | المنفذ | المجلد | MAC |
|---|---|---|---|---|
| إرسال | ESP32-S3 | `/dev/ttyACM0` | `firmware/micropython-controller/` | `DC:DA:0C:55:19:F0` |
| استقبال | ESP32-CAM | `/dev/ttyUSB0` | `firmware/micropython-robot/` | `78:42:1C:6C:CC:DC` |

نفس القناة `1` ونفس `lab_keys.py` على الطرفين.

```bash
sudo chmod 666 /dev/ttyUSB0
mpremote connect /dev/ttyUSB0 cp lab_keys.py robot.py main.py :
```

REPL الكاميرا:

```python
import main
main.start()
```

ماذا يحدث؟

1. راديو + ESP-NOW + PMK/LMK
2. يسمح فقط بـ MAC الكنترولر
3. ينتظر حزمة 8 بايت
4. يرفض عداد قديم (replay)
5. يطبع `recv F` و `motion forward`

ليش نبدأ بالاستقبال؟  
حتى لما الكنترولر يبعت، في طرف فاهم الرسالة. `ack=True` بدون هالخطوة ممكن، بس ما في حركة/طباعة أوامر.

---

## 5) أرسل أوامر بوعي

اكتب:

```text
S
F
```

افهم الخرج:

- `ack=True`: طبقة الراديو تقول إن الإرسال وصل لطرف يستجيب
- `ack=False`: غالبًا ما في مستقبِل مناسب الآن، أو قناة/مفاتيح/مسافة

جرّب تتتبع العداد: أول أمر counter=0، بعده 1، بعده 2...

---

## 6) أوقف بشكل صحيح

`Ctrl-C` يقطع حلقة بايثون ويرجعك للـ REPL.

هذا أفضل من قطع الكيبل كل مرة، لأنك تحافظ على الجلسة وتقدر تعدّل فورًا.

---

## أوامر مختصرة للمراجع

إرسال (S3):

```bash
sudo chmod 666 /dev/ttyACM0
mpremote connect /dev/ttyACM0 cp lab_keys.py controller.py main.py :
```

```python
import main
main.start()
```

استقبال (CAM):

```bash
sudo chmod 666 /dev/ttyUSB0
mpremote connect /dev/ttyUSB0 cp lab_keys.py robot.py main.py :
```

```python
import main
main.start()
```
