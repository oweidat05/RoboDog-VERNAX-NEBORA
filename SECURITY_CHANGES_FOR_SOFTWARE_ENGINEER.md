# مذكرة تغييرات الـ Security لشريك الـ Software Engineering

هاي المذكرة بتشرح شو موجود حاليًا بالمشروع من جهة الـ Security، وليش موجود، وشو الأشياء اللي لازم تنتبهلها إذا عدلت على Login أو Users أو Database أو Connection.

الفحص انعمل على الكود الحالي، وعلى git status وgit diff. ضمن مرحلة First Login ما انعمل أي تعديل على قاعدة البيانات أو .env، والحقل `mustChangePassword` الموجود أصلًا هو مصدر الحقيقة للحالة.

## ملاحظة عن حالة Git الحالية

الـ working tree فيه تغييرات موجودة من مراحل سابقة، أهمها:

- auth.middleware.js وauth.routes.js: تأسيس وربط Permission Matrix، وإضافة منع الوصول العادي قبل إكمال تغيير كلمة السر.
- robot.routes.js: ربط قراءة الروبوت بصلاحية robot:read، مع فحص اكتمال تغيير كلمة السر.
- login.js وchange-password.html وchange-password.js: تنفيذ First Login Password Change flow.
- sidebar.js: Page Access Guard وفحص `mustChangePassword` قبل عرض الصفحات العادية.
- README.md: توثيق المراحل السابقة.

فحصت كمان الملفات التالية، وما عملت عليها أي تعديل في هذه المرحلة:

- schema.prisma
- ملفات migrations
- auth.service.js
- auth.controller.js
- password.js
- seed.js
- .env
- ملفات إعداد اتصال قاعدة البيانات والسيرفر

هذا لا يعني إن هاي الملفات مش مهمة؛ بالعكس، هي جزء من الـ Security implementation الموجود حاليًا، لكن ما كان في داعي نغير قاعدة البيانات أو منطق الـ Login الأساسي عشان نستخدم حقل `mustChangePassword` الموجود.

## 1. تغييرات قاعدة البيانات

### شو تغير؟

هاي الحقول والجداول موجودة فعليًا في schema.prisma والـ migrations:

| التغيير | وين موجود؟ | ليش احتجناه؟ | مين يعتمد عليه؟ |
|---|---|---|---|
| password_hash | جدول users وUser.passwordHash | عشان قاعدة البيانات تخزن الـ hash فقط، مش كلمة السر نفسها | password.js وauth.service.js وseed.js |
| is_active | جدول users وUser.isActive، والافتراضي true | عشان نعمل Disable للحساب بدون ما نحذفه من الداتا | Login، authenticateSession، Disable/Enable، User Management |
| role مع enum user_role | 20260911000000_add_user_roles و20260912000100_add_user_roles_root_operator_viewer | عشان نفرّق بين ROOT وADMIN وOPERATOR وVIEWER وUSER | Authorization middleware وكل المسارات المحمية |
| must_change_password | migration 20260912000100_add_user_roles_root_operator_viewer وUser.mustChangePassword | عشان نعرف إن المستخدم لازم يغير كلمة السر بعد Create User أو Reset Password | Create User، Reset Password، /me، /change-password، جدول المستخدمين |
| failed_login_attempts وlocked_until | migration إنشاء جدول users | عشان نوقف محاولات الدخول المتكررة لفترة بعد الفشل | Login وAccount Lockout |
| جدول auth_sessions | migration 20260904000100_create_auth_sessions | عشان الجلسات تكون محفوظة بالسيرفر ونقدر نلغيها عند Logout أو Disable أو Reset Password | Login، Logout، requireAuth، authenticateSession |

### تفاصيل مهمة عن الـ defaults

