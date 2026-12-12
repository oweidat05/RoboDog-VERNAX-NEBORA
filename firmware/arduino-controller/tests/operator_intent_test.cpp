#include "../../../operator_intent.h"
#include <cstdlib>
#include <cstdio>

static void check(bool result, const char *expression, int line) {
  if (result) return;
  std::fprintf(stderr, "Line %d: %s failed.\n", line, expression);
  std::exit(EXIT_FAILURE);
}

// Always evaluate checks, including in optimized builds.
#define CHECK(expression) check((expression), #expression, __LINE__)

static void startup_requires_neutral() {
  OperatorIntent intent;
  CHECK(intent.command() == 'S');
  CHECK(!intent.accept('F', 1));
  CHECK(intent.command() == 'S');
  CHECK(intent.accept('S', 2));
  CHECK(intent.accept('F', 3));
  CHECK(intent.command() == 'F');
}

static void silence_expires_despite_periodic_command_reads() {
  OperatorIntent intent;
  CHECK(intent.accept('S', 0));
  CHECK(intent.accept('F', 100));
  for (uint32_t now = 150; now < 400; now += 50) {
    CHECK(!intent.expire(now));
    CHECK(intent.command() == 'F');
  }
  CHECK(!intent.expire(399));
  CHECK(intent.expire(400));
  CHECK(intent.command() == 'S');
  CHECK(!intent.expire(450));
  CHECK(!intent.accept('F', 451));
  CHECK(intent.command() == 'S');
}

static void only_accepted_local_motion_renews_the_lease() {
  OperatorIntent intent;
  CHECK(intent.accept('S', 0));
  CHECK(intent.accept('F', 0));
  CHECK(!intent.accept('\n', 250));
  CHECK(intent.accept('L', 260));
  CHECK(!intent.accept('?', 500));
  CHECK(!intent.expire(559));
  CHECK(intent.command() == 'L');
  CHECK(intent.expire(560));
  CHECK(intent.command() == 'S');
}

static void a_late_motion_cannot_rearm() {
  OperatorIntent intent;
  CHECK(intent.accept('S', 0));
  CHECK(intent.accept('F', 1));
  // No scheduled poll occurred before the next keystroke.
  CHECK(!intent.accept('B', 301));
  CHECK(intent.command() == 'S');
  CHECK(!intent.accept('B', 302));
  CHECK(intent.accept('S', 303));
  CHECK(intent.accept('B', 304));
  CHECK(intent.command() == 'B');
}

static void manual_stop_stays_stopped() {
  OperatorIntent intent;
  CHECK(intent.accept('S', 0));
  CHECK(intent.accept('R', 10));
  CHECK(intent.accept('S', 20));
  CHECK(!intent.expire(500));
  CHECK(intent.command() == 'S');
  CHECK(intent.accept('R', 510));
  CHECK(!intent.expire(809));
  CHECK(intent.expire(810));
}

static void connection_reset_forgets_old_motion() {
  OperatorIntent intent;
  CHECK(intent.accept('S', 10));
  CHECK(intent.accept('F', 20));
  intent.reset();
  CHECK(intent.command() == 'S');
  CHECK(!intent.accept('R', 21));
  CHECK(!intent.expire(400));
  CHECK(intent.accept('S', 401));
  CHECK(intent.accept('R', 402));
  CHECK(intent.command() == 'R');
}

static void unsigned_clock_wrap_does_not_extend_the_lease() {
  OperatorIntent intent;
  const uint32_t start = UINT32_MAX - 120;
  CHECK(intent.accept('S', start - 1));
  CHECK(intent.accept('F', start));
  CHECK(!intent.expire(start + 299u));
  CHECK(intent.command() == 'F');
  CHECK(intent.expire(start + 300u));
  CHECK(intent.command() == 'S');
  CHECK(!intent.accept('F', start + 301u));
}

int main() {
  startup_requires_neutral();
  silence_expires_despite_periodic_command_reads();
  only_accepted_local_motion_renews_the_lease();
  a_late_motion_cannot_rearm();
  manual_stop_stays_stopped();
  connection_reset_forgets_old_motion();
  unsigned_clock_wrap_does_not_extend_the_lease();
  std::puts("7 operator intent checks passed.");
}
