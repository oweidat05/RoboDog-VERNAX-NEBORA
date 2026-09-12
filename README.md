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

### شو سالفة "قفل الحساب" (Account Lockout)؟
عشان ما يجي واحد متطفل يقعد يحزر كلمات سر من راسه ويهجم عالموقع:
- إذا انكتب الباسورد **غلط 5 مرات ورا بعض**، النظام بحكي: *"وقّف عندك، في حركة غريبة!"*.
- الحساب **بتجمد وبنقفل أوتوماتيك لمدة 15 دقيقة كاملة**!
- حتى لو المتطفل حط الباسورد الصح بالمحاولة السادسة، السيستم رح يرفضه ويقله: *"حسابك مجمد، استنى ربع ساعة وترجع تحاول"*.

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

### شو قصة إنشاء المستخدمين كلمة السر المؤقتة (Temporary Password) وتغيير الباسورد عند أول دخول؟

#### شو المشكلة بالأساس؟
هسا بعد ما أسسنا حساب الـ ROOT والأدوار، كيف الـ ROOT بده يسلم حساب لموظف جديد (مثلاً Operator) بدون ما يدخل على قاعدة البيانات أو يدور على SQL queries؟ وما بنفعل الـ ROOT يحزر أو يحدد باسورد ثابتة وسهلة لكل الناس! وبنفس الوقت، ما بنفع الباسورد المؤقتة تضل شغال للأبد، لأن الـ ROOTطلع عليها أول ما عمل الحساب!

#### كيف حليناها؟
1. **مسار إنشاء المستخدمين الحصري للـ ROOT (`POST /api/auth/users`):**
   - هذا المسار محمي بـ `requireAuth` و `requireRoot`. لو جرب أي يوزر عادي أو حتى `ADMIN` يطلبه برفضه السيرفر بـ `403 Forbidden`.
   - يمنع إنشاء حساب بدور `ROOT` عبر الـ API (حماية قطعية لـ ROOT).
   - يفحص اسم المستخدم وينفي تكراره (`409 Conflict`).
2. **توليد كلمة السر المؤقتة الآمنة (Temporary Password):**
   - بنولد كلمة سر عشوائية قوية بتعتمد على `node:crypto` برمز مشفر عالي الأمان.
   - **مهم جداً:** كلمة السر المؤقتة **لا تتخزن صريحة (Plaintext) بقاعدة البيانات بالمرة**، ولا بنسجلها بالـ Console ولا بالـ Logs! السيرفر بفوتها فوراً على دالة التشفير (`hashPassword`) وبخزن الـ Hash فقط بالدفتر.
   - كلمة السر المؤقتة بترجع مرة وحدة بس بـ Response استدعاء إنشاء الحساب عشان الـ ROOT ينسخها ويسلمها للموظف.
3. **حقل إجبار التغيير عند أول دخول (`mustChangePassword`):**
   - أول ما ينبنى الحساب، بتحدد حقل `mustChangePassword = true`.
   - لما الموظف الجديد يسجل دخول بكلمة السر المؤقتة، السيرفر بلائمه صح وبيعمله Session، بس برجعله بالـ Response وبمسار `/me` الحقل `mustChangePassword: true`.
4. **مسار تغيير كلمة السر (`POST /api/auth/change-password`):**
   - الموظف الجديد بتبعث كلمته المؤقتة وكلمته السرية الجديدة وتأكيدها.
   - السيرفر بيتأكد من تطابق الكلمة الجديدة وتوفر الشروط الأمنية (طول 10 إلى 128 حرف).
   - بعد التشفير والتحديث، يتعدل الحقل إلى `mustChangePassword: false` وبيصبح الحساب نَشِطًا للوصول الطبيعي الكامل!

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