- أي مستخدم جديد ما بتنحط له قيمة is_active بيكون ACTIVE لأن الـ default هو true؛ وإذا كان مستخدم موجود Disabled، ما بنرجعه Active تلقائيًا.
- القيمة الافتراضية لـ must_change_password هي false حتى ما ينكسر المستخدم القديم.
- الـ role الافتراضي الموجود في قاعدة البيانات هو USER، والـ seed بجهز حساب ADMIN، وبجهز ROOT إذا كانت متغيرات ROOT موجودة في البيئة.
- ما أضفت طريقة ثانية لتمثيل حالة الحساب. الحالة المعتمدة هي isActive فقط.
- AuthSession.user مربوط بالمستخدم مع onDelete: Cascade، لكن ما في Delete User functionality ضمن الشغل الحالي.

### ملاحظة على الـ email

في migration مستقلة اسمها 20260907000000_make_user_email_optional خلت email اختياريًا. هذا التغيير موجود فعليًا في تاريخ قاعدة البيانات، لكنه مش جزء من Permission أو User Management actions الحالية، وما تم تعديله في مهمة التوثيق هاي.

### شو لازم تعرفه إذا عدلت الـ User model؟

إذا غيرت اسم أو معنى أي حقل من الحقول فوق، لازم تراجع معه:

- auth.service.js لأن Login وCreate وDisable وReset بستخدموه.
- auth.middleware.js لأن كل طلب محمي بمر على فحص الجلسة وحالة المستخدم.
- authorization.middleware.js لأن الصلاحية مأخوذة من المستخدم الموجود داخل الجلسة.
- الـ migrations وقاعدة البيانات نفسها.
- اختبارات Login وUser Management وSessions.

وجود AuditLog كعلاقة أو model في الـ schema لا يعني إن مرحلة Audit Logs انعملت؛ ما أضفنا Audit Logs functionality في الشغل الموثق هون.

## 2. كلمات السر والـ Password Flow

### كيف بتنحفظ كلمة السر؟

الملف Aegiron/backend/src/utils/password.js بستخدم scrypt مع salt عشوائي لكل كلمة سر، وبقارن كلمات السر بطريقة آمنة. السيرفر بخزن الناتج في passwordHash فقط.

generateTemporaryPassword() بتولد كلمة مؤقتة عشوائية. الكلمة نفسها ما بتنحفظ كـ plaintext في قاعدة البيانات، وما بتنكتب في الـ logs.

### Create User

- المسار هو POST /api/auth/users.
- الوصول إله من خلال requireAuth وصلاحية users:create، والـ Permission Matrix بتعطيها للـ ROOT فقط.
- الـ Backend بقبل ADMIN وOPERATOR وVIEWER وUSER حسب منطق الخدمة، وبرفض ROOT كـ role من الطلب. واجهة Create User الحالية بتعرض ADMIN وOPERATOR وVIEWER فقط.
- للمستخدم الجديد بتنحفظ كلمة السر كـ hash، وبتنحط mustChangePassword = true.
- الـ Temporary Password بترجع للـ ROOT مرة واحدة ضمن Response حتى يوصلها للمستخدم.

في الواجهة، الـ Temporary Password بتضل بالحالة الحالية للـ Modal/DOM فقط. ما بتنحفظ في localStorage أو sessionStorage، وما بتنحط في URL أو README أو console. لما يتسكر الـ Modal أو تنعمل Refresh، ما بترجع تظهر.

### Change Password

- المسار هو POST /api/auth/change-password.
- المسار محمي بـ requireAuth لأنه كل مستخدم بغير كلمة سره لنفسه.
- السيرفر بعمل hash للكلمة الجديدة، وبعد النجاح بغير mustChangePassword إلى false.
- إذا انبعتت كلمة السر الحالية، السيرفر بتحقق منها قبل التغيير. عند أول دخول بكلمة مؤقتة، الـ flag بكون ظاهر في /me، والعميل لازم يستخدم مسار تغيير كلمة السر.

### First Login / mustChangePassword

