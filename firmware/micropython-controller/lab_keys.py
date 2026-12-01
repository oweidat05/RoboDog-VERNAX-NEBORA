# ============================================================
# lab_keys.py
# ملف المفاتيح والعناوين — للمختبر فقط
# Keys and addresses file — lab use only
#
# ليش هالملف موجود؟
# Why this file exists?
#   عشان الكنترولر والروبوت يستعملوا نفس أسرار التشفير.
#   Both controller and robot must use the same secret keys.
#
# نوع التشفير:
# Encryption type:
#   ESP-NOW CCMP-style link encryption (Espressif stack)
#   باستخدام PMK + LMK
#
# قديش قوي؟
# How strong?
#   مناسب للاب داخل غرفة.
#   Fine for a lab room.
#   قبل تجارب حقيقية بدنا نغيّر المفاتيح وما نتركها بالكود المنشور.
#   Rotate keys before real field use; do not ship these lab keys.
# ============================================================

# ESPNOW_LMK = Local Master Key
# نوعه: 16 بايت (128 بت)
# Type: 16 bytes (128-bit)
# دوره: مفتاح محلي بين هالجهازين (الكنترولر ↔ هالروبوت)
# Role: per-peer local key used with this robot
ESPNOW_LMK = bytes(
    [
        0x50,  # بايت رقم 0 من المفتاح / byte 0 of LMK
        0x7B,  # بايت رقم 1
        0x02,  # بايت رقم 2
        0x53,  # بايت رقم 3
        0xC9,  # بايت رقم 4
        0xF3,  # بايت رقم 5
        0x62,  # بايت رقم 6
        0x54,  # بايت رقم 7
        0x5E,  # بايت رقم 8
        0x90,  # بايت رقم 9
        0xF8,  # بايت رقم 10
        0x48,  # بايت رقم 11
        0x19,  # بايت رقم 12
        0xD9,  # بايت رقم 13
        0xB0,  # بايت رقم 14
        0x56,  # بايت رقم 15
    ]
)

# ESPNOW_PMK = Primary Master Key
# نوعه: 16 بايت (128 بت)
# Type: 16 bytes (128-bit)
# دوره: المفتاح الأساسي اللي منه تشتق حماية الـ LMK
# Role: primary master key for ESP-NOW encryption setup
# مهم: لازم نفس القيمة الموجودة بملف C:
# Important: must match C header:
#   /home/oweidat/cyber/VERNEX-NEBORA-بدون-دوكر/firmware/espnow_lab_keys.h
ESPNOW_PMK = bytes(
    [
        0xD8,  # بايت رقم 0 من PMK / byte 0 of PMK
        0xA2,  # بايت رقم 1
        0xDD,  # بايت رقم 2
        0x49,  # بايت رقم 3
        0x2B,  # بايت رقم 4
        0xB6,  # بايت رقم 5
        0x9F,  # بايت رقم 6
        0x13,  # بايت رقم 7
        0x0A,  # بايت رقم 8
        0x2F,  # بايت رقم 9
        0x8C,  # بايت رقم 10
        0x3D,  # بايت رقم 11
        0x39,  # بايت رقم 12
        0x5B,  # بايت رقم 13
        0x58,  # بايت رقم 14
        0x69,  # بايت رقم 15
    ]
)

# ROBOT_MAC = عنوان الروبوت اللاسلكي
# Robot wireless hardware address
# نوعه: 6 بايت
# Type: 6 bytes
# كيف يأثر: الرسالة بتنبعت لهذا العنوان فقط (unicast)
# Effect: we send only to this peer address
# القيمة الحالية لـ ESP32-CAM بالمختبر
# Current lab ESP32-CAM value
ROBOT_MAC = bytes([0x78, 0x42, 0x1C, 0x6C, 0xCC, 0xDC])

# CONTROLLER_MAC = عنوان لوحة الكنترولر (ESP32-S3) الحالية
# This controller board address
# نوعه: 6 بايت
# Type: 6 bytes
# كيف يأثر: ملف الروبوت لازم يسمح بهذا الـ MAC وإلا يرفض الرسائل
# Effect: robot firmware must allowlist this MAC or it rejects us
# ملاحظة: هذا للمرجع/التوثيق؛ الإرسال يستخدم MAC الحقيقي من الشبكة
# Note: documented here; runtime Wi-Fi stack also reports the live MAC
CONTROLLER_MAC = bytes([0xDC, 0xDA, 0x0C, 0x55, 0x19, 0xF0])
