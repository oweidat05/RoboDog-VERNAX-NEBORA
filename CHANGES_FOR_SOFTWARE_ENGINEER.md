# مذكرة تسليم لمهندس البرمجيات — تغييرات الفرع الحالي

Handoff notes for the software engineer owning the app

**الريبو:** `https://github.com/oweidat05/RoboDog-VERNAX-NEBORA`  
**البرنش:** `feature/espnow-micropython-controller`  
**المقارنة:** مقابل `main`  
**تاريخ المذكرة:** 2026-12-02  

هالملف يشرح لصاحبك (مهندس السوفتوير) **شو انعدل / شو انضاف**، **وين المسار**، و**ليش** — بدون ما يدخل بأسرار `.env`.

> ملاحظة مهمة: ملف `.env` **ما انرفع** على GitHub. إعدادات SMTP / التوكنات تظل محلية عنده.

---

## 0) ملخص سريع للي صاحبه لازم يعرفه

1. **Backend/Frontend (Aegiron):** تحسينات أمان وتشغيل: نسيت كلمة السر بالإيميل، soft-delete للمستخدم، مصادقة جهاز للـ telemetry، وواجهة login/user-management محدثة.
2. **Firmware:** ستاك جديد بالكامل لكنترولر ESP32-S3 بـ MicroPython + ESP-NOW مشفّر + سكتش روبوت CAM + توثيق.
3. في مذكرة أمان أقدم بالمشروع: `SECURITY_CHANGES_FOR_SOFTWARE_ENGINEER.md` (First Login / Permissions). **هالملف الحالي يكمل بعدها** ويغطي اللي انضاف فوق `main` بهالبرنش.

---

## 1) Backend — قاعدة البيانات (Prisma)

### `Aegiron/backend/prisma/schema.prisma`
**الحالة:** تعديل على الموجود  
**شو صار:**

| الإضافة/التعديل | المعنى |
|---|---|
| `User.deletedAt` | soft-delete للمستخدم |
| model `PasswordResetToken` | توكنات نسيت كلمة السر (hash فقط بالـ DB) |
| model `UserDeletionHold` | فترة احتفاظ بعد الحذف قبل الـ purge |
| `Robot.deviceTokenHash` | hash لتوكن جهاز ESP (مو plaintext) |
| `Review.reviewerId` صار اختياري + `onDelete: SetNull` | عشان soft-delete المستخدم ما يكسر المراجعات |

### Migrations جديدة (إضافة)
- `Aegiron/backend/prisma/migrations/20261130000000_create_password_reset_tokens/migration.sql`
- `Aegiron/backend/prisma/migrations/20261130040000_user_delete_device_token_audit/migration.sql`

**لازم عند الدمج على بيئة فيها DB:**

```bash
cd Aegiron/backend
npx prisma migrate deploy
# أو في التطوير: npx prisma migrate dev
```

---

## 2) Backend — ملفات جديدة (إضافة كاملة)

| المسار | شو يعمل |
|---|---|
| `Aegiron/backend/src/utils/email.js` | إرسال SMTP عبر Nodemailer + فحص جاهزية SMTP |
| `Aegiron/backend/src/utils/mail-templates/password-reset.js` | قالب إيميل إعادة تعيين كلمة السر (VERNEX) |
| `Aegiron/backend/src/services/device-auth.service.js` | تحقق `X-Device-Token` (SHA-256 مقابل `device_token_hash`) |
| `Aegiron/backend/src/services/audit.service.js` | كتابة أحداث audit مساعدة للتدفقات الجديدة |

---

## 3) Backend — ملفات معدّلة (كان موجود / تغيّر سلوكه)

### `Aegiron/backend/package.json`
- **أضيفت مكتبة:** `nodemailer`
- بعد السحب: `npm install` داخل `Aegiron/backend`

### `Aegiron/backend/src/app.js`
- Helmet: `crossOriginResourcePolicy: cross-origin` عشان الفرونت على بورت ثاني (`:5500`) يقدر يقرأ ردود الـ API
- `/api/health` صار يوضح `mail.delivery = smtp | dev-file`
- اسم الخدمة بالـ health: `vernex-nebora-backend`
- رسائل الخطأ صارت تمرّر `error.code` لما يكون الطلب مش 500

### `Aegiron/backend/src/server.js`
- عند الإقلاع يتحقق من SMTP (`verifySmtpDelivery`) إذا مضبوط

