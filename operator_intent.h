#ifndef AEGIRON_OPERATOR_INTENT_H
#define AEGIRON_OPERATOR_INTENT_H

#include <stdint.h>

// Local input lease for the lab sender. Radio traffic never renews it.
class OperatorIntent {
 public:
  static constexpr uint32_t leaseMs = 300;

  char command() const { return command_; }

  void reset() {
    command_ = 'S';
    needsNeutral_ = true;
    lastMotionInput_ = 0;
  }

  bool expire(uint32_t now) {
    // Unsigned subtraction also handles millis() rollover.
    if (command_ == 'S' || uint32_t(now - lastMotionInput_) < leaseMs) {
      return false;
    }
    reset();
    return true;
  }

  bool accept(char input, uint32_t now) {
    // A late movement must not rearm an expired lease between polls.
    expire(now);
    if (input == 'S') {
      command_ = 'S';
      needsNeutral_ = false;
      return true;
    }
    if (needsNeutral_ ||
        (input != 'F' && input != 'B' && input != 'L' && input != 'R')) {
      return false;
    }
    command_ = input;
    lastMotionInput_ = now;
    return true;
  }

 private:
  char command_ = 'S';
  bool needsNeutral_ = true;
  uint32_t lastMotionInput_ = 0;
};

#endif
