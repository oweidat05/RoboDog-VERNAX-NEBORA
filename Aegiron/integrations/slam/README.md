# إرسال خريطة SLAM جاهزة إلى AEGIRON

هذا المجلد يوفّر مرسلاً مرجعياً صغيراً بلغة Python لخريطة occupancy ينتجها برنامج زميلك.
لا يشغّل خوارزمية SLAM ولا ROS أوLiDAR، ولا يحوّل الخريطة إلى GPS. يلزم توصيله بنتيجة فعلية من المنتج الخارجي.
يستخدم مكتبة Python القياسية فقط، ويدعم Python 3.10 أو أحدث؛ لا يحتاج `pip install`.

## الدوال

| الدالة | السلوك |
| --- | --- |
| `prepare_map(payload)` | يتحقق من شكل الرسالة وهويتها وزمنها وأنواعها الأساسية، ثم يجمّدها مرة واحدة إلى `bytes` من JSON UTF-8 باستخدام `allow_nan=False`. لا يولّد هوية أووقتاً أوخلايا افتراضية. |
| `send_prepared_map(base_url, robot_id, prepared, auth_headers, timeout_seconds=5.0)` | يرسل نفس البايتات في محاولة HTTP واحدة إلى `POST /api/robots/:robotId/slam/maps`. يستدعي دالة المصادقة وقت الإرسال ويتحقق من الإقرار قبل إرجاع النجاح. |
| `MapValidationError` | إعداد أوبنية بيانات غير صالحة محلياً. لا تشمل رسالة الخطأ قيم البيانات أوالمصادقة. |
| `MapDeliveryError` | لم تصل نتيجة مؤكدة. يحمل `status` رمز HTTP إن كان معروفاً، أو`None` عند عدم وصول رمز. لا يحمل جسم خطأ السيرفر أوبيانات المصادقة. |

ملف `send_map.py` مكتبة قابلة للاستيراد، وليس أداة سطر أوامر لتسجيل الدخول.
انسخه إلى برنامج المنتج الخارجي أوأضف هذا المجلد إلى مسار imports، ثم اربط المنتج بالدالتين.
تفاصيل حدود الخريطة وصلاحيات المسارات في [عقد الباك اند](../../backend/docs/slam-maps.md).

## شكل الرسالة

يُزوّد البرنامج جميع هذه القيم من الملاحظة الفعلية:

```python
payload = {
    "source": "slam-laptop",
    "messageId": observation_id,          # ثابت لهذه الملاحظة، جديد للملاحظة التالية
    "observedAt": observation_timestamp, # RFC3339 مع منطقة زمنية واضحة
    "map": {
        "frameId": coordinate_frame,
        "width": width,
        "height": height,
        "resolutionM": resolution_metres,
        "origin": {"xM": origin_x, "yM": origin_y, "yawRad": origin_yaw},
        "cells": occupancy_cells,
    },
    "robotPose": actual_robot_pose,       # نفس إطار map، أوNone إن لم تتوفر
}
prepared = prepare_map(payload)
```

التحضير يفحص الهوية والزمن والشكل وأنواع الأرقام، ويرفض booleans مكان أرقام أوNaN أوInfinity.
الباك اند يبقى صاحب التحقق الكامل من عدد الخلايا وحدود قيمها وأبعاد الخريطة والدقة والإحداثيات وانحراف الساعة ووجود الروبوت والصلاحيات.
لا تعد نجاح التحضير المحلي قبولاً من السيرفر. يحتفظ التحضير بنص timestamp الأصلي داخل البايتات؛ يتوقع المرسل إقرار السيرفر بصيغة UTC مع ثلاث خانات للميلي ثانية، مع إسقاط الدقة الأصغر من ميلي ثانية.

`robot_id` هو UUID لروبوت موجود. العنوان `base_url` أصل HTTP أوHTTPS فقط، مثل `http://127.0.0.1:3000`؛
لا يتضمن `/api` أومساراً إضافياً أواسم مستخدم أوكلمة مرور أوquery أوfragment. لا يتبع المرسل تحويلات redirect.

## مثال تحويل رسالة ROS OccupancyGrid

هذا المثال يقرأ رسالة موجودة من ROS؛ لا ينشئ خريطة ولا يتصل بـROS بنفسه.
يفترض خريطة مستوية وquaternion صحيحاً ومطبّعاً، وأن header stamp هو وقت UTC فعلي.
إذا استُخدم وقت المحاكاة `use_sim_time`، يلزم اتفاق وتحويل صريح للزمن قبل الإرسال؛ لا يستبدله المثال بوقت افتراضي.