- المستخدم الجديد صار ممنوع يدخل التطبيق بشكل طبيعي قبل ما يغير كلمة السر المؤقتة.
- Login الناجح برجع `user.mustChangePassword` من الـ Backend، والواجهة بتوجه المستخدم إلى `change-password.html` إذا كانت القيمة `true`.
- صفحة تغيير كلمة السر بتستخدم `POST /api/auth/change-password` الموجود أصلًا، وبعد النجاح بتتأكد إن `/api/auth/me` رجع `mustChangePassword: false` قبل تحويل المستخدم للـ Dashboard.
- الـ Page Guard بفحص `/api/auth/me`: المستخدم اللي حالته `true` مسموح له بصفحة تغيير كلمة السر فقط، وأي صفحة محمية عادية بترجعه عليها.
- السيرفر نفسه بستخدم `requirePasswordChangeCompleted` بعد `requireAuth` على المسارات العادية، وبرفض تجاوز الـ Flow بـ `403 PASSWORD_CHANGE_REQUIRED`.
- `login` و`logout` و`/me` و`change-password` مستثناة عشان الـ Flow يقدر يكتمل بدون ما نعيد تصميم الـ Session.

الواجهة بتوجه المستخدم للمكان الصح، لكن القرار الأمني الحقيقي موجود بالسيرفر كمان. ما في أي كلمة سر حقيقية مخزنة أو مكتوبة في هذا التوثيق.

### Disable / Enable

- Disable بغير isActive إلى false، وبخلي record المستخدم موجود.
- عند Disable، السيرفر بلغي الجلسات النشطة للمستخدم.
- Login الجديد بفشل للمستخدم المعطل.
- authenticateSession بفحص حالة المستخدم الحالية مع كل طلب، لذلك الجلسة القديمة ما بتضل شغالة.
- Enable برجع isActive إلى true، وبيخلي المستخدم يقدر يسجل دخول من جديد بدون ما تنحذف بياناته.
- السيرفر بمنع الـ ROOT من تعطيل حسابه الحالي.

المسار هو PATCH /api/auth/users/:id/status، وصلاحيته users:status للـ ROOT فقط.

### Reset Password

- المسار هو POST /api/auth/users/:id/reset-password.
- فقط ROOT معه users:reset-password.
- السيرفر بولّد Temporary Password جديدة، بخزن الـ hash فقط، وبحط mustChangePassword = true.
- كل Sessions القديمة للمستخدم المستهدف بتنلغى.
- الـ Temporary Password بترجع مرة واحدة للـ ROOT، وبتظهر في Success state داخل الواجهة مع Copy button.
- ما بتنحفظ في localStorage أو sessionStorage، وما بتظهر بعد إغلاق الـ Modal أو Refresh.
- الـ ROOT الحالي ما بقدر يعمل Reset لحسابه من هذا المسار.

المسار هو POST /api/auth/users/:id/reset-password، وما في Delete endpoint أو Delete action ضمن User Management.

## 3. Roles وPermissions

الـ Role هو هوية المستخدم التنظيمية، مثل ROOT أو OPERATOR. الـ Permission هي العملية المحددة اللي بسمح السيرفر للمستخدم يعملها. القرار النهائي بطلع من role الموجود في request.auth.user.role بعد التحقق من الجلسة؛ ما بنقرأ role من body أو query أو URL.

الـ Matrix الموجودة فعليًا في authorization.middleware.js هي:

| Role | Permissions الموجودة حاليًا |
|---|---|
| ROOT | users:view، users:create، users:status، users:reset-password، robot:read |
| ADMIN | robot:read |
| OPERATOR | robot:read |
| VIEWER | robot:read |
| USER | لا توجد صلاحيات محمية حاليًا |

requireAdmin وrequireRoot ظلوا موجودين كـ backward-compatible wrappers، لكن مسارات الـ User Management والروبوت الحالية مربوطة بالـ requirePermission.

## 4. Sessions وCookies

بعد Login:

1. السيرفر بتحقق من username وكلمة السر وحالة الحساب والـ lockout.
2. بنشئ record في جدول auth_sessions.
3. بنخزن hash للـ session token في قاعدة البيانات، مش الـ token نفسه.
4. بنحط الـ token في Cookie اسمها aegiron_session.

الـ Cookie حاليًا:

- HttpOnly حتى JavaScript ما يقرأها مباشرة.
- SameSite=Strict.
- Secure لما NODE_ENV=production.
- مسارها /api.

عند Logout:

- السيرفر بلغي الـ session في قاعدة البيانات.
- الواجهة بتطلب POST /api/auth/logout وبتنقل المستخدم إلى index.html.

عند كل API محمي، auth.middleware.js بجيب الـ Cookie وبستدعي authenticateSession. هذا الفحص بتأكد من:

- وجود الجلسة.
- إنها مش منتهية أو ملغاة.
- إن المستخدم لسه isActive.

عشان هيك Disable أو Reset Password بقدروا يوقفوا Sessions قديمة، حتى لو الـ Cookie لسه موجودة على جهاز المستخدم.

في الـ Frontend، sidebar.js بعمل GET /api/auth/me مع credentials: "include" قبل السماح بالصفحة، وبعيد الفحص عند Browser Back من cache عبر pageshow. إخفاء الرابط من Sidebar للـ non-ROOT مجرد ترتيب للواجهة؛ الحماية الحقيقية في Backend.

## 5. Login وAccount Lockout

auth.service.js بعمل التالي:

- برفض Login للمستخدم غير الموجود أو غير النشط أو المقفول أو صاحب كلمة السر الغلط.
- بعد عدد محاولات فاشلة محدد، بحط failedLoginAttempts وlockedUntil لفترة مؤقتة.
- عند Login ناجح، بصفر عداد الفشل وبحدث lastLoginAt وبنشئ Session.
- الرسالة العامة عند فشل Login ما بتكشف إذا username موجود أو لا.

إذا عدلت منطق Login، لازم تنتبه إن Disable ما يعتمد على Login فقط؛ لازم يظل فحص isActive موجود داخل authenticateSession كمان.

## 6. Connection وEnvironment

### المتغيرات الموجودة فعليًا

ملف Aegiron/backend/.env موجود، والقيم السرية فيه ما تم نسخها لهذا الملف. أسماء المتغيرات الموجودة هي:

- SERVER_HOST
- SERVER_PORT
- FRONTEND_ORIGIN
- DATABASE_URL
- NODE_ENV
- ADMIN_USERNAME
- ADMIN_DISPLAY_NAME
- ADMIN_PASSWORD
- ROOT_USERNAME
- ROOT_DISPLAY_NAME
- ROOT_PASSWORD

### كيف الاتصال شغال؟

- src/config/database.js بقرأ DATABASE_URL وبوصل PostgreSQL عن طريق Prisma PostgreSQL adapter.
- prisma7.config.ts بستخدم نفس DATABASE_URL للـ Prisma migrations.
- src/server.js بقرأ SERVER_HOST وSERVER_PORT. إذا ما كان في قيمة، الـ default هو 127.0.0.1 و3000.
- src/app.js بطلب FRONTEND_ORIGIN، وبسمح كمان بعناوين localhost:5500 و127.0.0.1:5500. الـ CORS مفعّل مع credentials: true عشان Cookies الجلسة تشتغل.
- ملفات Login وPage Guard والـ User Management الحالية بتبني عنوان الـ Backend على hostname الصفحة مع port 3000.

ما لقيت تعديل غير محفوظ على .env أو إعدادات Database/Server/CORS في git diff الحالي. المهم لشريك الـ Software Engineering يتأكد إن الـ IP/host والـ port المكتوبين في البيئة هم نفسهم المستخدمين فعليًا في ملفات الـ HTML/JS والـ Backend، لأن تغيير العنوان في مكان وتركه مختلف بمكان ثاني ممكن يخلي الاتصال ما يشتغل.

## 7. تأثير التغييرات على Robot API

المسارات الموجودة فعليًا للروبوت هي:

| Method | Path | الحماية الحالية |
|---|---|---|
| GET | /api/robots | requireAuth ثم requirePasswordChangeCompleted ثم robot:read |
| GET | /api/robots/:robotId/system-status | requireAuth ثم requirePasswordChangeCompleted ثم robot:read |
| GET | /api/robots/:robotId/telemetry/latest | requireAuth ثم requirePasswordChangeCompleted ثم robot:read |

