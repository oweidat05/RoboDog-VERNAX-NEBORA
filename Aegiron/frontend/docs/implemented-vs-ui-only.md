# VERNEX NEBORA — APIs المنفذة وحدود التحقق

الجدول ظاهر في `capabilities.html`. حالة API منفذة لا تعني أن الأجهزة أو موديل AI أو مصادر SLAM قد اختبرت فعليًا. صفحات Dashboard وLive Monitoring وAlerts تشرح مصدر بياناتها؛ عداد التنبيهات المشترك يأتي من البيانات الحالية ويظهر عدم توفرها صراحةً.

| السطح | الحالة | المصدر |
|---|---|---|
| Login / logout / change password / reset | Implemented | `/api/auth/*` |
| User Management (ROOT) | Implemented | `/api/auth/users` |
| Telemetry cards / history / table | Implemented | `/api/robots/:id/telemetry/*` |
| System Status / heartbeat | Implemented | `/api/robots/:id/system-status*` |
| Dashboard robot/status metrics | Implemented | robot + telemetry + health APIs |
| Dashboard / Live Monitoring camera | Implemented API | `/api/robots/:id/cameras/:cameraId/stream`؛ توفر بث حقيقي يحتاج مصدرًا فعليًا |
| Alerts list | Implemented API | `/api/robots/:id/alerts`؛ detections تستقبل من مرسل AI مستقل |
| Detection Details / snapshot / review | Implemented API | `/api/robots/:id/alerts/:alertId` وsnapshot/review endpoints |
| Saved SLAM maps | Implemented API | `/api/robots/:id/slam/maps/latest`؛ جودة الخريطة وخوارزمية SLAM خارج تحقق الواجهة |
| Settings / robot drive-from-web | Planned | غير موجودة |
| SMTP mail delivery | Implemented integration | Nodemailer وإعداد `SMTP_*`؛ التسليم الحقيقي يعتمد على بيئة التشغيل ويحتاج تحققًا منفصلًا |
| ESP-NOW field keys | Lab keys in firmware | `espnow_lab_keys.h` — تدوير قبل الميدان |