```python
from datetime import datetime, timedelta, timezone
from itertools import count
import math
from uuid import uuid4

from send_map import prepare_map

boot_id = str(uuid4())  # مرة واحدة عند بدء المنتج، لتجنب تكرار عدّاد تشغيل سابق
frame_sequence = count()


def prepare_ros_observation(msg, actual_pose, boot_id, sequence):
    # actual_pose: {xM, yM, yawRad} من تحويل فعلي إلى msg.header.frame_id، أوNone.
    q = msg.info.origin.orientation
    yaw = math.atan2(2 * (q.w * q.z + q.x * q.y),
                     1 - 2 * (q.y * q.y + q.z * q.z))
    stamp = datetime.fromtimestamp(msg.header.stamp.sec, tz=timezone.utc)
    stamp += timedelta(microseconds=msg.header.stamp.nanosec // 1000)
    cells = list(msg.data)
    # هذا المثال يفترض أن المنتج يستعمل مقياس عقد AEGIRON: -1 مجهول، و0..100 إشغال.
    # الترتيب row-major: index = x + y * width؛ x يزيد أولاً.
    # الخلية0 عند أصل الخريطة؛ y يزيد إلى الأعلى في الرسم من أسفل اليسار.
    return prepare_map({
        "source": "slam-laptop",
        "messageId": f"{boot_id}-{sequence}",
        "observedAt": stamp.isoformat(timespec="milliseconds").replace("+00:00", "Z"),
        "map": {
            "frameId": msg.header.frame_id,
            "width": msg.info.width,
            "height": msg.info.height,
            "resolutionM": msg.info.resolution,
            "origin": {"xM": msg.info.origin.position.x,
                       "yM": msg.info.origin.position.y, "yawRad": yaw},
            "cells": cells,
        },
        "robotPose": actual_pose,
    })


# داخل callback لملاحظة جديدة، مرة واحدة فقط:
# prepared = prepare_ros_observation(msg, actual_pose, boot_id, next(frame_sequence))
```