بالتالي ROOT وADMIN وOPERATOR وVIEWER بقدروا يقرأوا مسارات الروبوت الحالية، وUSER أو المستخدم غير المسجل ما بقدروا. ما في Robot Control endpoint مضاف ضمن هذا الشغل.

الـ Frontend ممكن يخفي زر أو رابط، لكن الـ Backend هو اللي بقرر إذا الطلب مسموح. إذا انضاف route روبوت جديد، لازم يتحدد له Permission حقيقية قبل ما ينربط بالواجهة.

## 8. تغييرات الـ Frontend المتعلقة بالـ Security

- assets/js/components/sidebar.js: صار يعمل Page Access Guard مشترك، بفحص /api/auth/me، وبفرق بين unauthenticated وforbidden، وبعمل logout، وبعيد الفحص عند Browser Back.
- assets/css/base.css: بخفي محتوى الصفحات المحمية أثناء الفحص أو بعد الرفض حتى ما يظهر المحتوى قبل القرار.
- صفحات dashboard.html وlive-monitoring.html وalerts.html وtelemetry.html وsystem-status.html وdetection-details.html: عليها حالة فحص للصفحة، والمستخدم اللي لازم يغير كلمة سره ما بقدر يفوتها قبل الإكمال.
- change-password.html: الصفحة الوحيدة المسموحة للمستخدم authenticated اللي `mustChangePassword` عنده `true`.
- user-management.html: عليها فحص إضافي لـ GET /api/auth/users، لذلك المستخدم authenticated لكن غير ROOT بتحول للـ Dashboard بدل Login.
- assets/js/pages/user-management.js: بستخدم نتيجة الـ Guard وبيدير Create User وDisable/Enable وReset Password بدون تخزين Temporary Password في browser storage.
- assets/js/pages/login.js: بعمل Login مع credentials: "include" حتى السيرفر يرسل Cookie الجلسة، وبوجه First Login إلى صفحة تغيير كلمة السر.
- assets/js/pages/change-password.js: يرسل Current / Temporary Password والكلمة الجديدة إلى endpoint الموجود، ويتأكد من رجوع `mustChangePassword: false`.
- assets/css/pages/change-password.css: تنسيق صفحة تغيير كلمة السر بنفس ألوان الـ Frontend.
- components/sidebar.html: رابط User Management عليه data-root-only حتى يظهر للـ ROOT فقط. هذا إخفاء واجهة، مش بديل عن حماية الـ API.

## 9. الملفات المهمة

