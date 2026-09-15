# توثيق جزئية عويدات في مشروع AEGIRON & RoboDog 🐶🛡️

> **هذا الملف هو شرح تفصيلي لجزئية عويدات بالتطبيق**، انكتب بلهجة أردنية بيضاء وسلسة من الصفر، بحيث أي شخص (حتى لو ما عنده أي خبرة برمجية) يفهم بالضبط شو اللي انعمل، كيف بشتغل، وليش انعمل بهالطريقة!

---

### 🎯 ملخص الشغلات اللي سواها عويدات بالتطبيق:
1. **نظام تسجيل الدخول وإنشاء الجلسات (Login & Session System):**
   - بناء وتجهيز نظام التحقق من الحساب في السيرفر، وتوليد جلسة آمنة ومؤقتة تتخزن في قاعدة البيانات (`AuthSession`).
2. **تأمين رمز الجلسة داخل Cookie مشفرة (HttpOnly Cookie):**
   - إرسال رمز الجلسة للمتصفح داخل Cookie مشفرة ومقفلة ومحمية ضد السرقة أو الاختراق (`HttpOnly` و `SameSite: Strict`).
3. **حراسة وفحص المسارات عبر الـ Middleware:**
   - برمجة وسيط حماية (`requireAuth`) يفحص إذن الدخول ورمز الجلسة قبل السماح بالوصول لأي مسار أو صفحة محمية بالموقع.
4. **حصر صلاحيات التحكم بالروبوت للمسؤول بس (Admin Only Access):**
   - حماية مسارات وأوامر وبيانات الروبوت الحساسة وجعلها حصراً لرتبة الأدمن (`requireAdmin`) ومنع أي يوزر عادي من اللعب بإعدادات الروبوت.
5. **نظام الحماية من التخمين وقفل الحساب (Account Lockout & Rate Limiting):**
   - تجميد وقفل الحساب تلقائياً لمدة 15 دقيقة بعد 5 محاولات دخول خاطئة لمنع هجمات التخمين، مع تحديد سرعة المحاولات عبر السيرفر.
6. **إكمال وتنفيذ نظام تسجيل الخروج التام (Complete Logout & Session Revocation):**
   - إبطال الجلسة فعلياً من قاعدة البيانات، مسح الـ Cookie المحمية، وتأمين الواجهة ضد الرجوع بزر المتصفح (Browser Back) عبر الفحص الحقيقي للجلسة من السيرفر.
7. **تأسيس نظام التعددية والأدوار (Multi-User & Roles Foundation):**
   - توسعة قاعدة البيانات لدعم الأدوار الأساسية (ROOT, ADMIN, OPERATOR, VIEWER)، وتأمين حساب الـ ROOT عبر المتغيرات البيئية بدون كسر حساب الأدمن الحالي.
8. **إنشاء المستخدمين من ROOT + كلمة السر المؤقتة وإجبار التغيير (Create User & Temporary Password Flow):**
   - بناء API خاص وحصري بالـ ROOT لإضافة المستخدمين ودورهم، توليد كلمة سر مؤقتة عشوائية وآمنة، واكتشاف أول دخول (`mustChangePassword: true`) وإجبار المستخدم على تغيير كلمته السرية عبر مسار مخصص (`/change-password`).
9. **بروتوكول جلسة تعارف الروبوت وحل مشكلة العداد (ESP32 Handshake):**
   - تصميم نظام مصافحة وتعارف مشفر بين يد التحكم `ESP32-S3` والروبوت `ESP32-CAM` يحل مشكلة تعليق الروبوت والعداد القديم بعد إعادة التشغيل وتصفير العداد بأمان.
10. **واجهة إدارة المستخدمين الحصرية لـ ROOT (ROOT User Management UI - Part 1):**
   - إنشاء صفحة مخصصة لعرض قائمة المستخدمين بالنظام لحساب الـ ROOT فقط، مع حماية حقيقية بالسيرفر عبر المسار `GET /api/auth/users` ومطابقة تصميم المنصة بالكامل.
11. **واجهة إنشاء مستخدم من ROOT (ROOT Create User UI - Part 2 / المرحلة 4.2):**
   - إضافة زر `Create User` داخل صفحة إدارة المستخدمين، وربطه بالـ API الموجود، وعرض كلمة السر المؤقتة للـ ROOT مرة واحدة داخل حالة النجاح فقط.
12. **تعطيل وتفعيل المستخدم من ROOT (Disable / Enable User - المرحلة 4.3):**
   - إضافة حالة حساب `ACTIVE / DISABLED`، ومنع الدخول والجلسات القديمة للحساب المعطّل، مع زر `Disable / Enable` محمي فعلياً من السيرفر.
13. **إعادة تعيين كلمة السر من ROOT (ROOT Reset Password - المرحلة 4.4):**
   - إضافة Action خاص بالـ ROOT لإعادة تعيين كلمة سر مستخدم موجود، وتوليد كلمة سر مؤقتة جديدة لمرة واحدة مع إبطال جلساته القديمة وإجباره يغيّرها عند أول دخول.
14. **تأسيس Permission Matrix والـ Role-Based Authorization (المرحلة 4.5):**
   - تحويل حماية المسارات الإدارية ومسارات الروبوت من فحص `Admin / Not Admin` إلى صلاحيات واضحة مربوطة بالدور الموجود في الـ Session، مع الحفاظ على نفس الوصول السابق بدون توسيع غير مقصود.
15. **ربط صلاحيات الروبوت الحقيقية بالأدوار (Robot RBAC Integration - المرحلة 4.6):**
   - ربط مسارات قراءة الروبوت الموجودة فعلياً بصلاحية `robot:read`، وإعطاء القراءة لـ `ROOT`, `ADMIN`, `OPERATOR`, و`VIEWER` حسب طبيعة المسارات، بدون إضافة أي مسار تحكم أو صلاحية غير مدعومة.
16. **حماية الوصول إلى صفحات الـ Frontend (Frontend Page Access Guard - المرحلة 4.7):**
   - إضافة Guard مشترك يفحص Session من `GET /api/auth/me`، ويفحص صلاحية الصفحة ROOT-only من الـ Backend نفسه، مع التعامل مع direct URL وLogout وBrowser Back وRefresh بدون تغيير حماية الـ Backend.
17. **إجبار تغيير كلمة السر عند أول دخول (First Login Password Change - المرحلة 4.8):**
   - ربط `mustChangePassword` بالـ Login والـ Page Guard، وإضافة صفحة تغيير كلمة السر، ومنع المسارات المحمية من السيرفر قبل إكمال التغيير.

---


## 📌 شو هو المشروع أصلاً؟
المشروع عبارة عن نظامين شغالين مع بعض بتكامل:
1. **الروبوت (RoboDog):** روبوت ذكي 4 أجرين بتحكم فيه قطع مدمجة (ESP32) عن بُعد وبتحرك حسب الأوامر.
2. **المنصة وموقع التحكم (AEGIRON):** موقع وسيرفر ويب (Dashboard + Backend) للمسؤول عشان يشوف حالة الروبوت، الكاميرا، والبطارية، ويتحكم فيه بأمان عالي.

---

## 1️⃣ الشرح الأول: قصة تسجيل الدخول والـ Session بموقع الويب
### (شرح من الصفر لواحد ما بعرف شو يعني برمجة)

### شو المشكلة بالأساس؟
الإنترنت بطبيعته "بنّاس" (Stateless)! السيرفر زي موظف بنك كل ثانية بفقد الذاكرة؛ كل ما تكبس كبسة على الشاشة أو تطلب صفحة، السيرفر بنسى إنت مين وبرجع يسألك: *"مين إنت يا خوي وشو بصمتك؟"*. لو بدنا نسأله عن الباسورد بكل كبسة ما حدا بستخدم الموقع!

### شو يعني Session (جلسة)؟
تخيل حالك رحت على مسبح أو مدينة ألعاب كبيرة:
1. **تسجيل الدخول (Login):** أول ما تفوت من الباب، بتفرجي هويتك وبتدفع (بتدخل اسم المستخدم وكلمة السر الصح).
2. **إنشاء الجلسة ولبس الإسوارة (Session Token):** لما يتأكد الموظف إنك الزلمة الصح، ما بقلك احفظ رقم هويتك وضل فرجيني إياه؛ بلبس على إيدك **"إسوارة ملونة مختومة"** عليها رقم عشوائي خاص فيك، وبسجل بالدفتر عنده (قاعدة البيانات / Database) إنه: *"صاحب هالإسوارة هو الأدمن وفلان الفلاني، ومسموح يضل لابسها لمدة ساعة بس وبعدين بتنتهي صلاحيتها"*.
3. **الكوكي المحمية (HttpOnly Cookie):** هاي الإسوارة محطوطة داخل جيبك بظرف مختوم ومقفل؛ يعني حتى متصفح الإنترنت ما بقدر يمد إيده أو يسرقها بأي كود خبيث.
4. **الحارس عالباب (Middleware):** هسا وإنت جوا، كل ما تروح على أي لعبة أو بدك تشوف معلومات الروبوت (المسارات المحمية)، في حارس واقف عالباب. بمد عينه على إسوارتك وبشيك بالدفتر:
   - الإسوارة موجودة وأصلية؟ ✅
   - ما انتهت مدتها؟ ✅
   - مش ملغية أو مقصوصة؟ ✅
   - الزلمة رتبته **أدمن (Admin)**؟ ✅
   - **النتيجة:** تفضل يا باشا (`200 OK`)!
   - لو الإسوارة مش معك أو منتهية؟ بقلّك: *"ممنوع تفوت ارجع عالبوابة وسجل دخول"* (`401 Unauthorized`).
   - لو رتبتك مش أدمن؟ بقلّك: *"هاي الغرفة للمدير بس"* (`403 Forbidden`).

خلينا نمشيها بنفس طريقتك:
أول إشي، **صح**: السيرفر أصلًا الـHTTP عنده Stateless، يعني كل Request بالنسبة إله طلب جديد.
بس مش بالضرورة كل مرة السيرفر يقول:

> "مين إنت؟ أعطيني الباسورد."

هو فعليًا بقول:

> "أعطيني دليل إنك إنت الشخص اللي عمل Login."

وهون بتيجي **الـSession**.

### شو بصير أول ما تعمل Login؟

إنت تبعث:

```
```

```
username
password
```

السيرفر يتأكد:

```
```

```
username صح؟
password صح؟
```

إذا صح، هون **السيرفر بعمل Session إلك**.
مثلاً بشكل مبسط:

```
```

```
Session:
    token = "عشوائي طويل جدًا"
    user = Mohammad
    role = ADMIN
    expiresAt = 10:30
    revokedAt = null
```

**مهم جدًا:** مش المقصود إن المتصفح بخزن كل هاي المعلومات.
اللي عند المتصفح غالبًا هو **Session Token داخل Cookie**.
والسيرفر/الداتابيس عنده السجل اللي مربوط بهذا الـToken.
يعني العلاقة تقريبًا:

```
```

```
Browser
   |
   | Cookie: aegiron_session = ABC123...
   |
   v
Server
   |
   v
Database
   |
   └── ABC123 → Mohammad → ADMIN → expiresAt → ...
```

---

### طيب بعدين شو بصير؟

هون الجزء اللي فهمته صح جدًا.
كل مرة تعمل Request، مثل:

```
```

```
GET /api/me
GET /api/robots
GET /api/telemetry
```

المتصفح **ببعت الـCookie تلقائيًا** مع الطلب.
السيرفر يشوف الـSession Token ويعمل تقريبًا:

```
```

```
مين صاحب هالـToken؟
هل الـSession موجودة؟
هل انتهت؟
هل انلغت؟
مين الـuser؟
شو الـrole تبع الـuser؟
```

فبدل ما ترجع تبعث الباسورد كل مرة، صار عندك:

> **أنا بعطيك Token/Session تثبت إنني عامل Login.**

---

### وهون نقطة مهمة جدًا بتاعتك

إنت قلت:

> "وكل مسار بروح عليه بتأكد من رتبتي"

**صح، بس مش كل Route بالضرورة لازم يتأكد من الـRole.**
في عنا طبقتين:

#### أول طبقة: هل أنت مسجل دخول أصلًا؟

هاي `requireAuth`
مثلاً:

```
```

```
GET /api/robots
```

السيرفر أولًا يسأل:

> عندك Session صحيحة؟

إذا لا:

```
```

```
401 Unauthorized
```

يعني:

> "أنا أصلًا مش معتبرك logged in."

---

#### ثاني طبقة: بعد ما عرف مين إنت، هل عندك صلاحية؟

هون مثلًا:

```
```

```
GET /api/auth/users
```

هاي ممكن تكون ROOT فقط.
فالسيرفر يقول:

```
```

```
Session صحيحة؟ ✅
مين المستخدم؟ Mohammad
شو الـrole؟ VIEWER
هل VIEWER مسموحله؟ ❌
```

فالنتيجة:

```
```

```
403 Forbidden
```

يعني:

> "أنا عارف مين إنت، وعارف إنك داخل، بس **ممنوع عليك** تعمل هاي العملية."

---

### إذن 401 و403 لازم تحفظ الفرق بينهم

**401 = مش authenticated**
يعني:

> "مين إنت أصلًا؟ ما عندك Login/Session صالحة."

**403 = authenticated لكن مش authorized**
يعني:

> "آه عارف مين إنت، وعارف إنك Admin/Viewer/Operator، بس هاي العملية مش من صلاحياتك."

---

### مثال كامل من أول ما تدخل لحد ما تفتح صفحة

إنت تعمل:

```
```

```
Login
 ↓
username + password
 ↓
Server verifies
 ↓
Session created
 ↓
Session token goes into HttpOnly Cookie
 ↓
Browser now has the cookie
```

بعدها تفتح Dashboard:

```
```

```
Browser
   ↓
GET /dashboard
   ↓
GET /api/auth/me
   ↓
Cookie sent automatically
   ↓
Server checks Session
   ↓
Session valid ✅
   ↓
User = Mohammad
Role = ADMIN
   ↓
Request allowed
```

يء اللي قدرنا نثبته من نظامنا هو أن الـLogin يعطي sessionExpiresAt بعد ساعة تقريبًا.

وفي نقطة مهمة جدًا: الـLogout عندنا مش بس بمسح الـCookie؛ إحنا كمان منلغي الـSession نفسها في قاعدة البيانات عن طريق revokedAt، وبالتالي حتى لو حد معه التوكن القديم، السيرفر برفضه.

فالصورة عندك حاليًا:

Login
   ↓
Session جديدة
   ↓
صلاحيتها ≈ ساعة
   ↓
كل Request يستخدمها
   ↓
إذا انتهت → مرفوضة
   ↓
إذا Logout → بتنلغي فورًا حتى قبل انتهاء الساعة





### شو سالفة "قفل الحساب" (Account Lockout)؟
عشان ما يجي واحد متطفل يقعد يحزر كلمات سر من راسه ويهجم عالموقع:
- إذا انكتب الباسورد **غلط 5 مرات ورا بعض**، النظام بحكي: *"وقّف عندك، في حركة غريبة!"*.
- الحساب **بتجمد وبنقفل أوتوماتيك لمدة 15 دقيقة كاملة**!
- حتى لو المتطفل حط الباسورد الصح بالمحاولة السادسة، السيستم رح يرفضه ويقله: *"حسابك مجمد، استنى ربع ساعة وترجع تحاول"*.