### `Aegiron/backend/src/routes/auth.routes.js`
**أُضيفت مسارات:**
- `POST /api/auth/forgot-password` + rate limit
- `POST /api/auth/reset-password` + rate limit
- `DELETE /api/auth/users/:id` (حذف مستخدم بصلاحية)

### `Aegiron/backend/src/controllers/auth.controller.js`
- ربط الكنترولرات الجديدة: forgot / reset-with-token / deleteUser

### `Aegiron/backend/src/services/auth.service.js`
**توسّع كبير:**
- طلب إعادة تعيين كلمة السر (توليد توكن، تخزين hash، إرسال إيميل)
- تنفيذ reset بالتوكن (TTL قصير، استخدام مرة واحدة)
- منطق soft-delete + deletion hold
- تدقيق أحداث مرتبطة بهالتدفقات

### `Aegiron/backend/src/controllers/telemetry.controller.js`
- ingest للعينات يميّز مصدر الجهاز مقابل جلسة المشغّل
- يرفض انتحال مصدر `esp32` بدون توكن جهاز صالح

### `Aegiron/backend/src/services/device-auth.service.js` *(جديد، ويُستدعى من التليمتري)*
- توكن جهاز صحيح + `source=esp32` → مسموح
- جلسة أوبراتور تحاول `source=esp32` → مرفوض
- مصدر غير متطابق مع نوع المصادقة → مرفوض

### `Aegiron/backend/src/routes/robot.routes.js`
- ضبط مسار التليمتري ليتوافق مع `optionalAuth` + فحص جهاز عند الحاجة

### `Aegiron/backend/src/middleware/auth.middleware.js`
- دعم المسارات اللي تحتاج جلسة اختيارية / حراسة متوافقة مع التدفقات الجديدة

### `Aegiron/backend/src/middleware/authorization.middleware.js`
- صلاحية متعلقة بحذف المستخدم ضمن مصفوفة الصلاحيات

### `Aegiron/backend/src/scripts/seed.js`
- تحديثات seed متوافقة مع الحقول الجديدة (مثل device token hash عند الحاجة)

### `Aegiron/backend/test/first-login-guard.test.js`
- تعديلات بسيطة لتظل الاختبارات متوافقة

---

## 4) Frontend — صفحات/ملفات جديدة (إضافة)

| المسار | الغرض |
|---|---|
| `Aegiron/frontend/forgot-password.html` | صفحة طلب رابط إعادة التعيين |
| `Aegiron/frontend/reset-password.html` | صفحة إدخال كلمة سر جديدة من رابط الإيميل |
| `Aegiron/frontend/assets/js/pages/forgot-password.js` | منطق طلب الإيميل |
| `Aegiron/frontend/assets/js/pages/reset-password.js` | منطق استهلاك التوكن |
| `Aegiron/frontend/capabilities.html` | صفحة قدرات/نطاق العرض |
| `Aegiron/frontend/assets/css/components/scope-note.css` | ستايل ملاحظة النطاق |
| `Aegiron/frontend/assets/js/components/scope-note.js` | حقن ملاحظة النطاق |
| `Aegiron/frontend/docs/implemented-vs-ui-only.md` | توثيق: شو منفّذ فعليًا مقابل UI فقط |
| `Aegiron/frontend/assets/images/mail/*` | أصول بصرية لقالب الإيميل |

---

## 5) Frontend — ملفات معدّلة

| المسار | شو تغيّر تقريبًا |
|---|---|
| `Aegiron/frontend/index.html` | لوجين/براند VERNEX + رابط نسيت كلمة السر |
| `Aegiron/frontend/assets/css/pages/login.css` | ستايل اللوجين المحدّث |
| `Aegiron/frontend/assets/js/pages/login.js` | سلوك اللوجين + ربط forgot-password |
| `Aegiron/frontend/user-management.html` + `.../user-management.js` + CSS | إدارة مستخدمين (شامل حذف/حالات أحدث) |
| `Aegiron/frontend/telemetry.html` + `.../telemetry.js` + CSS | عروض/تجارب ingest متوافقة مع device auth |
| `Aegiron/frontend/components/sidebar.html` + `sidebar.css` | عناصر قائمة/تنقل محدّثة |
| `Aegiron/frontend/change-password.html` | تعديلات بسيطة متوافقة مع التدفق |
| صفحات أخرى (`dashboard`, `alerts`, `live-monitoring`, …) | تعديلات خفيفة (براند/ملاحظات نطاق/روابط) |

---

## 6) Firmware — ستاك بايثون (ما كان على `main`)

المجلد كله جديد تحت:

`firmware/`

