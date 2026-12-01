# VERNEX NEBORA — Implemented vs UI-only vs Planned

يغلق F-C01: ما نعرض شاشة شكلها تشغيلي وكأنها API حي.

الجدول ظاهر داخل الواجهة على `capabilities.html`. صفحات Alerts / Live Monitoring / Detection Details / Dashboard تحمل لافتة `scope-note`. السايدبار يستبدل شارة التنبيهات المزيفة `3` بشارة UI/Mixed.

| السطح | الحالة | المصدر |
|---|---|---|
| Login / logout / change password / reset | Implemented | `/api/auth/*` |
| User Management (ROOT) | Implemented | `/api/auth/users` |
| Telemetry cards / history / table | Implemented | `/api/robots/:id/telemetry/*` |
| System Status / heartbeat | Implemented | `/api/robots/:id/system-status*` |
| Dashboard robot/status metrics | Implemented (partial) | robot + telemetry APIs |
| Dashboard camera panel | UI-only | لا Camera API |
| Live Monitoring camera / AI overlay | UI-only | فيديو محلي + نصوص ثابتة |
| Alerts list | UI-only | `alerts.js` → `baseAlertRecords` |
| Detection Details | UI-only | HTML ثابت، بلا `/api/detections` |
| Settings / robot drive-from-web | Planned | غير موجودة |
| SMTP mail delivery | Implemented (lab) | Nodemailer → Mailpit `127.0.0.1:1025` / UI `8025` |
| ESP-NOW field keys | Lab keys in firmware | `espnow_lab_keys.h` — تدوير قبل الميدان |
