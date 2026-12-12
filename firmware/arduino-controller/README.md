# Arduino lab sender — local input timeout (FIX-004)

`ttyacm(1).ino` is the existing lab-only Arduino sketch in the repository root.
Keep its adjacent `operator_intent.h` in the same sketch directory when compiling
it. Arduino CLI expects a sketch folder whose primary `.ino` has the folder's
name; when building a temporary copy, copy both files and rename the primary
sketch to match that folder. The software verification target is generic
`esp32:esp32:esp32s3`, Arduino CLI 1.6.0 and ESP32 core 3.3.12.

## Input timeout

- The session's existing remote Stop acknowledgment is still required.
- After a new session, a pause/resume or expiry, the local input state also
  requires an explicit `S` before accepting another movement input.
- An accepted movement character renews a 300 ms local lease. Periodic
  transmissions and acknowledgments do not renew it. When the lease expires,
  the next outgoing control command is Stop; a later movement character
  alone cannot restart the old request.
- The lab lease measures time when input characters are consumed by the
  sketch. It does not establish hardware button-state or transport-buffer
  freshness, nor a physical stopping-time guarantee. Actual controller input,
  the paired receiver and mechanical safe-stop acceptance are still pending.

## Host-only verification

With a C++11-or-newer compiler, build and run
`tests/operator_intent_test.cpp`. The test includes the exact shared header and
uses an artificial clock. For example, from the repository root on a system
with a C++ compiler:

```sh
c++ -std=c++11 -Wall -Wextra -Werror firmware/arduino-controller/tests/operator_intent_test.cpp -o /tmp/aegiron-operator-intent-test
/tmp/aegiron-operator-intent-test
```

No ESP32, radio, motor, or network connection is required by this test. A
successful sketch compilation is a separate software check, not an approval
to flash hardware or pair the 44-byte Arduino protocol with the 8-byte
MicroPython lab receiver.