ترتيب الصفوف مستند إلى [تعريف OccupancyGrid الرسمي](https://raw.githubusercontent.com/ros2/common_interfaces/rolling/nav_msgs/msg/OccupancyGrid.msg)، الذي يترك معنى قيم الإشغال للتطبيق المنتج.
يلزم الاتفاق على مقياس الخلايا قبل نسخ مصفوفة المنتج. إذا كانت خريطتك ثنائية `0/1` وتعني `1` عائقاً مؤكداً،
حوّل `1` إلى `100` و`0` إلى `0` واحتفظ بـ`-1` للمجهول؛ الإرسال الخام للعدد `1` يعني إشغالاً بنسبة 1% في هذا العقد.
لا تطبّق هذا التحويل على احتمال فعلي من 0 إلى 100. خرائط الصور التي تبدأ صفوفها من الأعلى أوتستخدم grayscale تحتاج تحويل ترتيب ومقياس متفقاً عليه؛ لا يُفترض توافقها الخام.
وحدة الموقع والأصل متر، وyaw راديان؛ يلزم أن تكون وضعية الروبوت والخريطة في نفس الإطار المعلن.
GPS مستقل؛ لا تخمّن latitude أوlongitude من شبكة محلية دون تحويل جغرافي حقيقي متفق عليه.

## المصادقة والإقرار

تُمرّر المصادقة بدالة مستقلة، وتبقى خارج `payload` و`prepared`:

```python
from send_map import send_prepared_map


def deliver_observation(base_url, robot_id, prepared, get_existing_session_cookie):
    # الدالة الخارجية تعيد Cookie الحالية من آلية الجلسات الموجودة لدى المنتج.
    # لا تُكتب قيمة الجلسة في المصدر أوالرسالة أوالسجلات.
    return send_prepared_map(
        base_url, robot_id, prepared,
        auth_headers=lambda: {"Cookie": get_existing_session_cookie()},
        timeout_seconds=5.0,
    )
```

حارس الباك اند الحالي يعتمد cookie لجلسة ROOT أوADMIN انتهت منها خطوة تغيير كلمة المرور.
يدعم callback أيضاً ترويسة `Authorization` إذا كانت آلية المصادقة القائمة لديك تستهلكها؛ هذا المرسل لا يضيف إلى الباك اند دعم Bearer ولا يتجاوز حارس الجلسة.
تُقبل Cookie وAuthorization فقط، وتُرفض ترويسات تحتوي محارف تحكم أوأسطر جديدة. لا يخزن المرسل هذه القيم ولا يطبعها.

النجاح يعني إقرار HTTP 201 أو200 صالحاً، وليس مجرد وصول رمز نجاح:

- UUID صحيح لسجل الخريطة مع robotId وsource وmessageId مطابقين.
- observedAt مطابق للحظة الملاحظة بصيغة UTC بدقة ميلي ثانية؛ receivedAt تاريخ حقيقي بنفس الصيغة.
- frameId والأبعاد والدقة والأصل والخلايا ووضعية الروبوت مطابقون للأرقام المرسلة. `false` لا يُقبل بدل صفر.
- جسم JSON كامل وبحجم لا يتجاوز 2 MiB، مع رفض حقول JSON المكررة.

يرجع المرسل قاموساً بهذه المفاتيح: `map_id` و`was_created` و`observed_at` و`received_at`.
القيمة `was_created=True` تأتي من 201؛ 200 يعني أن الرسالة المطابقة سبق حفظها. لا يعيد الإقرار بيانات المصادقة.

## إعادة الإرسال وحدود التشغيل

تتراوح المهلة المقبولة بين قيمة موجبة و30 ثانية، والافتراضي 5 ثوانٍ.
المهلة حد كلي للمحاولة باستخدام ساعة monotonic، بما يشمل وصول HTTP headers والجسم تدريجياً؛ ليست مهلة مستقلة تُجدّد لكل بايت.
يُغلق الاتصال عند انتهاء المحاولة، وتبقى القيمة `status` محفوظة إذا كان رمز HTTP قد وصل قبل انتهاء المهلة.
لا يُقرأ أويُطبع جسم رد الخطأ، ولا توجد محاولات أوانتظار لا نهائي داخل المكتبة.

إذا انقطع الاتصال بعد حفظ السيرفر للخريطة وقبل اكتمال الإقرار، لا يستطيع المرسل الجزم بأن الحفظ فشل.
احتفظ **بنفس `prepared` ونفس هوية الملاحظة** وأعد إرسال البايتات نفسها وفق سياسة المنتج؛ الإعادة المطابقة آمنة من التكرار.
لا تعِد استدعاء `prepare_ros_observation` لإعادة الملاحظة نفسها، لأن ذلك قد يستهلك عدّاداً جديداً ويغير هويتها.
عند 409 راجع اختلاف محتوى الهوية القائمة؛ عند 401 أو403 أصلح الجلسة أوالصلاحيات قبل المحاولة التالية.

هذا المرسل ليس durable outbox؛ الذاكرة وحدها لا تنجو من إغلاق المنتج.
إذا لزم ضمان إعادة الإرسال بعد إعادة التشغيل، يتولى المنتج حفظ البايتات والهوية وتسجيل الإقرار وإدارة جدول المحاولات خارج هذه المكتبة، دون حفظ Cookie أوAuthorization معها.
ولا يضمن وصول الخرائط إذا لم يستدعِ المنتج المرسل أولم يحفظ الملاحظة المطلوبة.

## الاختبارات

من هذا المجلد:

```powershell
python -m unittest discover -s tests -v
```

على جهاز التطوير الحالي استُخدم Python المرفق:

```powershell
& 'C:\Users\one by one\.cache\codex-runtimes\codex-primary-runtime\dependencies\python\python.exe' -B -m unittest discover -s tests -v
```

تغطي الاختبارات خادم HTTP محلياً مؤقتاً وإقرارات 201/200 و409، والهوية والوقت والأرقام غير المطابقة،
والرسائل الثابتة وحدود الحجم والرد المبتور والمهلة الكلية والردود البطيئة وحجب بيانات المصادقة.
لا تحتاج قاعدة بيانات ولا تتصل بكاميرا أوجهاز SLAM. نتيجة 21 اختباراً محلياً لا تثبت تشغيل ROS أوLiDAR أوالخوارزمية الميدانية؛
اختبار التطبيق وPostgreSQL الحقيقي موثّق على حدة في [تقرير القبول](../../backend/docs/acceptance-report.md).
من مجلد `backend`، يشغّل `npm run test:slam-sender:db` المرسل نفسه بلغة Python مع Controller وService الفعليين وقاعدة PostgreSQL، ويتحقق من إلغاء بيانات الاختبار بعد 201/200/409. يظل اختبار المصادر والأجهزة الحقيقية خطوة الفريق التالية.
