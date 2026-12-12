# Firmware build verification (TEST-001)

The following are reproducible **compile-only lab targets**. Keep tool
downloads, tool caches, copied sources and generated binaries outside the
repository. Do not connect hardware or use upload/flash commands.

| Source | Tested toolchain | Test target |
| --- | --- | --- |
| Root `ttyacm(1).ino` and `operator_intent.h` | Arduino CLI 1.6.0, Espressif Arduino core 3.3.12 | `esp32:esp32:esp32s3` |
| `micropython-controller/*.py` | `mpy-cross` reporting MicroPython v1.29.0 | MicroPython bytecode (three modules) |
| `micropython-robot/*.py` | `mpy-cross` reporting MicroPython v1.29.0 | MicroPython bytecode (three modules) |
| `arduino-controller/tests/operator_intent_test.cpp` | C++11; tested with Zig C++ 0.15.2 on Windows | Host-only local input state |

Use approved copies of those tool versions in a disposable build environment.
Verify the versions with `arduino-cli version`, `arduino-cli core list`, and
`mpy-cross --version` before testing. On Windows the pinned Python distribution
`mpy-cross==1.29.0.post2` supplied the tested v1.29.0 compiler.

## Arduino

1. Configure Arduino CLI with the installed pinned ESP32 core, using a
   disposable configuration whose data, download, user and build-cache paths
   all point to the build environment.
2. In a fresh temporary folder named `sender`, copy the root sketch as
   `sender.ino` and copy `operator_intent.h` alongside it. Check that both
   copies have the same hashes as their repository counterparts.
3. Build only, passing the disposable configuration, as in
   `arduino-cli --config-file <config> compile --fqbn esp32:esp32:esp32s3 --build-path <temp-build> <temp-sender>`.
   Confirm the command succeeds and produces a non-empty `sender.ino.bin`
   inside the temporary build directory. Do not install it onto a device.
4. Separately run the [host input-state tests](arduino-controller/README.md).
   The Software tests GitHub Actions workflow includes this host-only test
   on Ubuntu; full target compilation remains a separate no-flash check.

## MicroPython

Copy the two MicroPython directories into separate temporary subdirectories
(ASCII paths if needed on Windows). For every Python file, including the
entry points and imported local modules, compile using
`mpy-cross -o <temporary-output.mpy> <temporary-source.py>`.
Each invocation must succeed and produce a non-empty `.mpy` file. Do not
publish copied lab configuration or generated firmware artifacts.

## Acceptance boundaries

These checks validate the source against the specified **lab** compiler
versions and the generic build target. They do not identify which board or
firmware version is installed on the team's devices, prove the availability
of every runtime peripheral, establish compatible radio protocols, or
confirm physical actuator behavior. Match the team's actual board revisions
and firmware versions before repeating the checks for delivery.