هسا بنيجي على النقطه الثالثه
**حراسة وفحص المسارات عبر الـ Middleware:**
   - برمجة وسيط حماية (`requireAuth`) يفحص إذن الدخول ورمز الجلسة قبل السماح بالوصول لأي مسار أو صفحة محمية بالموقع.


هاي هي **الحارس الفعلي** تبع الـBackend.

احنا حكينا قبل شوي:

```text
Cookie
   ↓
Session Token
   ↓
السيرفر لازم يفحصها
```

هون بالضبط بتيجي:

```text
requireAuth
```

ومكانها:

```text
Aegiron/backend/src/middleware/auth.middleware.js
```

والـREADME موضح إن `requireAuth` هو اللي بفحص الـCookie والجلسة وتاريخ انتهائها قبل ما يسمح للطلب يكمل. 

---

## طيب شو يعني Middleware؟

خلينا نبسطها جدًا.

إنت عندك Route مثل:

```http
GET /api/robots
```

بدل ما نخلي أي حدا يدخل مباشرة:

```text
User
 ↓
/api/robots
 ↓
Database
```

بنحط حارس بالنص:

```text
User
 ↓
/api/robots
 ↓
requireAuth
 ↓
إذا مسموح
 ↓
Controller
 ↓
Database
```

يعني الـMiddleware هو **حاجز بين الـRequest وبين الـRoute**.

---

## طيب `requireAuth` شو بعمل؟

تخيل أنا داخل على:

```http
GET /api/robots
```

المتصفح ببعت:

```text
Cookie:
aegiron_session=ABC123
```

الـ`requireAuth` يستلم الطلب أولًا.

وبفكر تقريبًا:

```text
هل في Session Cookie؟
        ↓
      نعم
        ↓
هل الـToken صحيح؟
        ↓
      نعم
        ↓
هل الـSession موجودة؟
        ↓
      نعم
        ↓
هل انتهت؟
        ↓
     لا
        ↓
مين صاحب الـSession؟
        ↓
هذا المستخدم
        ↓
اسمح للـRoute يكمل
```

---

## طيب لو ما في Cookie؟

مثلاً واحد فتح:

```http
GET /api/robots
```

وما معه Session.

يصير:

```text
Request
   ↓
requireAuth
   ↓
ما في Session
   ↓
401 Unauthorized
```

وخلص.

**الـController تبع `/api/robots` أصلًا ما بوصل إله الطلب.**

---

## طيب لو الـSession موجودة بس منتهية؟

مثلاً:

```text
Session:
expiresAt = 10:00
```

والطلب وصل:

```text
10:05
```

الـMiddleware يرفض:

```text
401 Unauthorized
```

لأنك مش عامل Login صالح حاليًا.

---

## طيب إذا الـSession سليمة؟

هون `requireAuth` ما بوقف الطلب.

بالعكس، **بضيف معلومات المستخدم على الـRequest** عشان اللي بعده يعرف مين إنت.

يعني بصير عندنا شيء مثل:

```js
request.auth.user
```

وفيها معلومات المستخدم.

مثلاً:

```text
user:
    id
    username
    role
```

فبعدين Middleware ثاني ممكن يقول:

```text
مين إنت؟
ADMIN

هل ADMIN مسموحله؟
نعم ✅
```

وهون بندخل بموضوع **Authorization**.

---

# إذن عندنا مرحلتين مختلفات

### Authentication

`requireAuth`

يسأل:

> **إنت مين؟ وهل عندك Session صالحة؟**

إذا لا:

```text
401
```

---

### Authorization

بعد ما عرفنا مين إنت، منسأل:

> **طيب إنت مسموحلك تعمل هاي العملية؟**

إذا لا:

```text
403
```

---

## مثال من مشروعنا

خلينا نحكي:

```http
GET /api/auth/users
```

أول شيء:

```text
Request
 ↓
requireAuth
```

إذا ما معك Session:

```text
401
```

إذا معك Session:

```text
request.auth.user = Mohammad
role = VIEWER
```

بعدها بيجي فحص الصلاحية:

```text
هل VIEWER معه users:view؟
لا ❌
```

فالنتيجة:

```text
403 Forbidden
```

أما ROOT:

```text
Session ✅
Role = ROOT ✅
Permission = users:view ✅
```

فالطلب يكمل.

---

# وفي مشروعنا كمان في شغلة حلوة

إحنا ما اعتمدنا بس على إن الـCookie موجودة.

يعني مش:

```js
if (cookieExists) {
    letHimIn();
}
```

لا.

الـSession نفسها موجودة في قاعدة البيانات، وفيها معلومات مثل وقت الانتهاء وحالة الإلغاء، والـREADME موضح كمان إن الـSessions القديمة ممكن تنرفض حسب حالة الحساب الحالية. 

يعني الحارس فعليًا بسأل السيرفر:

```text
هذا الـToken تبع مين؟
هل الجلسة موجودة؟
هل لسه صالحة؟
هل تم إلغاؤها؟
هل الحساب نفسه ما زال Active؟
```

وبعدين يقرر.

---

## احفظها هيك 😂

```text
Cookie
  ↓
Session Token
  ↓
requireAuth 🛡️
  ↓
"ورجيني إثبات إنك داخل"
  ↓
Session صحيحة؟
   ├── ❌ لا → 401
   │
   └── ✅ نعم
          ↓
       request.auth.user
          ↓
       "مين إنت؟"
          ↓
       Role / Permission
          ↓
       "شو مسموحلك؟"
          ├── ❌ → 403
          └── ✅ → Route يكمل
```

يعني باختصار شديد:

> **`requireAuth` مش مسؤول عن إعطاءك الصلاحية. هو مسؤول أولًا عن التأكد إنك أصلًا مستخدم مسجل دخوله بجلسة صحيحة، وبعدها بسلّم معلوماتك للـmiddleware اللي بفحص الصلاحيات.**

والملف اللي بدنا نفتحه إذا بدنا نفهم **كيف AI كتبها فعليًا سطر بسطر** هو:

```text
Aegiron/backend/src/middleware/auth.middleware.js
```

وبعدها `authorization.middleware.js` عشان نشوف كيف انتقلنا من **"مين إنت؟"** إلى **"شو مسموحلك؟"**.






الخرا الرابع 
شرح توضيحي 

4. **حصر صلاحيات التحكم بالروبوت للمسؤول بس (Admin Only Access):**
   - حماية مسارات وأوامر وبيانات الروبوت الحساسة وجعلها حصراً لرتبة الأدمن (`requireAdmin`) ومنع أي يوزر عادي من اللعب بإعدادات الروبوت.
5. *

6. 
بالزبط، هاي النقطة فكرتها **مش كيف الروبوت بعمل Authentication**؛ فكرتها **مين من مستخدمي الموقع مسموحله يوصل للـRobot API**.

بمرحلتنا الأولى، كنا عاملينها على مبدأ:

```text
User
  ↓
requireAuth
  ↓
requireAdmin
  ↓
Robot Route
```

يعني لازم يتحقق شرطان:

**أولًا: `requireAuth`**

> هل هذا الشخص أصلًا عامل Login وعنده Session صحيحة؟

إذا لا:

```text
401 Unauthorized
```

**ثانيًا: `requireAdmin`**

> طيب بعد ما عرفنا إنه داخل، هل رتبته Admin؟

إذا مثلًا:

```text
role = VIEWER
```

فالطلب ينرفض:

```text
403 Forbidden
```

أما:

```text
role = ADMIN
```

فبكمل الطلب للـRobot Route.

---

### مثال

نفترض في مسار للروبوت:

```http
GET /api/robots
```

واحد مش مسجل دخول:

```text
GET /api/robots
      ↓
requireAuth
      ↓
ما في Session
      ↓
401
```

واحد مسجل دخول، بس:

```text
role = VIEWER
```

يمشي:

```text
GET /api/robots
      ↓
requireAuth ✅
      ↓
requireAdmin ❌
      ↓
403
```

والـAdmin:

```text
GET /api/robots
      ↓
requireAuth ✅
      ↓
requireAdmin ✅
      ↓
Robot Controller
      ↓
200
```

---

### طيب شو يعني "منع أي يوزر عادي من اللعب بإعدادات الروبوت"؟

المقصود إنه ما نعتمد على الواجهة ونقول:

> "ما أظهر زر التحكم لليوزر العادي وخلاص."

لأ، الحماية موجودة **بالـBackend Route نفسه**.

يعني حتى لو الـViewer فتح Terminal وحاول يطلب الـAPI مباشرة:

```http
GET /api/robots
```

السيرفر نفسه بوقفه إذا ما معه الصلاحية.

وهذا هو الأساس الأمني.

---

### وفي نقطة مهمة جدًا بخصوص مشروعنا الحالي

**هاي كانت طريقة الحماية القديمة/الأولى.**

بعدها إحنا طورناها في Phase 4.5 إلى **Permission-based authorization**، وبعدها ربطنا Robot routes بـ:

```text
robot:read
```

بدل مجرد:

```text
requireAdmin
```

والحالي حسب الـREADME:

```text
ROOT     → robot:read ✅
ADMIN    → robot:read ✅
OPERATOR → robot:read ✅
VIEWER   → robot:read ✅
USER     → لا
```

وبالتالي الـRobot صار مبني على **Permission** بدل "Admin أو لا".  

يعني لو بدنا نفهمها زمنيًا:

```text
نسخة أولى:
requireAuth
    ↓
requireAdmin
    ↓
Robot

بعد التطوير:
requireAuth
    ↓
requirePermission("robot:read")
    ↓
Robot
```

فهاي النقطة اللي بالـREADME بتحكي عن **الأساس الأولي**، وبعدها إحنا عملنا عليها تطوير أكبر.

















### شو سالفة تسجيل الخروج (Logout) وقصة "الرجوع بالمتصفح" (Browser Back)؟

#### شو المشكلة؟
هسا صار عنا تسجيل دخول ممتاز، بس ظلت نقطة جوهرية: تخيل حالك طلعت من مدينة الألعاب وقصّيت الإسوارة، بس ظلت البوابة مفتوحة وإنت قدرت ترجع لورا (Browser Back) وتفوت جوا بدون ما حدا يشيك على الإسوارة بالدفتر! لو بس بنوديك على صفحة تسجيل الدخول بالواجهة (Frontend)، وبنترك الجلسة شغال بالسيرفر والكوكي بالمتصفح، أي واحد برجع بزر المتصفح لورا (Browser Back) رح يضل يقدر يشوف صفحة الـ Dashboard والبيانات المحمية!