| الملف | ليش مهم؟ |
|---|---|
| Aegiron/backend/prisma/schema.prisma | تعريف شكل بيانات المستخدمين، الأدوار، isActive، mustChangePassword، والـ Sessions |
| Aegiron/backend/prisma/migrations/20260904000000_create_users/migration.sql | إنشاء جدول المستخدمين وحقول الـ password والحالة والـ lockout |
| Aegiron/backend/prisma/migrations/20260904000100_create_auth_sessions/migration.sql | إنشاء جدول الجلسات وربطه بالمستخدم |
| Aegiron/backend/prisma/migrations/20260911000000_add_user_roles/migration.sql | إضافة enum الأدوار الأولي وحقل role |
| Aegiron/backend/prisma/migrations/20260912000100_add_user_roles_root_operator_viewer/migration.sql | إضافة أدوار ROOT وOPERATOR وVIEWER وحقل must_change_password |
| Aegiron/backend/src/services/auth.service.js | منطق Login وSessions وCreate/Disable/Enable/Reset/Change Password وقائمة المستخدمين |
| Aegiron/backend/src/controllers/auth.controller.js | تحويل طلبات Auth إلى استدعاءات للخدمة وإرجاع Responses وCookies |
| Aegiron/backend/src/routes/auth.routes.js | تعريف مسارات Login وUsers وPassword وربطها بالـ middleware، مع استثناء login وlogout و/me وchange-password من إجبار تغيير كلمة السر |
| Aegiron/backend/src/routes/robot.routes.js | تعريف مسارات قراءة الروبوت وربطها بـ robot:read |
| Aegiron/backend/src/middleware/authorization.middleware.js | تعريف Roles وPermissions وتحديد مين مسموح له يعمل شو |
| Aegiron/backend/src/middleware/auth.middleware.js | قراءة Cookie وفحص Session قبل أي route محمي |
| Aegiron/frontend/change-password.html | صفحة تغيير كلمة السر الإلزامية عند أول دخول |
| Aegiron/frontend/assets/js/pages/change-password.js | إرسال تغيير كلمة السر والتحقق من الحالة الجديدة قبل Dashboard |
| Aegiron/frontend/assets/css/pages/change-password.css | تنسيق صفحة First Login الجديدة |
| Aegiron/backend/src/utils/password.js | hashing والتحقق من كلمات السر وتوليد Temporary Password |
| Aegiron/backend/src/utils/session-token.js | إنشاء Session token وعمل hash له قبل التخزين |
| Aegiron/backend/src/config/auth.js | اسم Cookie الجلسة aegiron_session |
| Aegiron/backend/src/config/database.js | إنشاء اتصال Prisma مع PostgreSQL باستخدام DATABASE_URL |
| Aegiron/backend/prisma7.config.ts | إعداد Prisma schema وmigrations ومصدر الاتصال |
| Aegiron/backend/src/scripts/seed.js | تجهيز حسابات البداية من متغيرات البيئة وتخزين كلماتها كـ hash |
| Aegiron/backend/.env | إعدادات البيئة والاتصال وأسماء متغيرات حسابات البداية؛ القيم السرية لا تنحط في هذا الملف |
| Aegiron/frontend/assets/js/pages/login.js | إرسال Login مع Cookie credentials ومعالجة الخطأ |
| Aegiron/frontend/assets/js/components/sidebar.js | Page Guard وLogout والتحقق من /me |
| Aegiron/frontend/assets/js/pages/user-management.js | عمليات User Management وعرض حالات المستخدم وTemporary Password داخل الحالة الحالية |
| Aegiron/frontend/components/sidebar.html | رابط User Management المخصص للـ ROOT في الواجهة |
| Aegiron/frontend/assets/css/base.css | منع إظهار محتوى الصفحة المحمية قبل انتهاء فحص الوصول |

## أشياء تحتاج موافقة قبل تعديلها

حسب الفحص الحالي، ما لقيت مشكلة مؤكدة في Database أو Connection تحتاج إصلاح الآن، وما عملت أي تعديل عليها.

إذا ظهر لاحقًا إن في تعديل لازم على schema أو migration أو Connection، ما بصير ينفذ مباشرة. لازم ينكتب أولًا شو المشكلة وشو الاقتراح، وينتظر موافقة واضحة حسب الـ workflow الموجود تحت.

## قاعدة مهمة لأي تعديل مستقبلي على قاعدة البيانات

من الآن وطالع، أي تغيير يحتاج تعديل على قاعدة البيانات لازم يوقف أولاً وما ينفذه مباشرة.

الـ workflow المطلوب:

1. يقرأ الكود ويعرف إنه محتاج Database change.
2. يوقف التنفيذ قبل ما يعمل أي تعديل.
3. يشرح إلي:
   - شو بده يغير؟
   - بأي table؟
   - أي column أو enum أو relation؟
   - بأي file؟
   - ليش محتاج التغيير؟
   - شو الأشياء اللي ممكن تتأثر؟
4. يسألني حرفيًا: "أعدل ولا لا؟"
5. أنا آخذ الكلام وأرجع أسأل شريكي Software Engineering.
6. فقط إذا أعطيت موافقة واضحة، يبدأ التعديل.
7. بعد التعديل يعمل migration والاختبارات المناسبة.

ممنوع يعمل تلقائيًا بدون موافقة مني:

- migration
- تغيير schema.prisma
- إضافة column
- حذف column
- تغيير enum
- تغيير relation
- تغيير أي جزء من Database structure

نفس الفكرة بتنطبق على تغيير DATABASE_URL أو SERVER_HOST أو SERVER_PORT أو FRONTEND_ORIGIN: لازم يوضح شو بده يغير وليش، ويتأكد من تأثيره على الـ Backend والـ Frontend قبل التنفيذ.
