# Firmware — VERNEX / RoboDog (Python only)

Decision: **both boards are Python**. Old Arduino C sketches were removed from this tree.

## Stack

| Board | Language | Path |
|---|---|---|
| Controller ESP32-S3 | MicroPython | `micropython-controller/` |
| Camera / robot | Python (friend’s port) | **not in this folder yet — add when you have the path** |
| PC logic / demo | Python | `python-controller/` |

## Keys

Lab PMK/LMK live in:

`micropython-controller/lab_keys.py`

(No more `espnow_lab_keys.h`.)

## Docs

- Quick run: [`README-تشغيل-سريع.md`](./README-تشغيل-سريع.md)
- Beginner: [`شرح-للمبتدئين-الكنترولر-والتشفير.md`](./شرح-للمبتدئين-الكنترولر-والتشفير.md)
- Protocol conflicts (lab letters vs PDF 16-byte): [`تعارض-البروتوكول-والفنكشنات.md`](./تعارض-البروتوكول-والفنكشنات.md)

## Removed on purpose

Deleted from `firmware/` (and the Git branch):

- `controller_S3_final.ino`
- `robot_CAM_final.ino`
- `espnow_lab_keys.h`

Do not reintroduce C sketches for controller/camera unless the team explicitly reverses this decision.