#### كيف حليناها؟
1. **إلغاء وإبطال الجلسة بالسيرفر (`revokeSession`):** لما يكبس المستخدم على زر تسجيل الخروج (Logout)، الواجهة بتبعث طلب `POST /api/auth/logout` مع `credentials: "include"`. السيرفر بروح فوري لدفتر الجلسات بقاعدة البيانات (جدول `auth_sessions`) وبحط ختم `revokedAt` بتاريخ اللحظة (يعني الإسوارة انقصت وبطلت صالحة بالأصل).
2. **حذف الـ Cookie من المتصفح (`clearCookie`):** السيرفر برجع استجابة تمسح الـ Cookie `aegiron_session` وتحدد تاريخ انتهائها بالماضي (سنة 1970)، عشان المتصفح يتخلص منها فوراً.
3. **التحقق الحقيقي من الجلسة بالواجهة (`verifySession`):** بالواجهة في ملف [sidebar.js](file:///home/oweidat/Downloads/this_the_project_before_edit/Aegiron/frontend/assets/js/components/sidebar.js)، ربطنا زر `sidebar-logout-button` لطلب الخروج، وصرنا عند تحميل أي صفحة محمية وعند حدث الرجوع بالمتصفح (`pageshow`) نبعث فحص فوري لـ `GET /api/auth/me`. إذا كانت الجلسة ملغية بالسيرفر، السيرفر برجع `401 Unauthorized` ففوراً الواجهة بتحول المستخدم لصفحة تسجيل الدخول (`index.html`)، وهيك حلينا المشكلة من الجذر بالسيرفر مش بس حل شكلي بالواجهة!

### شو قصة الانتقال لنظام المتعددين (Multi-User) والأدوار (Roles)؟

#### شو المشكلة بالأساس؟
كان عنا بالنسخة الأولى حساب أدمن واحد بس (`admin`). تخيل شركة حراسة كاملة أو مستشفى فيها مدراء وفنيين وموظفين استقبال، وما عندهم غير مفتاح واحد رئيسي بس كل العالم بتستخدمه! لو الفني بده يشوف حالة الكاميرا بس، رح ياخذ مفتاح المدير العام وممكن يلعب بإعدادات الروبوت أو يحذف بيانات بحسن نية. وعشان هيك كان لازم ننتقل من "حساب مدير واحد" إلى "نظام أدوار متعدد المستويات (Multi-User & Roles Foundation)" عشان كل شخص ياخذ صلاحياته على قد شغله بس!

#### شو هي الأدوار (Roles) الأساسية اللي تم تجهيزها؟
جهّزنا قاعدة البيانات والسيستم ليعرف 4 أدوار رئيسية:
1. 👑 **ROOT (مدير النظام الأعلى):** صاحب أعلى صلاحية بالموقع، وهو المسؤول المباشر عن إدارة المستخدمين وإنشاء الحسابات والصلاحيات مستقبلاً.
2. 🛡️ **ADMIN (مدير العمليات):** إدارة النظام والتشغيل والعمليات الإدارية اليومية بالمنصة.
3. 🎮 **OPERATOR (مشغّل الروبوت):** التفاعل مع الروبوت والتحكم بحركته وأوامره المباشرة مستقبلاً.
4. 👁️ **VIEWER (المراقب):** مشاهدة الشاشات والكاميرات والمؤشرات فقط بدون أي إمكانية للتعديل أو التحكم.

*(ملاحظة: هذه المرحلة تم فيها بناء وتجهيز الأساس المتين بقاعدة البيانات والباك إند، بدون إتاحة واجهات التعديل أو الصلاحيات التفصيلية التي ستنفذ بمراحل لاحقة).*

#### كيف حليناها وجهزنا حساب الـ ROOT بأمان؟
1. **تحديث Schema بقاعدة البيانات (`UserRole` Enum):** وسّعنا الـ Enum بقاعدة البيانات ليشمل الأدوار الجديدة (`ROOT`, `ADMIN`, `OPERATOR`, `VIEWER`, `USER`) وأضفنا حقل التجهيز المستقبلي `mustChangePassword`.
2. **إنشاء حساب الـ ROOT بأمان عالي (Secret via `.env`):** بدون ما نكتب الباسورد بالـ Controller أو الواجهة، أضفنا متغيرات بيئية مشفرة بـ `.env` (`ROOT_USERNAME`, `ROOT_DISPLAY_NAME`, `ROOT_PASSWORD`) وعالجنا الباسورد بنفس آلية التشفير القوية (`hashPassword` / `scrypt`).
3. **الحفاظ على حساب الأدمن القديم (`admin`):** في ملف [seed.js](file:///home/oweidat/Downloads/this_the_project_before_edit/Aegiron/backend/src/scripts/seed.js)، استخدمنا دالة `upsert` لإنشاء وتحديث الحسابين معاً (`ROOT` و `ADMIN`) بدون كسر الحساب القديم أو تغيير بياناته.

### شو قصة إنشاء المستخدمين وكلمة السر المؤقتة وتغيير الباسورد عند أول دخول؟

#### شو المشكلة بالأساس؟
الـ ROOT بعمل User جديد، والسيرفر برجع كلمة سر مؤقتة وبحط `mustChangePassword = true`. المشكلة كانت إن المستخدم بعد ما يسجل دخول بالكلمة المؤقتة كان `login.js` يوديه مباشرة على الـ Dashboard، مع إنه لازم يغيرها أولاً. ما كان في صفحة Change Password بالـ Frontend، والـ Page Guard والسيرفر ما كانوا يمنعوا الوصول الطبيعي قبل التغيير.

#### كيف حليناها؟
1. **مسار إنشاء المستخدمين الحصري للـ ROOT (`POST /api/auth/users`):**
   - المسار محمي بصلاحية إنشاء المستخدمين، ويولد كلمة سر مؤقتة عشوائية. كلمة السر نفسها ما بتنحفظ صريحة؛ السيرفر بخزن الـ Hash فقط وبرجعها مرة واحدة للـ ROOT.
2. **First Login:**
   - Login الناجح برجع `user.mustChangePassword: true` داخل Response، و`login.js` بوجه المستخدم إلى `change-password.html` بدل `dashboard.html`.
3. **Change Password page:**
   - الصفحة بتطلب Current / Temporary Password وكلمة جديدة وتأكيدها، وبتستخدم `POST /api/auth/change-password` الموجود أصلاً.
   - بعد النجاح السيرفر بغير الحالة إلى `mustChangePassword: false`، والواجهة بتتأكد من الحالة وبعدين بتحول المستخدم للـ Dashboard.
4. **Page Access Guard:**
   - إذا المستخدم authenticated وحالته `mustChangePassword: true` وحاول يفتح أي صفحة محمية عادية، الـ Guard برجعه إلى `change-password.html`.
   - صفحة تغيير كلمة السر نفسها مستثناة من هذا التحويل، وبعد إكمال التغيير ما بتسمح للمستخدم يضل فيها وبتوديه للـ Dashboard.
5. **Backend restriction:**
   - السيرفر نفسه بفحص `mustChangePassword` بعد `requireAuth`، وبرفض المسارات المحمية العادية بـ `403 PASSWORD_CHANGE_REQUIRED` قبل إكمال التغيير.
   - `login` و`logout` و`/me` و`change-password` ظلوا شغالين عشان المستخدم يقدر يكمل الـ Flow ويسجل خروجه إذا احتاج.

باختصار:

```text
Temporary Password
→ First Login
→ mustChangePassword = true
→ change-password.html
→ POST /api/auth/change-password
→ mustChangePassword = false
→ Normal Dashboard
```

الفرق مهم: الـ Frontend redirect بوجه المستخدم للمكان الصح، بس الحماية الحقيقية من تجاوز الـ Flow موجودة بالسيرفر نفسه.

### شو قصة واجهة إدارة المستخدمين للـ ROOT (Users List) وإخفاء الزر بالواجهة؟

#### شو المشكلة بالأساس؟
بعد ما صار عنا أدوار بالسيستم وقدر الـ ROOT ينشئ مستخدمين، كيف الـ ROOT بده يشوف قائمة المستخدمين المسجلين حالياً بالنظام وأدوارهم وحالة كلمات السر الخاصة فيهم؟ وبنفس الوقت: هل إخفاء زر "User Management" من القائمة الجانبية (Sidebar) عند غير الـ ROOT يعتبر حماية كافية وقوية للأمان؟

#### كيف حليناها؟ (الفرق بين Frontend Visibility و Backend Authorization)
1. **الحماية الحقيقية بالسيرفر أولاً (`GET /api/auth/users`):**
   - الأمان الحقيقي والقطعي ما بكون بإخفاء الزر بالواجهة (Front-end Security is NO Security!). لو أي مستخدم (مثل `ADMIN` أو `OPERATOR`) عرف رابط الـ API وتجاوز الواجهة أو طلب المسار مباشرة بالـ Terminal، السيرفر رح يفحص الطلب عبر `requireAuth` + `requireRoot` ويرفضه فوراً برمز `403 Forbidden` ورسالة `"Root administrator access required."`.
   - المسار برجع بس البيانات الضرورية للعرض (`id`, `username`, `displayName`, `role`, `mustChangePassword`, `createdAt`, `updatedAt`).
   - **مهم جداً:** مسار الـ API **لا يعيد حقل `passwordHash` ولا أي كلمات سر مؤقتة أو أسرار بالمرة**!
2. **إظهار وإخفاء الباب بالواجهة حسب رتبة المستخدم (`role === "root"`):**
   - بالـ Frontend في [sidebar.html](file:///home/oweidat/Downloads/this_the_project_before_edit/Aegiron/frontend/components/sidebar.html) و [sidebar.js](file:///home/oweidat/Downloads/this_the_project_before_edit/Aegiron/frontend/assets/js/components/sidebar.js)، أضفنا عنصر `User Management` مع الخاصية `data-root-only` وبحالة إخفاء افتراضية (`display: none`).
   - لما يوصل رد `/api/auth/me` وتتأكد الواجهة إن `user.role === "root"`، بيظهر الزر بالقائمة الجانبية تلقائياً. أما باقي الأدوار (`ADMIN`, `OPERATOR`, `VIEWER`) فلا يظهر عندهم الزر بالمرة.
3. **صفحة واجهة المستخدمين (`user-management.html`):**
   - تم إنشاء صفحة جديدة بنفس تصميم ونمط المنصة، تحتوي على جدول تفصيلي يضم: اسم المستخدم، الاسم المعروض، الدور (مع شارات ملونة لكل رتبة)، حالة إجبار تغيير كلمة السر، وتاريخ الإنشاء.
   - في حال كان حقل الاسم المعروض غير معبأ أو فارغ، يتم التعامل معه بسلاسة وعرض (`-`) بدون كسر الواجهة.
   - الكود بالصفحة [user-management.js](file:///home/oweidat/Downloads/this_the_project_before_edit/Aegiron/frontend/assets/js/pages/user-management.js) يفحص صلاحية الـ ROOT من السيرفر عند الفتح، ولو حاول يوزر غير مصرح دخول الصفحة مباشرة بالرابط، بيتم تحويله فوراً لـ `dashboard.html`.

### شو قصة المرحلة 4.2 — زر إنشاء المستخدم للـ ROOT (ROOT Create User UI - Part 2)؟

#### شو المشكلة؟
بالمرحلة 4.1 صار عند الـ ROOT جدول يشوف منه المستخدمين، بس ظل إنشاء المستخدم الجديد يحتاج طلب API يدوي أو دخول مباشر على أدوات المطور. المطلوب هسا كان يكون عنده زر واضح داخل نفس الصفحة، يفتح نموذج مرتب، وينشئ الحساب من مكانه بدون ما نعيد بناء الـ Backend أو نضيف مسار جديد.

#### كيف حليناها؟
1. **زر `Create User` داخل جدول المستخدمين:**
   - أضفنا الزر داخل رأس لوحة `System Users` وبنفس ألوان وأسلوب أزرار المنصة.
   - الزر موجود في صفحة الـ ROOT بعد نجاح فحص الجلسة والصلاحية، لكن هذا الإخفاء للواجهة مش هو الحماية الأساسية.
2. **نموذج Modal بنفس تصميم المشروع:**
   - عند الضغط على الزر بيفتح نموذج فيه `Username` و`Display Name` و`Role`.
   - قائمة الأدوار في الواجهة محصورة فقط بـ `ADMIN` و`OPERATOR` و`VIEWER`، وما فيها خيار `ROOT`.
   - أضفنا فحص للحقول، وحالة تحميل، وتعطيل زر الإرسال أثناء الطلب، ورسائل خطأ، وأزرار `Cancel` و`Close` مع الإغلاق من الخلفية أو زر `Escape`.
3. **استخدام الـ API الموجود:**
   - النموذج ببعث `POST /api/auth/users` الموجود أصلاً بالمرحلة السابقة، وبنفس بيانات المستخدم المطلوبة.
   - بعد نجاح الإنشاء، الواجهة بتعيد جلب `GET /api/auth/users` عشان المستخدم الجديد يظهر في الجدول بدون Refresh كامل للصفحة.
4. **عرض كلمة السر المؤقتة بأمان:**
   - الـ Backend برجع `temporaryPassword` مرة واحدة، والواجهة بتحطها بـ Success state داخل الـ Modal للـ ROOT الحالي فقط.
   - كلمة السر المؤقتة ما بتنحط في `localStorage` أو `sessionStorage`، وما بتنطبع بالـ Console، وما بتنرسل لأي Endpoint ثاني، وما بتنكتب بالـ README.
   - عند إغلاق الـ Modal أو عمل Refresh، بتنمسح من الحالة الحالية وما بترجع تظهر.
5. **الحماية ما تغيّرت:**
   - ما لمسنا `requireRoot` ولا منطق إنشاء المستخدم أو الـ hashing أو `mustChangePassword` في الـ Backend.
   - حتى لو حدا حاول يغير الطلب يدوياً ويرسل `role: ROOT`، الحماية الحقيقية بتظل عند السيرفر وبتمنع الطلب.

#### شو الملفات اللي انعدلت بهاي المرحلة؟

| الملف | شو تغير فيه؟ |
|---|---|
| `Aegiron/frontend/user-management.html` | إضافة زر `Create User`، وModal النموذج، وحقول المستخدم، وحالة النجاح التي تعرض البيانات المطلوبة. |
| `Aegiron/frontend/assets/js/pages/user-management.js` | إضافة validation، وربط `POST /api/auth/users`، وحالات loading/error/success، وتحديث الجدول، وتنظيف كلمة السر المؤقتة عند الإغلاق أو Refresh. |
| `Aegiron/frontend/assets/css/pages/user-management.css` | تنسيق الزر والـ Modal والنموذج وحالات النجاح والخطأ والاستجابة للشاشات الصغيرة بنفس Design System. |
| `README.md` | توثيق المرحلة 4.2 ونتائج الفحوصات وCode Review. |

*(ملفات الـ Backend و`requireRoot` من المراحل السابقة ظلت كما هي؛ استخدمنا الـ API الموجود بدون إضافة Endpoint جديد.)*

#### كيف بتم السيناريو كامل؟
`ROOT`
→ يكبس `Create User`
→ يعبي `Username` و`Display Name` ويختار `OPERATOR` أو دور مسموح
→ السيرفر ينشئ الحساب ويولّد `Temporary Password`
→ الـ ROOT يشوف كلمة السر المؤقتة في Success state فقط
→ المستخدم الجديد يظهر في القائمة و`mustChangePassword` عنده `true`
→ المستخدم يسجل أول دخول بالكلمة المؤقتة
→ النظام بيفرض عليه `Change Password`
→ بعد تغييرها بصير `mustChangePassword` عنده `false`

### شو قصة المرحلة 4.3 — تعطيل وتفعيل المستخدم من ROOT (Disable / Enable User)؟

#### شو المشكلة؟
بعد ما صار الـ ROOT يقدر ينشئ مستخدمين، صار لازم يكون عنده طريقة يوقف حساب مؤقتاً إذا الموظف طلع من الشفت، أو صار في مشكلة بالحساب، أو بدنا نوقف الوصول بدون ما نخسر بياناته. حذف المستخدم (`Delete`) بيمسح الهوية والعلاقات والسجل، وممكن يسبب فقدان معلومات أو يكسر مراجع موجودة بالنظام، وكمان الرجعة عنه صعبة.

#### ليش `Disable` أفضل من `Delete` بإدارة الحسابات؟
لأن التعطيل بوقف الوصول فوراً، بس بخلي المستخدم موجود بقاعدة البيانات وبحافظ على بياناته وسجله وعلاقاته. يعني القرار قابل للرجوع: بنعطّل الحساب وقت الحاجة، وبنرجعه `ACTIVE` لما تنتهي المشكلة، بدون ما نضطر نعيد بناء الحساب أو نخسر تاريخه. عشان هيك هاي المرحلة فيها `Disable / Enable` فقط، وما فيها أي Delete functionality.

#### كيف حليناها؟
1. **حالة الحساب بقاعدة البيانات (`isActive`):**
   - استخدمنا الحقل الموجود أصلاً في `User` باسم `isActive` والمربوط بعمود `is_active`.
   - الحقل `Boolean` واحد فقط، وقيمته الافتراضية `true`؛ عشان المستخدمين الحاليين وحسابات `ROOT`, `ADMIN`, `OPERATOR`, و`VIEWER` يضلوا `ACTIVE` وما ينكسر النظام.
   - الحقل موجود أصلاً في migration إنشاء المستخدمين `20260904000000_create_users`، لذلك ما أضفنا migration ثانية أو طريقة تمثيل ثانية لنفس الحالة.
2. **Endpoint مخصص ومحمي:**
   - أضفنا `PATCH /api/auth/users/:id/status`، والطلب بحدد الحالة من خلال `isActive: false` أو `isActive: true`.
   - المسار محمي بالترتيب `requireAuth` ثم `requireRoot`، يعني الـ ROOT فقط بقدر يغير حالة الحساب.
   - السيرفر برفض محاولة الـ ROOT يعطّل حسابه هو بـ `400 Bad Request` ورسالة واضحة، حتى ما يسكر حاله خارج النظام بالغلط.
3. **منع الدخول للحساب المعطّل:**
   - `login` بفحص حالة الحساب قبل إنشاء أي Session جديدة. إذا الحساب `DISABLED`، الدخول برفضه بـ `401 Unauthorized` وما بتننشأ Session.
   - ما اعتمدنا على إخفاء الزر بالواجهة؛ الحماية الأساسية موجودة بالـ Backend.
4. **التعامل مع الـ Sessions القديمة:**
   - عند التعطيل، تحديث الحالة وإبطال كل الـ Sessions النشطة للمستخدم بصيروا داخل Transaction واحدة.
   - بالإضافة لذلك، `authenticateSession` الموجود أصلاً بفحص `isActive` الحالية كل مرة قبل ما يمرر الطلب، و`requireAuth` برفض أي Session قديمة لم تعد صالحة.
5. **واجهة User Management:**
   - أضفنا عمود `Status` يعرض `ACTIVE` أو `DISABLED`، وAction يعرض `Disable` أو `Enable` حسب الحالة.
   - قبل التعطيل في Confirmation واضح، وبعد الطلب في loading state، وتحديث للصف مباشرة، وSuccess/Error feedback بدون Refresh كامل.
   - زر تعطيل حساب الـ ROOT الحالي ظاهر بحالة disabled كتحسين UX، لكن الرفض الحقيقي موجود بالسيرفر حتى لو انبعت الطلب يدوياً.

#### السيناريو الكامل
```text
Active
↓
ROOT disables account
↓
Disabled
↓
Login rejected
↓
Existing session rejected
↓
ROOT enables account
↓
Active
↓
Login works again
```

#### شو الملفات اللي انعدلت بهاي المرحلة؟

| الملف | شو تغير فيه؟ |
|---|---|
| `Aegiron/backend/src/services/auth.service.js` | إضافة تغيير الحالة بشكل ذري، إبطال الـ Sessions عند `DISABLED`، إرجاع `isActive` مع بيانات المستخدمين، والاستمرار بفحص الحالة عند Login وSession authentication. |
| `Aegiron/backend/src/controllers/auth.controller.js` | إضافة Controller لمسار تغيير الحالة، مع رد واضح لمحاولة ROOT تعطيل نفسه. |
| `Aegiron/backend/src/routes/auth.routes.js` | إضافة `PATCH /api/auth/users/:id/status` وربطه بـ `requireAuth + requireRoot`. |
| `Aegiron/frontend/user-management.html` | إضافة عمود `Status` وعمود `Action` ومنطقة Success/Error feedback داخل الصفحة الحالية. |
| `Aegiron/frontend/assets/js/pages/user-management.js` | عرض الحالة، Confirmation، طلب PATCH، loading/error/success states، وتحديث الصف مباشرة بعد النجاح. |
| `Aegiron/frontend/assets/css/pages/user-management.css` | تنسيق حالات `ACTIVE / DISABLED`، أزرار Disable/Enable، ورسائل العملية بنفس الـ Design System. |
| `README.md` | توثيق المرحلة 4.3، الـ API، الـ Sessions، الواجهة، الفحوصات، وCode Review. |

*(ملفات `schema.prisma` وmigration الأصلية و`requireRoot` تم فحصها؛ ما احتاجت تعديل لأن `isActive` موجود أصلاً والافتراضي `ACTIVE`.)*

#### كيف بتم السيناريو كامل؟
`ROOT`
→ يفتح `User Management`
→ يضغط `Disable` بعد التأكيد
→ السيرفر يغيّر الحالة إلى `DISABLED` ويلغي الـ Sessions النشطة
→ المستخدم ما بقدر يعمل Login، وأي Session قديمة بتنرفض
→ الـ ROOT يضغط `Enable`
→ الحالة بترجع `ACTIVE`
→ المستخدم بقدر يعمل Login من جديد وبياناته السابقة بتظل موجودة

### شو قصة المرحلة 4.4 — إعادة تعيين كلمة السر من ROOT (Reset Password)؟

#### شو المشكلة؟
إذا المستخدم نسي كلمة السر، ما بصير نضطر نفوت مباشرة على قاعدة البيانات أو نغيّر كلمة سره بطريقة يدوية وغير آمنة. وبنفس الوقت، كلمة السر القديمة ممكن تكون لسا شغالة على جهاز ثاني من خلال Session قديمة، فلازم عملية الـ Reset توقف كل الوصول السابق وتسلّم المستخدم كلمة مؤقتة جديدة فقط.

#### كيف حليناها؟
1. **مسار Reset Password محمي للـ ROOT فقط:**
   - أضفنا `POST /api/auth/users/:id/reset-password` وربطناه بـ `requireAuth` ثم `requireRoot`.
   - الـ Backend هو مصدر الحماية الحقيقي؛ الـ `ADMIN` أو أي مستخدم ثاني بواجه `403 Forbidden` حتى لو حاول يبعت الطلب مباشرة من الـ API.
   - ROOT ما بقدر يعمل Reset لحسابه هو من هذا المسار، عشان ما يخرب حسابه عن طريق الخطأ أو يلغي طريق وصوله الحالي.
2. **كلمة سر مؤقتة جديدة لمرة واحدة:**
   - السيرفر بولّد كلمة مؤقتة جديدة باستخدام نفس آلية التوليد الآمنة الموجودة، وبعمل إلها `hash` قبل تخزينها.
   - قاعدة البيانات بتخزن الـ Hash فقط، وبتحدد `mustChangePassword = true`. كلمة السر الصريحة بترجع للـ ROOT مرة واحدة ضمن الـ Response وما بتنكتب بالـ Logs.
   - ما أضفنا حقل جديد ولا طريقة تخزين ثانية؛ استخدمنا `passwordHash` و`mustChangePassword` الموجودين أصلاً.
3. **إبطال الـ Sessions القديمة:**
   - كل الـ Sessions النشطة للمستخدم المستهدف بتنلغي وقت الـ Reset، عشان كلمة السر القديمة أو جلسة مفتوحة على جهاز ثاني ما تظل تعطيه وصول.
   - بعدها المستخدم لازم يسجل دخول بالكلمة المؤقتة الجديدة، وبأول دخول النظام بضل مبيّن إنه لازم يغيّرها.
4. **واجهة User Management:**
   - أضفنا Action باسم `Reset Password` داخل جدول المستخدمين وبنفس الـ Design System.
   - قبل الطلب في Confirmation واضح، وأثناء الطلب في Loading وتعطيل للأزرار، وبعد النجاح بتظهر Success state فيها اسم المستخدم والكلمة المؤقتة وزر `Copy` إذا المتصفح بدعم النسخ.
   - كلمة السر المؤقتة ما بتنحط في `localStorage` أو `sessionStorage`، وما بتنحط بالـ URL أو الـ Console أو README. عند إغلاق الحالة أو عمل Refresh بتنمسح وما بترجع تظهر.
5. **ما غيّرنا المراحل السابقة:**
   - ما غيّرنا منطق `Disable / Enable` أو `requireRoot` أو نظام الـ Sessions الموجود؛ استخدمنا البنية الحالية وأضافينا عملية Reset فقط.
   - ما أضفنا أي `Delete` functionality أو أي مرحلة لاحقة.

#### السيناريو الكامل
```text
User ينسى كلمة السر
↓
ROOT يعمل Reset Password
↓
Temporary Password جديدة
↓
Sessions القديمة تصير غير صالحة
↓
المستخدم يسجل الدخول بالكلمة المؤقتة
↓
mustChangePassword = true
↓
المستخدم يغيّر كلمة السر
↓
Normal Account
```

#### شو الملفات اللي انعدلت بهاي المرحلة؟

| الملف | شو تغير فيه؟ |
|---|---|
| `Aegiron/backend/src/services/auth.service.js` | إضافة Reset آمن يولّد كلمة مؤقتة، يخزن الـ Hash فقط، يفعّل `mustChangePassword`، ويلغي Sessions المستخدم القديمة داخل Transaction. |
| `Aegiron/backend/src/controllers/auth.controller.js` | إضافة Controller لمسار Reset ومعالجة رفض ROOT لعمل Reset لحسابه الحالي. |
| `Aegiron/backend/src/routes/auth.routes.js` | إضافة `POST /api/auth/users/:id/reset-password` مع `requireAuth + requireRoot`. |
| `Aegiron/frontend/user-management.html` | إضافة Action وModal نجاح Reset، وعرض اسم المستخدم والكلمة المؤقتة وزر Copy. |
| `Aegiron/frontend/assets/js/pages/user-management.js` | إضافة Confirmation، الطلب، Loading/Error/Success states، النسخ، وتنظيف كلمة السر من حالة الصفحة عند الإغلاق أو Refresh. |
| `Aegiron/frontend/assets/css/pages/user-management.css` | تنسيق Action وSuccess state وزر Copy بنفس الـ Design System الحالي. |
| `README.md` | توثيق المرحلة 4.4 والـ API والحماية وإبطال الجلسات ونتائج الفحوصات وCode Review. |

*(ما احتجنا تعديل `schema.prisma` أو Migration جديدة؛ الحقول الحالية `passwordHash` و`mustChangePassword` وجدول `AuthSession` كانوا كافيين للعملية.)*

#### كيف بتم السيناريو كامل؟
`ROOT`
→ يفتح `User Management`
→ يضغط `Reset Password` ويؤكد العملية
→ السيرفر يولّد Temporary Password جديدة ويخزّن الـ Hash فقط
→ السيرفر يلغي Sessions المستخدم القديمة ويحدد `mustChangePassword = true`
→ الـ ROOT يشوف الكلمة المؤقتة مرة واحدة فقط داخل Success state
→ المستخدم يسجل دخول بالكلمة المؤقتة
→ النظام يفرض عليه `Change Password`
→ بعد تغييرها بترجع حساباته للاستخدام الطبيعي

### شو قصة المرحلة 4.5 — تأسيس Permission Matrix والـ Role-Based Authorization؟

#### شو المشكلة؟
كان عنا أدوار واضحة (`ROOT`, `ADMIN`, `OPERATOR`, `VIEWER`)، بس حماية بعض المسارات كانت بتحكي بشكل عام: *هذا Admin أو مش Admin*. هاي الطريقة بتشتغل بالبداية، بس مع زيادة الوظائف بصير صعب نعرف بالضبط أي دور مسموحله يعمل أي شغلة، وممكن بالغلط نوسع صلاحية دور أكثر من اللازم.

#### شو الفرق بين الـ Role والـ Permission؟
ببساطة:
- **Role** هي هوية المستخدم الوظيفية، مثل `ROOT` أو `ADMIN` أو `OPERATOR` أو `VIEWER`.
- **Permission** هي العملية المحددة اللي مسموح يعملها المستخدم، مثل `users:view` أو `robot:read`.

يعني العلاقة صارت:
```text
المستخدم معه Role
↓
الـ Role مربوط بمجموعة Permissions
↓
المسار المحمي بفحص الـ Permission المطلوبة
```

#### كيف حليناها؟
1. **استخرجنا الـ Matrix من المسارات الموجودة فعلياً:**
   - مسارات User Management الحالية هي: عرض المستخدمين، إنشاء مستخدم، تغيير حالة المستخدم، وReset Password؛ وكلها خاصة بالـ ROOT.
   - مسارات الروبوت الموجودة حالياً هي ثلاثة مسارات قراءة: قائمة الروبوتات، حالة النظام، وآخر Telemetry؛ وظلت صلاحيتها للـ `ADMIN` والـ `ROOT` مثل ما كانت مع `requireAdmin`.
   - ما أضفنا صلاحية `robot:control` لأنه ما في Route تحكم موجود فعلياً، وما وسّعنا وصول `OPERATOR` أو `VIEWER` لمجرد إن أسماء الأدوار موجودة.
2. **Permission constants واضحة:**
   - `users:view` لمسار `GET /api/auth/users`.
   - `users:create` لمسار `POST /api/auth/users`.
   - `users:status` لمسار `PATCH /api/auth/users/:id/status`.
   - `users:reset-password` لمسار `POST /api/auth/users/:id/reset-password`.
   - `robot:read` لمسارات قراءة الروبوت الثلاثة الحالية.
3. **مصفوفة صلاحيات المرحلة 4.5 وقتها:**

| الـ Role | الـ Permissions الفعلية | المسارات التي بتستخدمها |
|---|---|---|
| `ROOT` | `users:view`, `users:create`, `users:status`, `users:reset-password`, `robot:read` | كل مسارات User Management الحالية + مسارات قراءة الروبوت |
| `ADMIN` | `robot:read` | قائمة الروبوتات، System Status، Latest Telemetry |
| `OPERATOR` | ما في Permission مرتبطة بمسار Role-protected موجود حالياً | ما في Robot control Route موجود بهذه المرحلة |
| `VIEWER` | ما في Permission مرتبطة بمسار Role-protected موجود حالياً | ما في Route قراءة مفعّل لهذا الدور حالياً ضمن الصلاحيات السابقة |
| `USER` القديم | ما في Permissions | لا يوجد وصول لمسارات Role-protected |

   - مسارات `/api/auth/me` و`/api/auth/logout` و`/api/auth/change-password` بتظل محمية بـ `requireAuth` لأنها عمليات خاصة بأي مستخدم مسجل دخوله، مش صلاحيات إدارية حسب الدور.
   - ملاحظة: جزء صلاحيات Robot في هذا الجدول كان يمثل نهاية المرحلة 4.5 قبل ما نعمل Integration الفعلي في المرحلة 4.6. المصفوفة الحالية لمسارات الروبوت موثقة بالتفصيل في قسم المرحلة 4.6 أدناه.
   - `/api/auth/login` و`/api/health` مسارات عامة، لذلك ما دخلناها في Permission Matrix.
4. **Middleware عام وقابل للتوسع:**
   - أضفنا `requirePermission(permission)`، وهو بفحص الدور الموجود داخل `request.auth.user` بعد ما `requireAuth` يجيبه من الـ Session.
   - أضفنا `requireRole(...)` كـ helper عام للحالات اللي تحتاج فحص Role مباشر.
   - `requireAdmin` و`requireRoot` ظلوا موجودين كـ wrappers متوافقة مع الكود القديم، وما صار في كسر لأي import مستقبلي أو سلوك سابق.
5. **الحماية من Privilege Escalation:**
   - الـ Middleware ما بقرأ `role` من `request.body` أو `query` أو `URL`؛ القرار كله مبني على User المرتبط بالـ Session المحققة.
   - إرسال `role: ROOT` يدوياً مع الطلب ما بغيّر صلاحية صاحب الجلسة ولا بمرره لمسار غير مسموح.
   - الـ ROOT مش bypass عام لكل شيء؛ أخذ الصلاحيات المحددة بالـ Matrix بشكل صريح، وهي الصلاحيات الفعلية الموجودة حالياً.

#### شو المسارات اللي تغيرت؟

| المسار | التغيير |
|---|---|
| `Aegiron/backend/src/routes/auth.routes.js` | استبدال `requireRoot` في مسارات User Management بـ `requirePermission` مع Permission مختلفة لكل عملية. |
| `Aegiron/backend/src/routes/robot.routes.js` | استبدال `requireAdmin` في مسارات قراءة الروبوت بـ `requirePermission(PERMISSIONS.ROBOT_READ)`. |
| `Aegiron/backend/src/middleware/authorization.middleware.js` | إضافة Roles وPermissions والـ Matrix و`requirePermission` و`requireRole`، مع إبقاء wrappers القديمة للتوافق. |

*(ما عدّلنا Frontend، وما أضفنا Schema أو Migration؛ هاي مرحلة Backend Authorization foundation فقط.)*

#### كيف بتم السيناريو كامل؟
`Session User`
→ `requireAuth` يتحقق من الجلسة والحساب
→ `request.auth.user.role` يحدد الـ Role الحقيقي
→ `requirePermission` بفحص الـ Permission المطلوبة للمسار
→ إذا مسموح: الطلب بكمل
→ إذا الدور غير مسموح: `403 Forbidden`
→ إذا ما في Session: `401 Unauthorized`

### شو قصة المرحلة 4.6 — ربط صلاحيات الروبوت الحقيقية بالأدوار؟

#### شو المشكلة؟
في المرحلة 4.5 أسسنا نظام الـ Permission Matrix، بس مسارات الروبوت كانت لسه مربوطة عملياً بفكرة `requireAdmin`: يا أدمن يا ممنوع. هذا ما بوضح الفرق بين واحد بده يقرأ حالة الروبوت، وواحد بده يعمل تحكم أو تعديل — خصوصاً إننا لازم نبني الصلاحيات على المسارات الموجودة فعلياً، مش على وظائف مستقبلية من عندنا.

#### شو الفرق بين Robot Authentication وRobot Authorization؟
ببساطة:
- **Robot Authentication:** السيرفر يتأكد مين صاحب الطلب. `requireAuth` بفحص الـ Session والكوكي، وبجيب المستخدم الحالي وحالة حسابه من السيرفر. إذا ما في Session صالحة، النتيجة `401 Unauthorized`.
- **Robot Authorization:** بعد ما عرفنا مين المستخدم، `requirePermission(PERMISSIONS.ROBOT_READ)` بفحص شو مسموح لهذا الدور يعمل. إذا الجلسة صحيحة بس الدور ما معه الصلاحية، النتيجة `403 Forbidden`.

يعني المسار صار يمشي بهذا الترتيب:
```text
Session
↓
Authentication عبر requireAuth
↓
Role من request.auth.user.role
↓
Permission عبر requirePermission
↓
Robot Route
```

#### شو طلع معنا من فحص مسارات الروبوت الحقيقية؟
عملنا Inventory من الكود نفسه، ولقينا 3 مسارات Robot فقط:

| Method | Path | الحماية الحالية | السلوك | الهدف |
|---|---|---|---|---|
| `GET` | `/api/robots` | `requireAuth` + `robot:read` | قراءة قائمة الروبوتات | عرض الروبوتات الموجودة |
| `GET` | `/api/robots/:robotId/system-status` | `requireAuth` + `robot:read` | قراءة حالة النظام والـ Subsystems | متابعة صحة الروبوت |
| `GET` | `/api/robots/:robotId/telemetry/latest` | `requireAuth` + `robot:read` | قراءة آخر Telemetry | متابعة آخر بيانات التشغيل |

وما لقينا حالياً أي API فعلي لـ `Camera` أو `Command` أو `Control` أو `Movement`، وما في أي `POST` أو `PUT` أو `PATCH` أو `DELETE` لمسارات الروبوت. عشان هيك ما أضفنا `robot:control` ولا أي Permission نظرية مش مدعومة بكود موجود.

#### كيف حليناها؟
1. **استخدمنا الـ Permission الموجودة بدل اختراع نظام ثاني:**
   - كل المسارات الثلاثة هي قراءة فقط، فاستعملنا `robot:read` الموجودة من المرحلة 4.5.
   - `ROOT`, `ADMIN`, `OPERATOR`, و`VIEWER` صار معهم صلاحية القراءة.
   - `USER` ما معه أي صلاحية Robot.
2. **انتقلنا من `requireAdmin` إلى Permission-based access:**
   - مسارات الروبوت صارت تستخدم `requirePermission(PERMISSIONS.ROBOT_READ)` بعد `requireAuth`.
   - عرفنا Middleware واحد `requireRobotRead` وأعدنا استخدامه على المسارات الثلاثة، عشان تكون الحماية واضحة وسهلة للمراجعة.
3. **حافظنا على السلوك الإداري الموجود:**
   - `ROOT` و`ADMIN` ظلوا قادرين يقرأوا مسارات الروبوت مثل قبل.
   - توسيع القراءة لـ `OPERATOR` و`VIEWER` كان مقصوداً ومحدوداً بالقراءة، لأن كل الـ endpoints الحقيقية الحالية Read-only.
   - ما وسّعنا أي User Management permission، وما أضفنا تحكم بالروبوت أو تعديل أو حذف.

#### Permission Matrix النهائية لمسارات الروبوت

| Role | Permission | Robot Capability |
|---|---|---|
| `ROOT` | `robot:read` | قراءة قائمة الروبوتات، System Status، وLatest Telemetry |
| `ADMIN` | `robot:read` | قراءة قائمة الروبوتات، System Status، وLatest Telemetry |
| `OPERATOR` | `robot:read` | قراءة قائمة الروبوتات، System Status، وLatest Telemetry |
| `VIEWER` | `robot:read` | قراءة قائمة الروبوتات، System Status، وLatest Telemetry |
| `USER` | لا يوجد | لا وصول لمسارات الروبوت المحمية |

وبالنسبة لصلاحيات User Management، ظلت مثل المرحلة 4.5: صلاحيات `users:view`, `users:create`, `users:status`, و`users:reset-password` للـ `ROOT` فقط.

#### كيف تأكدنا من الحماية؟
- القرار كله مأخوذ من `request.auth.user.role` بعد التحقق من الـ Session؛ ما بنقرأ Role من `request.body` أو `request.query` أو `request.params`.
- إرسال `role=ROOT` من الـ query مع Session لمستخدم `USER` ظل يرجع `403`، وما عمل Privilege Escalation.
- ما في Shortcut من نوع `ROOT bypasses everything`; الـ ROOT داخل الـ Matrix بصلاحيات واضحة ومراجعة.
- ما أضفنا Frontend Permissions UI، ولا Schema أو Migration؛ التغيير Backend Authorization فقط.

#### كيف فحصناها؟
1. فحصنا Syntax لسكربت الاختبار وملفات Middleware وRoutes، وكلها مرت بدون أخطاء.
2. شغّلنا `/tmp/aegiron-phase46-test.mjs` فعلياً:
   - `ROOT`, `ADMIN`, `OPERATOR`, و`VIEWER` أخذوا `2xx` على المسارات الثلاثة.
   - `USER` أخذ `403 Forbidden`.
   - الطلب بدون Session أخذ `401 Unauthorized`.
   - محاولات تزوير Role من `body/query/params` ما غيّرت القرار.
   - Inventory أكد وجود 3 `GET` فقط، بدون command/control mutation route.
   - النتيجة: `6/6 Robot RBAC groups passed`.
3. شغّلنا Regression للمراحل السابقة:
   - Authorization/Permission Matrix regression: `8/8` مجموعات ناجحة.
   - Phase 4.3: `13/13` اختبار ناجح.
   - Phase 4.4: `10/10` اختبارات ناجحة.

*(ملاحظة: نتائج Phase 4.5 القديمة كانت قبل ربط قراءة الروبوت للأدوار `OPERATOR` و`VIEWER`. Phase 4.6 حدّثت هذا الجزء فقط بناءً على Inventory الحقيقي للمسارات، بينما بقيت صلاحيات User Management كما هي.)*

### شو قصة المرحلة 4.7 — Frontend Page Access Guard؟

#### شو المشكلة؟
الـ Backend كان محمي صح، بس أي شخص بقدر يكتب رابط صفحة محمية مباشرة بالمتصفح، والواجهة ما كان عندها Guard مشترك واضح لكل الصفحات. كمان كان لازم نفرّق بين حالتين:
- واحد مش مسجل دخول أصلاً، وهذا لازم يرجع على Login.
- واحد مسجل دخول بس بحاول يفتح صفحة مش مسموحله فيها، وهذا لازم يرجع على Dashboard، مش على Login.

#### شو الفرق بين Frontend Page Guard وBackend Authorization؟
ببساطة:
- **Frontend Page Guard:** بترتّب تجربة المستخدم وبتمنعه من رؤية الصفحة الغلط أو يضل على شاشة قديمة بعد Logout.
- **Backend Authorization:** هو القرار الأمني الحقيقي؛ السيرفر نفسه بفحص الـ Session والـ Role/Permission قبل كل API.

يعني القاعدة هي:
> الواجهة بتمنع المستخدم من الوصول للمكان الغلط وتجعل التجربة مرتبة، بس القرار الأمني الحقيقي بظل بالسيرفر.

#### Page Inventory — شو الصفحات الموجودة فعلياً؟
قرأنا كل صفحات `Aegiron/frontend/` وصنّفناها حسب استخدامها الحالي:

| الصفحة | النوع | الحماية المطلوبة | API/Permission خلفها |
|---|---|---|---|
| `index.html` | Public | لا تحتاج Login؛ صفحة الدخول | `POST /api/auth/login` عند الإرسال |
| `dashboard.html` | Protected | Session صالحة + `mustChangePassword: false` | لا يوجد Page-specific Permission حالياً |
| `live-monitoring.html` | Protected | Session صالحة + `mustChangePassword: false` | لا يوجد Page-specific Permission حالياً |
| `alerts.html` | Protected | Session صالحة + `mustChangePassword: false` | لا يوجد Page-specific Permission حالياً |
| `telemetry.html` | Protected | Session صالحة + `mustChangePassword: false` | لا يوجد Page-specific Permission حالياً |
| `system-status.html` | Protected | Session صالحة + `mustChangePassword: false` | لا يوجد Page-specific Permission حالياً |
| `detection-details.html` | Protected | Session صالحة + `mustChangePassword: false` | لا يوجد Page-specific Permission حالياً |
| `user-management.html` | ROOT-only / Permission-restricted | Session صالحة + `mustChangePassword: false` + Permission `users:view` | `GET /api/auth/users`، والـ Backend Matrix بتحصرها بالـ ROOT |
| `change-password.html` | First Login only | Session صالحة + `mustChangePassword: true` | `POST /api/auth/change-password` |

كل الصفحات المحمية فعلياً فيها Sidebar، لذلك دخلت تحت الـ Guard المشترك. ما أضفنا restrictions نظرية لصفحات ما إلها Permission مستقلة بالكود الحالي.

#### كيف حليناها؟
1. **Guard مشترك داخل `sidebar.js`:**
   - عند فتح أي صفحة فيها Sidebar، الواجهة بتطلب `GET /api/auth/me` مع `credentials: "include"` و`cache: "no-store"`.
   - `401 Unauthorized` أو عدم وجود User → `index.html`.
   - إذا الـ Session صحيحة والحالة `mustChangePassword` صارت `false`، الصفحة العامة المحمية بتفتح لكل الأدوار الموجودة حالياً.
   - إذا الحالة `true`، الواجهة بتحول المستخدم إلى `change-password.html` بدل ما تعرض التطبيق الطبيعي.
2. **فحص Permission حقيقي لصفحة User Management:**
   - أضفنا على `user-management.html` نقطة فحص `data-page-access-endpoint="/api/auth/users"`.
   - الـ Guard بطلب الـ API الموجود أصلاً؛ إذا رجع `403 Forbidden` لغير ROOT، بحوّل المستخدم إلى `dashboard.html`.
   - إذا رجع `200 OK` للـ ROOT، الصفحة بتكمل تحميل جدول المستخدمين.
   - هيك ما اخترعنا Permission mapping ثاني بالـ Frontend وما اعتمدنا على اسم مستخدم.
3. **التعامل مع الـ Sidebar:**
   - عنصر `User Management` الموجود أصلاً وعليه `data-root-only` بظل مخفي لغير ROOT لتحسين التجربة.
   - هذا الإخفاء مش Security؛ الـ direct URL محمي بفحص Backend Permission، والـ API نفسه محمي على السيرفر.
4. **Browser Back وRefresh:**
   - صفحات الـ Frontend المحمية تبدأ بحالة `checking`، والـ App shell بظل مخفي لحد ما يخلص فحص الـ Backend.
   - عند رجوع صفحة من Back/Browser Cache (`pageshow` مع `persisted`) بنعيد فحص `/me` من السيرفر.
   - بعد Logout بنستخدم `location.replace("index.html")`، وأي صفحة قديمة ترجع بالـ Back أو Refresh بتنرفض إذا الـ Session ملغية.
5. **توافق User Management:**
   - `user-management.js` صار ينتظر نتيجة الـ Guard المشتركة ويأخذ User ID من `/me`، بدل ما يعيد فحص Role محلي منفصل.
   - ما تغيرت عمليات Create أو Disable/Enable أو Reset Password.

#### كيف بتم السيناريو كامل؟
```text
Unauthenticated
↓
أي صفحة محمية
↓
GET /api/auth/me -> 401
↓
Redirect إلى index.html

Authenticated
↓
صفحة عادية
↓
Access granted

Authenticated غير ROOT
↓
user-management.html
↓
GET /api/auth/users -> 403
↓
Redirect إلى dashboard.html

ROOT
↓
user-management.html
↓
GET /api/auth/users -> 200
↓
Access granted
```

#### كيف فحصناها؟
1. شغّلنا Chrome headless فعلياً عبر `/tmp/aegiron-phase47-browser-test.mjs`، والنتيجة:
   - Unauthenticated → Dashboard: Redirect إلى Login.
   - ROOT / ADMIN / OPERATOR / VIEWER → Dashboard: Access granted.
   - ADMIN / OPERATOR / VIEWER → User Management: `403` من الـ Permission probe ثم Redirect إلى Dashboard.
   - ROOT → User Management: Access granted بعد `GET /api/auth/users -> 200`.
   - Unauthenticated → User Management: Redirect إلى Login.
   - Sidebar link: ظاهر للـ ROOT ومخفي للأدوار الأخرى.
   - Browser Back بعد Logout: ما كشف صفحة محمية.
   - Refresh بعد Logout: رجع إلى Login.
   - النتيجة: `12/12 Browser Page Guard tests passed`.
2. شغّلنا Backend regression بدون أي تعديل على Authorization:
   - Permission Matrix: `8/8`.
   - Robot RBAC: `6/6`.
   - Disable/Enable: `13/13`.
   - Reset Password: `10/10`.
3. فحصنا Syntax للـ Guard وUser Management واختبار Chrome، وكلها مرت بدون أخطاء.

*(ما عدّلنا Backend routes أو Permissions أو Schema أو Migration، وما أضفنا أي Permissions UI أو Role Management UI.)*

---

## 2️⃣ الشرح الثاني: قصة جلسة الروبوت والتعارف (ESP32 Handshake)
### (شرح من الصفر لقطعة التحكم وكيف بتحكي مع الروبوت)

### شو المشكلة الكبيرة اللي كانت زمان؟ (عقدة العداد القديم)
جهاز التحكم (قطعة ESP32-S3 بإيدك) بحكي مع الروبوت (قطعة ESP32-CAM بالروبوت) عبر اللاسلكي:
- بالنسخة القديمة: كانت يد التحكم ترقم الرسائل: رسالة رقم 1، 2، 3 ... وظلت شغالة لحد ما وصلت رسالة رقم **5000**.
- هسا افرض يد التحكم خلص شحنها، أو طفيتها ورجعت شغلتها، أو كبست ريستارت؛ يد التحكم رح تبدأ تعد من الصفر، وتبعت أمر حركة برقم **1**.
- الروبوت شو كان يحكي؟ كان مبرمج: *"أنا واصلني قبل شوي رسالة 5000، كيف هسا جايني رسالة رقم 1؟ أكيد هاي رسالة قديمة مرمية بالجو من زمان ومش رح أسمعها!"*.
- **النتيجة:** الروبوت يعلق ويبطل يستجيب لأي حركة لأن الـ 1 أصغر من 5000! وكان لازم تضطر تطفي الروبوت وتفصل كل الأسلاك عشان يرجع يشتغل!

### كيف حليناها بالجلسة الجديدة؟ (المصافحة الذكية / Handshake)
صرنا نعمل **جلسة تعارف جديدة** أول ما يشتغل جهاز التحكم:
1. **HELLO (مرحبا يا روبوت):** جهاز التحكم بطلع كود عشوائي جديد اسمه `requestId` وببعث للروبوت: *"أنا صحيت هسا وبدي أفتح معك خط"*.
2. **CHALLENGE (التحدي):** الروبوت بطلع كود جلسة جديد اسمه `sessionId` وبرد عليه: *"أهلاً، إذا إنت صاحبي ومعك المفتاح الصح خذ هالتحدي وحله"*.
3. **PROOF (الإثبات):** جهاز التحكم بحل التحدي وببعثه بالاتصال المشفر: *"تفضل هي إثباتي"*.
4. **READY (جاهز):** الروبوت بتأكد من الإثبات، بوقف أي حركة قديمة، وبقله: *"تم التحقق! فتحنا جلسة جديدة، صفر عدادك من رقم 1 وأنا سامعك"*.
5. **ACK (تأكيد الأوامر):** هسا جهاز التحكم ببعث أمر التوقف `S` والروبوت بأكد عليه، وبعدها بتقدر تبعث أحرف الحركة (`F` قدام، `B` ورا، `L` يسار، `R` يمين) والعداد ببلش من 1 طبيعي جداً!
- **النتيجة:** لو تطفي وتشغل يد التحكم 100 مرة باليوم، الروبوت بفتح جلسة جديدة برمشة عين وبكمل شغل ولا بعلق بالمرة.

---

## 3️⃣ مراجعة الكود والتوثيق (Code Review) — كل اشي انعمل بالصورة وين مكانه؟

كل نقطة ظهرت بصورة الإنجازات تم فحصها وتوثيق مكانها بالكود كما يلي:

| النقطة الموجودة بالصورة | شو معناها ووظيفتها | وين مكانها بالكود |
|---|---|---|
| **تسجيل الدخول وإنشاء جلسة بقاعدة البيانات** | التأكد من اليوزر والباسورد وإنشاء سجل جلسة جديد بجدول `auth_sessions`. | `Aegiron/backend/src/services/auth.service.js` (دالة `login`) |
| **إرسال رمز الجلسة داخل Cookie** | إرسال الـ Token بـ Cookie اسمها `aegiron_session` مشفرة ومحمية بـ `httpOnly` و `sameSite: strict`. | `Aegiron/backend/src/controllers/auth.controller.js` (الأسطر 11-17) |
| **التحقق من الجلسة قبل السماح بالمسارات المحمية** | وسيط حماية (Middleware) بفحص الكوكي، بصمة الجلسة، وتاريخ انتهائها قبل تمرير أي طلب. | `Aegiron/backend/src/middleware/auth.middleware.js` (دالة `requireAuth`) |
| **مسار `/me` (أعاد 200 مع جلسة و 401 بدونها)** | مسار يرجع بيانات المستخدم الحالي ووقت جلسته إذا مسجل دخول، ويرفضه لو مش مسجل. | `Aegiron/backend/src/routes/auth.routes.js` و `src/controllers/auth.controller.js` |
| **قفل الحساب وتحديد محاولات الدخول** | قفل الحساب 15 دقيقة بعد 5 محاولات فاشلة، واستخدام `rateLimit` لمنع الهجمات المكررة. | `src/services/auth.service.js` (الأسطر 8-9، 111-125) و `src/routes/auth.routes.js` |
| **قصر الصلاحيات على الأدمن بس** | منع أي مستخدم عادي وحصر جميع مسارات الروبوت للأدمن فقط (`requireAdmin`). | `src/middleware/authorization.middleware.js` و `src/routes/robot.routes.js` |
| **تسجيل الخروج التام وإبطال الجلسة (`/logout`)** | إبطال الجلسة بقاعدة البيانات (`auth_sessions`)، مسح الـ Cookie (`aegiron_session`)، وربط زر Logout والفحص الذكي للجلسة عند `pageshow` بالواجهة. | `Aegiron/backend/src/services/auth.service.js`, `src/controllers/auth.controller.js`, `src/routes/auth.routes.js`, و `Aegiron/frontend/assets/js/components/sidebar.js` |
| **تأسيس نظام الأدوار وحساب الـ ROOT** | توسعة `UserRole` ليشمل `ROOT, ADMIN, OPERATOR, VIEWER` وإضافة حساب ROOT أمني عبر `.env` بالـ `seed.js`. | `Aegiron/backend/prisma/schema.prisma`, `src/scripts/seed.js`, `src/middleware/authorization.middleware.js`, و `.env` |
| **إنشاء المستخدمين وتغيير كلمة السر المؤقتة** | API لـ ROOT فقط (`/users`) لتوليد كلمة مؤقتة عشوائية، وإجبار التغيير عند أول دخول ومسار `/change-password`. | `Aegiron/backend/src/services/auth.service.js`, `src/controllers/auth.controller.js`, `src/routes/auth.routes.js`, `src/middleware/authorization.middleware.js`, و `src/utils/password.js` |
| **واجهة إدارة المستخدمين الحصرية لـ ROOT** | إنشاء مسار `GET /api/auth/users` محمي بالسيرفر (`requireRoot`) وواجهة `user-management.html` تعرض البيانات للـ ROOT وتخفي الزر وتمنع غير المصرحين. | `Aegiron/backend/src/services/auth.service.js` (`listUsers`), `src/controllers/auth.controller.js` (`getUsers`), `src/routes/auth.routes.js`, `Aegiron/frontend/user-management.html`, `assets/js/pages/user-management.js`, `assets/css/pages/user-management.css`, `components/sidebar.html`, و `assets/js/components/sidebar.js` |
| **زر Create User للـ ROOT — المرحلة 4.2** | فتح Modal لإنشاء مستخدم، حصر الأدوار بـ `ADMIN/OPERATOR/VIEWER`، إرسال الطلب للـ API الموجود، عرض كلمة السر المؤقتة داخل Success state وتحديث الجدول بدون Refresh كامل. | `Aegiron/frontend/user-management.html`, `Aegiron/frontend/assets/js/pages/user-management.js`, و `Aegiron/frontend/assets/css/pages/user-management.css` |
| **تعطيل وتفعيل المستخدم — المرحلة 4.3** | إضافة حالة `ACTIVE / DISABLED`، مسار PATCH محمي بـ `requireAuth + requireRoot`، منع Login والجلسات القديمة للحساب المعطّل، ومنع ROOT من تعطيل نفسه، مع تحديث الواجهة مباشرة وبدون Delete functionality. | `Aegiron/backend/src/services/auth.service.js`, `src/controllers/auth.controller.js`, `src/routes/auth.routes.js`, `Aegiron/backend/src/middleware/auth.middleware.js` (التحقق الموجود)، `Aegiron/backend/src/middleware/authorization.middleware.js` (`requireRoot` الموجود)، `Aegiron/frontend/user-management.html`, `assets/js/pages/user-management.js`, و `assets/css/pages/user-management.css` |
| **إعادة تعيين كلمة السر من ROOT — المرحلة 4.4** | إضافة مسار POST محمي لإعادة تعيين كلمة سر مستخدم موجود، توليد Temporary Password جديدة، تخزين الـ Hash فقط، تفعيل `mustChangePassword`، إبطال Sessions القديمة، وعرض الكلمة مرة واحدة بالواجهة مع منع ROOT من Reset حسابه الحالي. | `Aegiron/backend/src/services/auth.service.js`, `src/controllers/auth.controller.js`, `src/routes/auth.routes.js`, `Aegiron/frontend/user-management.html`, `assets/js/pages/user-management.js`, و `assets/css/pages/user-management.css` |
| **Permission Matrix والـ Role-Based Authorization — المرحلة 4.5** | الملف `authorization.middleware.js` صار مصدر تعريف الـ Permissions والـ Role Matrix، وسبب التغيير هو فصل الدور عن العملية المطلوبة. `requirePermission` يستخدمه User Management وRobot routes، بينما `requireAdmin` و`requireRoot` ظلوا wrappers للتوافق مع أي كود قديم. | `Aegiron/backend/src/middleware/authorization.middleware.js`, `Aegiron/backend/src/routes/auth.routes.js`, و `Aegiron/backend/src/routes/robot.routes.js` |
| **Robot RBAC Integration — المرحلة 4.6** | ربط مسارات الروبوت الثلاثة الموجودة فعلياً بصلاحية `robot:read` عبر `requireAuth` ثم `requirePermission`، وإعطاء القراءة للأدوار `ROOT`, `ADMIN`, `OPERATOR`, و`VIEWER` بدون إضافة صلاحية تحكم أو Route جديدة. | `Aegiron/backend/src/middleware/authorization.middleware.js` و `Aegiron/backend/src/routes/robot.routes.js` |
| **Frontend Page Access Guard — المرحلة 4.7** | إضافة Guard مشترك يفحص `/api/auth/me` لكل صفحات الـ Sidebar، ويستخدم `GET /api/auth/users` كفحص Permission حقيقي لصفحة `user-management.html`، مع إخفاء App shell أثناء الفحص وإعادة التحقق عند Browser Back. | `Aegiron/frontend/assets/js/components/sidebar.js`, `Aegiron/frontend/assets/js/pages/user-management.js`, `Aegiron/frontend/assets/css/base.css`, وصفحات الـ Frontend المحمية ذات `data-page-access-state` |
| **First Login / mustChangePassword — المرحلة 4.8** | ربط Response الـ Login بصفحة `change-password.html`، منع Dashboard والصفحات العادية بالـ Page Guard، وإضافة `requirePasswordChangeCompleted` على المسارات المحمية بالسيرفر مع إبقاء `login`, `logout`, `/me`, و`change-password` مستثناة. | `Aegiron/frontend/assets/js/pages/login.js`, `Aegiron/frontend/change-password.html`, `Aegiron/frontend/assets/js/pages/change-password.js`, `Aegiron/frontend/assets/js/components/sidebar.js`, `Aegiron/backend/src/middleware/auth.middleware.js`, `Aegiron/backend/src/routes/auth.routes.js`, و `Aegiron/backend/src/routes/robot.routes.js` |

---

## 4️⃣ كيف تتأكد وتفحص إنو كل هالشغل زبط وشغال 100%؟

تقدر تفحص كل نقطة بنفسك وبكل سهولة بالخطوات التالية:

### الخطوة 1: فحص مسار `/me` بدون تسجيل دخول (تأكد إنه يرفض ويطلع 401)
افتح التيرمينال واكتب هالأمر:
```bash
curl -i http://127.0.0.1:3000/api/auth/me
```
* **النتيجة المتوقعة:** لازم يعطيك `HTTP/1.1 401 Unauthorized` ويقلك رسالة: `"Authentication required."` لأنك ما معك جلسة.

---

### الخطوة 2: فحص تسجيل الدخول الصحيح (Login) وتخزين الكوكي
اكتب أمر تسجيل الدخول بحساب الأدمن:
```bash
curl -i -X POST http://127.0.0.1:3000/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"username":"admin", "password":"<ADMIN_PASSWORD>"}' \
  -c cookies.txt
```
* **النتيجة المتوقعة:**
  1. كود `HTTP/1.1 200 OK`.
  2. سطر برجعلك الكوكي: `Set-Cookie: aegiron_session=...; Path=/api; HttpOnly; SameSite=Strict`.
  3. ملف اسمه `cookies.txt` انحفظت فيه الجلسة تلقائياً.

---

### الخطوة 3: فحص مسار `/me` بالجلسة الصحيحة (تأكد إنه يقبل ويطلع 200)
ابعث نفس الطلب تبع الخطوة 1، بس هالمرة مع ملف الكوكي:
```bash
curl -i http://127.0.0.1:3000/api/auth/me -b cookies.txt
```
* **النتيجة المتوقعة:** لازم يعطيك `HTTP/1.1 200 OK` ويطبعلك بيانات الأدمن:
  ```json
  {
    "user": {
      "id": "...",
      "username": "admin",
      "displayName": "Administrator",
      "role": "admin"
    },
    "sessionExpiresAt": "..."
  }
  ```

---

### الخطوة 4: فحص قفل الحساب (Account Lockout بعد 5 محاولات غلط)
جرب سجل دخول بباسورد غلط 5 مرات متتالية:
```bash
for i in {1..5}; do
  curl -s -X POST http://127.0.0.1:3000/api/auth/login \
    -H "Content-Type: application/json" \
    -d '{"username":"admin", "password":"<WRONG_PASSWORD>"}'
  echo ""
done
```
* **النتيجة المتوقعة:**
  - أول 4 محاولات رح ترفض.
  - بالمحاولة الخامسة رح يتسجل بقاعدة البيانات `failedLoginAttempts: 5` وحقل `lockedUntil` رح يتعبى بوقت بعد 15 دقيقة.
  - لو جربت فورا تدخل بالباسورد الصح رح يرفضك لحد ما تخلص الـ 15 دقيقة!

---

### الخطوة 5: فحص جلسة الروبوت والـ Handshake (ESP32)
1. افتح **Arduino IDE** وافتح ملف `ttyacm(1).ino`.
2. اشبك قطعة `ESP32-S3` وافتح الـ **Serial Monitor** على سرعة 115200.
3. اكبس كبسة الـ **Reset** بالقطعة:
   - رح تشوف فورا طالع عندك على الشاشة:
     ```text
     Sending HELLO...
     Received CHALLENGE...
     Sending PROOF...
     Session Established! READY
     ```
   - هيك بتتأكد 100% إن نظام الجلسة وتصفير العداد اشتغل بنجاح وبدون أي مشاكل!

---

### الخطوة 6: فحص تسجيل الخروج (Logout) وإبطال الجلسة
1. سجل دخول بحساب الأدمن وحافظ على الجلسة بملف `cookies.txt`:
   ```bash
   curl -i -X POST http://127.0.0.1:3000/api/auth/login \
     -H "Content-Type: application/json" \
  -d '{"username":"admin", "password":"<ADMIN_PASSWORD>"}' \
     -c cookies.txt
   ```
2. تأكد إن مسار `/me` شغال وبرجع `200 OK`:
   ```bash
   curl -i http://127.0.0.1:3000/api/auth/me -b cookies.txt
   ```
3. نفذ طلب تسجيل الخروج (`Logout`):
   ```bash
   curl -i -b cookies.txt -c cookies.txt -X POST http://127.0.0.1:3000/api/auth/logout
   ```
   * **النتيجة المتوقعة:** برجع `HTTP 200 OK` ورسالة `"Logged out successfully."` مع ترويسة `Set-Cookie` تاريخ انتهائها سنة 1970 (مسح الكوكي).
4. افحص مسار `/me` مجدداً بعد الـ Logout بنفس الكوكي:
   ```bash
   curl -i -b cookies.txt http://127.0.0.1:3000/api/auth/me
   ```
   * **النتيجة المتوقعة:** برجع `HTTP 401 Unauthorized` برفض قطعي لأن الجلسة أُلغيت.
5. جرب ابعث الـ Session Token القديم نفسه بالـ Header يدويًا:
   ```bash
   curl -i -H "Cookie: aegiron_session=<OLD_TOKEN>" http://127.0.0.1:3000/api/auth/me
   ```
   * **النتيجة المتوقعة:** برجع `HTTP 401 Unauthorized` لأن السيرفر اتأكد من قاعدة البيانات ولقي الجلسة مختومة `revokedAt`.

---

### الخطوة 7: فحص دخول حسابات ROOT و ADMIN والتحقق من الأدوار
1. سجل دخول بحساب الـ ROOT (باستخدام القيم المعرفة بالـ `.env`):
   ```bash
   curl -i -X POST http://127.0.0.1:3000/api/auth/login \
     -H "Content-Type: application/json" \
     -d '{"username":"root", "password":"<ROOT_PASSWORD>"}' \
     -c root_cookies.txt
   ```
   * **النتيجة المتوقعة:** كود `200 OK` ورجوع البيانات بـ `"role":"root"`.
2. افحص مسار `/me` بحساب الـ ROOT:
   ```bash
   curl -i http://127.0.0.1:3000/api/auth/me -b root_cookies.txt
   ```
   * **النتيجة المتوقعة:** كود `200 OK` ورجوع بيانات الـ ROOT الكاملة.
3. سجل دخول بحساب الـ ADMIN القديم لتأكيد عدم انكساره:
   ```bash
   curl -i -X POST http://127.0.0.1:3000/api/auth/login \
     -H "Content-Type: application/json" \
     -d '{"username":"admin", "password":"<ADMIN_PASSWORD>"}' \
     -c admin_cookies.txt
   ```
   * **النتيجة المتوقعة:** كود `200 OK` ورجوع البيانات بـ `"role":"admin"`.

---

### الخطوة 8: فحص سيناريو إنشاء مستخدم جديد وتغيير كلمة السر المؤقتة (Full Flow)
1. سجل دخول بحساب الـ ROOT واحصل على الكوكي:
   ```bash
   curl -i -X POST http://127.0.0.1:3000/api/auth/login \
     -H "Content-Type: application/json" \
     -d '{"username":"root", "password":"<ROOT_PASSWORD>"}' \
     -c root_cookies.txt
   ```
2. قم بإنشاء مستخدم جديد برتبة `OPERATOR`:
   ```bash
   curl -i -b root_cookies.txt -X POST http://127.0.0.1:3000/api/auth/users \
     -H "Content-Type: application/json" \
     -d '{"username":"operator1", "displayName":"Field Operator 1", "role":"OPERATOR"}'
   ```
   * **النتيجة المتوقعة:** كود `201 Created` ورجوع `mustChangePassword: true` و `temporaryPassword`.
3. جرب سجل دخول بالمستخدم الجديد باستخدام كلمة السر المؤقتة:
   ```bash
   curl -i -c op_cookies.txt -X POST http://127.0.0.1:3000/api/auth/login \
     -H "Content-Type: application/json" \
     -d '{"username":"operator1", "password":"<TEMP_PASSWORD>"}'
   ```
   * **النتيجة المتوقعة:** كود `200 OK` مع تنبيه `mustChangePassword: true`.
4. نفذ تغيير كلمة السر إلى كلمة سر جديدة:
   ```bash
   curl -i -b op_cookies.txt -X POST http://127.0.0.1:3000/api/auth/change-password \
     -H "Content-Type: application/json" \
     -d '{"currentPassword":"<TEMP_PASSWORD>", "newPassword":"<NEW_PASSWORD>", "confirmPassword":"<NEW_PASSWORD>"}'
   ```
   * **النتيجة المتوقعة:** كود `200 OK` ورسالة `"Password changed successfully."` مع `mustChangePassword: false`.
5. جرب سجل دخول بكلمة السر المؤقتة القديمة مجدداً:
   * **النتيجة المتوقعة:** برفض قطعي `401 Unauthorized`.
6. سجل دخول بكلمة السر الجديدة:
   * **النتيجة المتوقعة:** كود `200 OK` ودخول طبيعي كامل!

### الخطوة 8.1: فحص إجبار تغيير كلمة السر من الواجهة والسيرفر
1. بعد Login بالكلمة المؤقتة، تأكد إن الرد فيه `user.mustChangePassword: true` وإن المتصفح راح على `change-password.html`.
2. افتح `dashboard.html` مباشرة قبل تغيير كلمة السر؛ لازم الـ Page Guard يرجعك على `change-password.html`.
3. جرب أي API محمي عادي بنفس Session قبل التغيير؛ لازم السيرفر يرجع `403` مع الكود `PASSWORD_CHANGE_REQUIRED`.
4. افتح صفحة تغيير كلمة السر وأرسل الكلمة المؤقتة مع كلمة جديدة وتأكيدها؛ النتيجة المتوقعة `200 OK` و`mustChangePassword: false`.
5. بعد النجاح افتح `dashboard.html` أو اعمل Refresh؛ لازم يشتغل Dashboard طبيعي، ومحاولة Login بالكلمة المؤقتة القديمة لازم تفشل.

---

### الخطوة 9: فحص واجهة إدارة المستخدمين وقراءة قائمة المستخدمين للـ ROOT وحجب الـ ADMIN
1. سجل دخول بحساب الـ ROOT واحصل على الكوكي:
   ```bash
   curl -i -X POST http://127.0.0.1:3000/api/auth/login \
     -H "Content-Type: application/json" \
     -d '{"username":"root", "password":"<ROOT_PASSWORD>"}' \
     -c root_cookies.txt
   ```
2. ابعث طلب قراءة قائمة المستخدمين عبر الـ API المخصص للـ ROOT:
   ```bash
   curl -i -X GET http://127.0.0.1:3000/api/auth/users -b root_cookies.txt
   ```
   * **النتيجة المتوقعة:** كود `200 OK` وترجع قائمة المستخدمين (`admin`, `root`, `operator1`) مع حقولهم غير الحساسة، والتأكد القطعي من عدم وجود `passwordHash` أو `temporaryPassword` بالرد.
3. سجل دخول بحساب الـ ADMIN واحصل على كوكي الأدمن:
   ```bash
   curl -i -X POST http://127.0.0.1:3000/api/auth/login \
     -H "Content-Type: application/json" \
     -d '{"username":"admin", "password":"<ADMIN_PASSWORD>"}' \
     -c admin_cookies.txt
   ```
4. حاول طلب مسار قائمة المستخدمين بحساب الـ ADMIN:
   ```bash
   curl -i -X GET http://127.0.0.1:3000/api/auth/users -b admin_cookies.txt
   ```
   * **النتيجة المتوقعة:** السيرفر برفض الطلب فوري برمز `403 Forbidden` ورسالة `"Root administrator access required."` محققاً الحماية الأكبر بالسيرفر.

### الخطوة 10: فحص المرحلة 4.2 — Create User UI من المتصفح
1. سجل دخول بحساب الـ ROOT وافتح `user-management.html`.
2. تأكد إن زر `Create User` ظاهر، واضغط عليه لفتح الـ Modal.
3. عبّي `Username` و`Display Name` واختار `OPERATOR`، وتأكد إن قائمة الأدوار ما فيها `ROOT`.
4. اضغط `Create User`:
   - لازم يتعطل زر الإرسال أثناء الطلب.
   - لازم تظهر حالة `User Created Successfully` وكلمة سر مؤقتة بدون ما تنكتب أو تنطبع بأي مكان ثاني.
   - لازم يظهر المستخدم الجديد في الجدول بدون Refresh كامل.
5. افحص `localStorage` و`sessionStorage` وتأكد إن كلمة السر المؤقتة مش موجودة فيهم.
6. اعمل Refresh للصفحة وتأكد إن Success state وكلمة السر المؤقتة اختفوا.
7. جرّب نفس `POST /api/auth/users` بحساب `ADMIN`، والنتيجة المتوقعة `403 Forbidden`.
8. اعمل Logout وتأكد إنك رجعت لصفحة الدخول وإن فحص `/api/auth/me` بعده برجع `401 Unauthorized`.

### الخطوة 11: فحص المرحلة 4.3 — Disable / Enable User والـ Sessions القديمة
1. باستخدام Session الـ ROOT الموجودة في `root_cookies.txt`، اقرأ المستخدم وتأكد إن حالته `ACTIVE`:
   ```bash
   curl -i -X GET http://127.0.0.1:3000/api/auth/users -b root_cookies.txt
   ```
2. عطّل المستخدم من خلال المسار المخصص:
   ```bash
   curl -i -X PATCH http://127.0.0.1:3000/api/auth/users/<USER_ID>/status \
     -H "Content-Type: application/json" \
     -b root_cookies.txt \
     -d '{"isActive":false}'
   ```
   * **النتيجة المتوقعة:** `200 OK`، والحالة بترجع `DISABLED`.
3. افحص القائمة أو قاعدة البيانات وتأكد إن السجل نفسه موجود وحالته `isActive = false`، وإن الـ Sessions النشطة للمستخدم انلغت.
4. جرّب Login للمستخدم المعطّل:
   * **النتيجة المتوقعة:** `401 Unauthorized`، بدون إنشاء Session جديدة.
5. استخدم Session قديمة كانت موجودة قبل التعطيل على `/api/auth/me` وعلى مسار محمي آخر:
   * **النتيجة المتوقعة:** `401 Unauthorized` بالطلبين.
6. جرّب نفس PATCH بحساب `ADMIN`:
   * **النتيجة المتوقعة:** `403 Forbidden` لأن تغيير الحالة للـ ROOT فقط.
7. جرّب إن الـ ROOT يعطّل نفسه:
   ```bash
   curl -i -X PATCH http://127.0.0.1:3000/api/auth/users/<ROOT_ID>/status \
     -H "Content-Type: application/json" \
     -b root_cookies.txt \
     -d '{"isActive":false}'
   ```
   * **النتيجة المتوقعة:** `400 Bad Request` مع رفض واضح، وحساب الـ ROOT يظل `ACTIVE`.
8. فعّل المستخدم مرة ثانية:
   ```bash
   curl -i -X PATCH http://127.0.0.1:3000/api/auth/users/<USER_ID>/status \
     -H "Content-Type: application/json" \
     -b root_cookies.txt \
     -d '{"isActive":true}'
   ```
   * **النتيجة المتوقعة:** `200 OK`، والحالة بترجع `ACTIVE`، وبعدها Login الصحيح بشتغل من جديد.
9. اعمل Logout وتأكد إن `/api/auth/me` بعده برجع `401 Unauthorized`.
10. تأكد إن الفحص ما فيه أي `DELETE endpoint` أو `Delete button` أو DELETE request، وإنه ما انحذف أي سجل من جدول `users`.

### الخطوة 12: فحص المرحلة 4.4 — ROOT Reset Password وإبطال الـ Sessions
1. سجل دخول بحساب الـ ROOT وافتح `user-management.html`.
2. تأكد إن Action `Reset Password` ظاهر للمستخدمين، واضغط عليه.
3. وافق على Confirmation العملية، وتأكد إن الزر بصير Disabled أثناء الطلب.
4. تأكد إن الطلب المستخدم هو:
   ```text
   POST /api/auth/users/<USER_ID>/reset-password
   ```
   والنتيجة المتوقعة `200 OK` مع `mustChangePassword: true` وكلمة مؤقتة جديدة بالـ Response.
5. افحص إن الـ Sessions القديمة للمستخدم صارت غير صالحة، وإن كلمة السر القديمة ما بترجع تعمل Login.
6. سجل دخول بالكلمة المؤقتة الجديدة، وتأكد إن الحساب بيفرض `Change Password`.
7. غيّر كلمة السر، وتأكد إن `mustChangePassword` بترجع `false` وإن الدخول بالكلمة النهائية بشتغل بشكل طبيعي.
8. افحص إن كلمة السر المؤقتة ظاهرة داخل Success state مرة واحدة فقط، وإن زر `Copy` بشتغل بالمتصفح الداعم.
9. افحص `localStorage` و`sessionStorage` وتأكد إن الكلمة المؤقتة مش موجودة فيهم، واعمل Close وRefresh وتأكد إنها اختفت.
10. جرّب نفس المسار بحساب `ADMIN`، والنتيجة المتوقعة `403 Forbidden`، وجرّب ROOT يعمل Reset لحسابه والنتيجة المتوقعة `400 Bad Request`.
11. اعمل Logout وتأكد إن `/api/auth/me` بعده برجع `401 Unauthorized`.
12. تأكد إن الفحص ما فيه أي `DELETE endpoint` أو `Delete button` أو DELETE request، وإنه ما انحذف أي سجل من جدول `users`.

### الخطوة 13: فحص المرحلة 4.5 وقت تنفيذها — Permission Matrix والـ Role-Based Authorization
*(هذا الفحص يوثق حالة Permission Foundation قبل Phase 4.6. للفحص الحالي لمسارات الروبوت، استخدم الخطوة 14 لأن `OPERATOR` و`VIEWER` صار معهم `robot:read` للقراءة فقط.)*
1. شغّل اختبار الصلاحيات من Backend:
   ```bash
   cd Aegiron/backend
   node --check /tmp/aegiron-phase45-test.mjs
   node /tmp/aegiron-phase45-test.mjs
   ```
2. افحص الأدوار الأربعة (`ROOT`, `ADMIN`, `OPERATOR`, `VIEWER`) وتأكد إن كل واحد بيوصل فقط للمسارات الموجودة والمسموحة حسب الـ Matrix.
3. افحص إن كل Route محمي بيرجع `200 OK` للدور المسموح، `403 Forbidden` للدور غير المسموح، و`401 Unauthorized` بدون Session.
4. افحص User Management routes الأربعة، ومسارات Robot القراءة الثلاثة، بدون إضافة Routes أو Permissions لوظائف مش موجودة.
5. ابعث `role: ROOT` من `body` أو `query` مع Session `OPERATOR` أو `VIEWER`، وتأكد إن الطلب بضل مرفوض وما بصير أي Privilege Escalation.
6. شغّل Regression checks للمراحل السابقة، وتأكد إن Login و`/me` وLogout وCreate User وDisable وEnable وReset Password ما انكسروا.
7. راجع الـ Backend source وتأكد إن Authorization middleware بقرأ Role من `request.auth.user` فقط، وما فيه Delete functionality أو أي واجهة Permissions جديدة.

### الخطوة 14: فحص المرحلة 4.6 — Robot RBAC Integration
1. شغّل فحص الـ Syntax والاختبار الحقيقي من Backend:
   ```bash
   cd Aegiron/backend
   node --check /tmp/aegiron-phase46-test.mjs
   node /tmp/aegiron-phase46-test.mjs
   ```
2. راجع Inventory مسارات الروبوت وتأكد إن الموجود فعلياً 3 مسارات `GET` قراءة فقط:
   `/api/robots`، و`/api/robots/:robotId/system-status`، و`/api/robots/:robotId/telemetry/latest`.
3. افحص إن `ROOT`, `ADMIN`, `OPERATOR`, و`VIEWER` بيوصلوا للمسارات الثلاثة بـ `2xx`، وإن `USER` بياخذ `403 Forbidden`، والطلب بدون Session بياخذ `401 Unauthorized`.
4. ابعث `role: ROOT` من `body` أو `query` أو `params` مع Session لدور أقل، وتأكد إن القرار بظل مبني على `request.auth.user.role` وما بصير Privilege Escalation.
5. راجع الـ source وتأكد إن ما انضاف أي `POST` أو `PUT` أو `PATCH` أو `DELETE` للروبوت، وما انضافت `robot:control` بدون Route حقيقية تدعمها.
6. شغّل Regression checks للمراحل السابقة وتأكد إن Login و`/me` وLogout وUser Management وDisable/Enable وReset Password ظلوا شغالين.

### الخطوة 15: فحص المرحلة 4.7 — Frontend Page Access Guard
1. شغّل Backend وFrontend حسب الخطوات السابقة، وبعدها شغّل اختبار المتصفح الحقيقي:
   ```bash
   cd Aegiron/backend
   node --check /tmp/aegiron-phase47-browser-test.mjs
   node /tmp/aegiron-phase47-browser-test.mjs
   ```
2. افحص إن `index.html` Public، وإن صفحات Dashboard وLive Monitoring وAlerts وTelemetry وSystem Status وDetection Details محمية بـ `GET /api/auth/me`.
3. جرّب الدخول المباشر إلى `dashboard.html` و`user-management.html` بدون Session، وتأكد إنك بترجع إلى `index.html`.
4. جرّب ROOT على Dashboard وUser Management، وتأكد إن الوصول مسموح وإن رابط User Management ظاهر بالـ Sidebar.
5. جرّب `ADMIN`, `OPERATOR`, و`VIEWER` على Dashboard، وتأكد إن الوصول مسموح وإن رابط User Management مخفي.
6. جرّب نفس الأدوار على `user-management.html` مباشرة، وتأكد إنهم بياخذوا `403` من `GET /api/auth/users` وبيرجعوا إلى Dashboard، بدون تحويلهم إلى Login.
7. اعمل Logout، وبعدها Browser Back وRefresh، وتأكد إن الصفحة المحمية القديمة ما بترجع قابلة للاستخدام.
8. شغّل Backend regression checks للمراحل 4.3 و4.4 و4.5 و4.6 وتأكد إن الـ Authorization الحقيقي ما تغير.

---

## 5️⃣ النتائج الحية الفعلية التي تم تشغيلها والتأكد منها على هذا الجهاز 👁️

تم تشغيل سيناريوهات الفحص الكاملة على السيرفر المحلي وخرجت النتائج التالية مباشرة:

1. **فحص الصحة (Health Check):**
   ```json
   GET /api/health -> 200 OK
   {"status":"ok","service":"aegiron-backend","timestamp":"2026-09-11T22:10:32.545Z"}
   ```

2. **فحص الدخول بحساب الأدمن:**
   ```text
   POST /api/auth/login -> 200 OK
   Set-Cookie: aegiron_session=<SESSION_TOKEN>; Path=/api; HttpOnly; SameSite=Strict
   {"user":{"id":"12b5beee...","username":"admin","displayName":"Administrator","role":"admin"},"sessionExpiresAt":"2026-09-11T23:10:52.966Z"}
   ```

3. **فحص جلب الروبوتات برتبة الأدمن المصرح بها:**
   ```json
   GET /api/robots (مع الكوكي) -> 200 OK
   {"robots":[{"id":"965be2bc-6d8d-4b35-9462-b604273f11ed","code":"AEGIRON-01","name":"AEGIRON Robot 01"}]}
   ```

4. **فحص قفل الحساب بقاعدة البيانات:**
   ```text
   failedLoginAttempts: 5
   lockedUntil: 2026-09-11T22:26:22.181Z (+15 دقيقة)
   ```

5. **فحص تسجيل الخروج وإبطال الجلسة (Logout & Session Revocation Results):**
   ```text
   GET /api/auth/me (قبل الخروج) -> 200 OK
   POST /api/auth/logout -> 200 OK (Set-Cookie: aegiron_session=; Path=/api; Expires=Thu, 01 Jan 1970 00:00:00 GMT)
   قاعدة البيانات (auth_sessions): سجل الجلسة يتحدث بـ revokedAt: 2026-09-12T19:59:35.566Z
   GET /api/auth/me (بعد الخروج) -> 401 Unauthorized
   GET /api/auth/me (باستخدام التوكن القديم مباشرة) -> 401 Unauthorized
   ```

6. **فحص أدوار المستخدمين الحية (ROOT vs ADMIN Role Verification):**
   ```text
   POST /api/auth/login (root) -> 200 OK {"user":{"username":"root","role":"root"}}
   GET /api/auth/me (root) -> 200 OK {"user":{"username":"root","role":"role":"root"}}
   POST /api/auth/login (admin) -> 200 OK {"user":{"username":"admin","role":"admin"}}
   GET /api/auth/me (admin) -> 200 OK {"user":{"username":"admin","role":"admin"}}
   ```

7. **فحص سيناريو إنشاء المستخدمين وكلمة السر المؤقتة (Create User & Temporary Password Results):**
   ```text
   POST /api/auth/users (بواسطة ROOT) -> 201 Created {"user":{"username":"operator1","role":"operator","mustChangePassword":true},"temporaryPassword":"..."}
   POST /api/auth/users (مستخدم مكرر) -> 409 Conflict
   POST /api/auth/users (طلب role=ROOT) -> 400 Bad Request
   POST /api/auth/login (بواسطة كلمة السر المؤقتة) -> 200 OK {"user":{"mustChangePassword":true}}
   POST /api/auth/change-password -> 200 OK {"message":"Password changed successfully.","user":{"mustChangePassword":false}}
   POST /api/auth/login (بكلمة السر القديمة المؤقتة) -> 401 Unauthorized
   POST /api/auth/login (بكلمة السر الجديدة) -> 200 OK {"user":{"mustChangePassword":false}}
   GET /api/auth/me -> 200 OK {"user":{"username":"operator1","role":"operator","mustChangePassword":false}}
   POST /api/auth/logout -> 200 OK (تم إبطال الجلسة ومسح الكوكي بنجاح)
   ```

8. **فحص واجهة ورابط المستخدمين الحصري لـ ROOT (ROOT User Management & Authorization Results):**
   ```text
   GET /api/auth/users (بواسطة ROOT) -> 200 OK
   {"users":[{"id":"...","username":"admin","displayName":"Administrator","role":"admin","mustChangePassword":false,"createdAt":"..."},
            {"id":"...","username":"root","displayName":"Root Administrator","role":"root","mustChangePassword":false,"createdAt":"..."},
            {"id":"...","username":"operator1","displayName":"Field Operator 1","role":"operator","mustChangePassword":false,"createdAt":"..."}]}
   (التحقق: لا يوجد passwordHash ولا temporaryPassword بالرد)
   GET /api/auth/users (بواسطة ADMIN) -> 403 Forbidden
   {"error":{"code":"FORBIDDEN","message":"Root administrator access required."}}
   GET /api/auth/users (بدون جلسة) -> 401 Unauthorized
   ```

9. **فحص المرحلة 4.2 من واجهة المتصفح (ROOT Create User UI Results):**
   ```text
   ROOT -> user-management.html -> 200 OK
   Create User button -> ظاهر ومفعّل
   Role selector -> ADMIN, OPERATOR, VIEWER فقط (بدون ROOT)
   فتح الـ Modal -> ناجح
   Submit أثناء الطلب -> الزر Disabled
   POST /api/auth/users (بواسطة ROOT) -> 201 Created
   Success state -> ظاهر، وTemporary Password معروضة للحالة الحالية فقط
   GET /api/auth/users بعد الإنشاء -> المستخدم الجديد ظهر في الجدول بدون Refresh كامل
   mustChangePassword -> true للمستخدم الجديد
   localStorage -> لا تحتوي Temporary Password
   sessionStorage -> لا تحتوي Temporary Password
   Refresh الصفحة -> Success state وكلمة السر المؤقتة اختفوا
   POST /api/auth/users (بواسطة ADMIN) -> 403 Forbidden
   Logout من الواجهة -> رجوع لصفحة الدخول، ثم GET /api/auth/me -> 401 Unauthorized
   ```

10. **فحص المرحلة 4.3 من الـ API والواجهة (Disable / Enable User Results):**
   ```text
   ROOT -> User Management -> Status column وDisable/Enable actions -> ظاهرة
   مستخدم اختبار جديد -> ACTIVE، وSession صالحة قبل التعطيل
   PATCH /api/auth/users/:id/status {isActive:false} بواسطة ROOT -> 200 OK
   قاعدة البيانات -> المستخدم نفسه بقي موجوداً، والحالة صارت DISABLED
   auth_sessions -> الـ Sessions النشطة للمستخدم صارت 0
   Login للمستخدم المعطّل -> 401 Unauthorized، وبدون Session جديدة
   /api/auth/me بالـ Session القديمة -> 401 Unauthorized
   مسار محمي آخر بالـ Session القديمة -> 401 Unauthorized
   PATCH بواسطة ADMIN -> 403 Forbidden
   ROOT يحاول يعطّل نفسه -> 400 Bad Request (SELF_DISABLE_NOT_ALLOWED)
   PATCH /api/auth/users/:id/status {isActive:true} بواسطة ROOT -> 200 OK
   قاعدة البيانات -> الحالة رجعت ACTIVE
   Login بعد Enable -> 200 OK
   Logout -> 200 OK، وبعده /api/auth/me -> 401 Unauthorized
   Chrome headless UI -> 3/3 اختبارات واجهة ناجحة (Status، Confirmation، Disable/Enable والتغذية الراجعة)
   فحص Delete -> لا يوجد DELETE endpoint أو Delete button أو DELETE request، وما انحذف أي record من users
   ```

11. **فحص المرحلة 4.4 من الـ API والواجهة (ROOT Reset Password Results):**
   ```text
   node --check /tmp/aegiron-phase44-test.mjs -> ناجح
   ROOT Reset Password -> 200 OK، Temporary Password جديدة، وmustChangePassword=true
   قاعدة البيانات -> Hash جديد فقط، بدون تخزين كلمة السر الصريحة، والحساب ظل بنفس حالته
   Sessions القديمة -> انلغت وانرفض /api/auth/me باستخدامها
   كلمة السر القديمة -> 401 Unauthorized، وبدون إنشاء Session جديدة
   كلمة السر المؤقتة الجديدة -> Login ناجح مع mustChangePassword=true
   Change Password عند أول دخول -> 200 OK، والحالة صارت mustChangePassword=false
   Login بالكلمة النهائية -> ناجح بشكل طبيعي
   ADMIN يحاول Reset -> 403 Forbidden
   ROOT يحاول Reset لحسابه -> 400 Bad Request، والـ ROOT Session ظلت سليمة
   Logout -> 200 OK، وبعده /api/auth/me -> 401 Unauthorized
   Backend suite -> 10/10 اختبارات ناجحة
   Chrome headless UI -> 6/6 اختبارات ناجحة (Action، Confirmation، Success state، Copy، التخزين، Close/Refresh، ADMIN، Logout)
   localStorage وsessionStorage -> لا تحتوي Temporary Password
   فحص Delete -> لا يوجد DELETE endpoint أو Delete controller أو Delete button أو DELETE request، وما انحذف أي record من users
   ```

12. **فحص المرحلة 4.5 من الـ Backend وقت تنفيذها (Permission Matrix & Authorization Results):**
   ```text
   node --check /tmp/aegiron-phase45-test.mjs -> ناجح
   ROOT -> User Management routes نجحت، وRobot read routes نجحت
   ADMIN -> Robot read routes نجحت، وUser Management routes رجعت 403 Forbidden
   OPERATOR -> Login و/me نجحوا، وUser Management وRobot routes رجعت 403 Forbidden
   VIEWER -> Login و/me نجحوا، وUser Management وRobot routes رجعت 403 Forbidden
   بدون Authentication -> User Management وRobot routes رجعت 401 Unauthorized
   role: ROOT من body/query -> ما غيّر صلاحيات OPERATOR أو VIEWER
   Permission Matrix suite -> 8/8 مجموعات اختبارات ناجحة
   Phase 4.3 regression -> 13/13 اختبارات ناجحة
   Phase 4.4 regression -> 10/10 اختبارات ناجحة
   Frontend -> ما تم إضافة أي UI أو صفحة Permissions
   ```

13. **فحص المرحلة 4.6 من الـ Backend (Robot RBAC Integration Results):**
   ```text
   node --check /tmp/aegiron-phase45-test.mjs -> ناجح
   node --check /tmp/aegiron-phase46-test.mjs -> ناجح
   authorization.middleware.js وrobot.routes.js -> Syntax ناجح
   Inventory -> 3 Robot GET endpoints قراءة فقط، بدون Camera/Command/Control/Movement route إضافي
   ROOT -> المسارات الثلاثة رجعت 2xx
   ADMIN -> المسارات الثلاثة رجعت 2xx
   OPERATOR -> المسارات الثلاثة رجعت 2xx
   VIEWER -> المسارات الثلاثة رجعت 2xx
   USER -> 403 Forbidden على المسارات الثلاثة
   بدون Authentication -> 401 Unauthorized على المسارات الثلاثة
   body/query/params role forgery -> ما غيّرت صلاحيات Session وما صار Privilege Escalation
   Robot mutation routes -> لا يوجد POST أو PUT أو PATCH أو DELETE
   Robot RBAC suite -> 6/6 مجموعات اختبارات ناجحة
   Authorization/Permission Matrix regression -> 8/8 مجموعات اختبارات ناجحة
   Phase 4.3 regression -> 13/13 اختبارات ناجحة
   Phase 4.4 regression -> 10/10 اختبارات ناجحة
   Frontend -> ما تم إضافة أي Robot Permissions UI أو Role Management UI
   ```

14. **فحص المرحلة 4.7 من المتصفح والـ Backend (Frontend Page Guard Results):**
   ```text
   node --check /tmp/aegiron-phase47-browser-test.mjs -> ناجح
   ROOT -> Dashboard وUser Management مسموحين
   ADMIN -> Dashboard مسموح، وUser Management مرفوض ويرجع إلى Dashboard
   OPERATOR -> Dashboard مسموح، وUser Management مرفوض ويرجع إلى Dashboard
   VIEWER -> Dashboard مسموح، وUser Management مرفوض ويرجع إلى Dashboard
   بدون Authentication -> Dashboard وUser Management يرجعوا إلى index.html
   Sidebar User Management link -> ظاهر للـ ROOT ومخفي لغير ROOT
   Browser Back بعد Logout -> لا يمكن استخدام الصفحة المحمية القديمة
   Refresh بعد Logout -> رجوع إلى Login
   Chrome headless Page Guard suite -> 12/12 اختبارات ناجحة
   Permission Matrix regression -> 8/8 مجموعات اختبارات ناجحة
   Robot RBAC regression -> 6/6 مجموعات اختبارات ناجحة
   Phase 4.3 regression -> 13/13 اختبارات ناجحة
   Phase 4.4 regression -> 10/10 اختبارات ناجحة
   Backend source -> لم تتم إضافة Permissions أو Routes جديدة
   ```

---

### 🛠️ كيف تشغل كل اشي بنفسك مستقبلاً؟ (3 خطوات بس)

لو طفيت جهازك ورجعت بدك تشغل كل اشي من جديد:

1. **تشغيل قاعدة البيانات (Docker):**
   ```bash
   docker start aegiron-postgres
   ```

2. **تشغيل السيرفر الخلفي (Backend):**
   ```bash
   cd Aegiron/backend
   npm run dev
   ```
   *(سيعمل على المنفذ 3000)*

3. **تشغيل واجهة الموقع (Frontend):**
   ```bash
   cd Aegiron/frontend
   python3 -m http.server 5500
   ```
   *(سيعمل على المنفذ 5500)*

---


## 7️⃣ ملاحظة تقنية هامة حول زر تسجيل الدخول في الواجهة (Login Form) ⚠️

في ملف `Aegiron/frontend/assets/js/pages/login.js`، دالة الإرسال مكتوبة حالياً بهذا الشكل:
```javascript
function handleLoginSubmit(event) {
    event.preventDefault();
}
```
**السبب في عدم حدوث أي استجابة عند الضغط على زر "Login" في المتصفح:**
الدالة تقوم بإيقاف الإرسال الافتراضي (`event.preventDefault()`) ولكن لم يُكتب بداخلها بعد كود الاتصال بالباك إند (`fetch('/api/auth/login')`) أو التوجيه لصفحة `dashboard.html`.  
- لرؤية لوحة التحكم مباشرة بالمتصفح، توجه إلى: `http://127.0.0.1:5500/dashboard.html`.