### كنترولر MicroPython (ESP32-S3)
| المسار | الدور |
|---|---|
| `firmware/micropython-controller/lab_keys.py` | PMK/LMK + MAC |
| `firmware/micropython-controller/controller.py` | إرسال ESP-NOW مشفّر + عداد replay |
| `firmware/micropython-controller/main.py` | تشغيل يدوي: `import main; main.start()` |
| `firmware/micropython-controller/README.md` | تشغيل مختصر |

### روبوت / كاميرا
كود بايثون عند المهندس الثاني — يُضاف لاحقًا. ملفات C اتشطبت.

### بايثون على الكمبيوتر (عقد الفنكشنات)
| المسار | الدور |
|---|---|
| `firmware/python-controller/robodog_controller/*` | فنكشنات PDF + بروتوكول v2 + جسر lab |
| `firmware/python-controller/RoboDog_Controller_Functions.pdf` | مواصفات الفنكشنات |
| `firmware/python-controller/tests/*` | اختبارات بروتوكول |

### توثيق تشغيل/تعارض
| المسار | لمن؟ |
|---|---|
| `firmware/README-تشغيل-سريع.md` | أسرع نظرة تشغيل |
| `firmware/شرح-للمبتدئين-الكنترولر-والتشفير.md` | شرح مبسّط |
| `firmware/تعارض-البروتوكول-والفنكشنات.md` | تعارض lab vs PDF قبل الشبك |
| `firmware/كيف-تشغّل-الكنترولر-MicroPython.md` | خطوات تشغيل |

**حالة الربط حاليًا:**  
الكنترولر جاهز يرسل `F/B/L/R/S` مشفّر.  
لازم فلاش CAM بـ MAC الكنترولر `DC:DA:0C:55:19:F0` وتجربة `ack=True`.  
بروتوكول PDF الكامل (16 بايت + ACK تطبيقي) لسا مرحلة لاحقة.

---

## 7) إعدادات بيئة لازم المهندس يعرفها (بدون رفع أسرار)

من الشغل المحلي (ما بتنرفع على Git):

- `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASS` / `SMTP_FROM`
- `FRONTEND_ORIGIN` (أساس رابط reset في الإيميل)
- `ROBOT_DEVICE_TOKEN` (توكن اللاب للجهاز؛ بالـ DB يتخزن hash فقط)

لابتست ميل محلي غالبًا Mailpit: SMTP `127.0.0.1:1025` وواجهة `8025`.

---

## 8) ترتيب مراجعة مقترح لصاحبك

1. اقرأ هالملف + `SECURITY_CHANGES_FOR_SOFTWARE_ENGINEER.md`
2. راجع Prisma migrations ثم طبّقها على DB تطوير
3. `npm install` بالـ backend بسبب `nodemailer`
4. افحص مسارات:
   - `POST /api/auth/forgot-password`
   - `POST /api/auth/reset-password`
   - `DELETE /api/auth/users/:id`
   - `POST /api/robots/:robotId/telemetry/samples` مع/بدون `X-Device-Token`
5. افحص الفرونت: login / forgot / reset / user-management / telemetry
6. راجع `firmware/` كمسار منفصل عن Node (ما يختلط مع device-token Node)

---

## 9) روابط مباشرة

- البرنش: https://github.com/oweidat05/RoboDog-VERNAX-NEBORA/tree/feature/espnow-micropython-controller
- Aegiron: https://github.com/oweidat05/RoboDog-VERNAX-NEBORA/tree/feature/espnow-micropython-controller/Aegiron
- firmware: https://github.com/oweidat05/RoboDog-VERNAX-NEBORA/tree/feature/espnow-micropython-controller/firmware
- إنشاء PR إلى main: https://github.com/oweidat05/RoboDog-VERNAX-NEBORA/pull/new/feature/espnow-micropython-controller

---

**للمهندس:** أي سؤال على نية التغيير (ليش) مو بس على الشكل — ابدأ من قسم Backend Prisma + auth.service + device-auth + firmware README السريع.


---

## 10) تحديث 2026-12-02 — شطب فيرموير C

Team decision: controller + camera are **Python only**.

Removed from `firmware/` on this branch:

- `firmware/controller_S3_final.ino`
- `firmware/robot_CAM_final.ino`
- `firmware/espnow_lab_keys.h`

Keys for the controller remain in `firmware/micropython-controller/lab_keys.py`.

Camera Python firmware from the other engineer is **not in the repo yet**; add it under something like `firmware/micropython-camera/` when available.

Ignore older handoff text that still describes `robot_CAM_final.ino` as the live robot stack.
