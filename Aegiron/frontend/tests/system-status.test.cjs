const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const vm = require("node:vm");
const readingUtilsSource = readFileSync(
  join(__dirname, "../assets/js/shared/reading-utils.js"),
  "utf8",
);
const pageSource = readFileSync(
  join(__dirname, "../assets/js/pages/system-status.js"),
  "utf8",
);

// Execute the actual classic browser script with just its DOM containers.
// No server, dependencies, API calls, or database records are needed.
function loadPage(subsystems) {
  const elements = new Map();
  const context = vm.createContext({
    window: {},
    document: {
      querySelector(selector) {
        if (!elements.has(selector)) {
          elements.set(selector, {
  innerHTML: "",
  dataset: {},
});
        }
        return elements.get(selector);
      },
    },
  });
  vm.runInContext(readingUtilsSource, context);
  vm.runInContext(pageSource, context);

  if (subsystems !== undefined) {
    context.nextSubsystems = subsystems;
    vm.runInContext(`
      systemStatusData.subsystems = nextSubsystems;
      renderHealthSummary();
      renderSystemSummary();
      renderSubsystemHealth();
      renderHeartbeatGrid();
    `, context);
  }

  return {
    html(selector) {
      return elements.get(selector).innerHTML;
    },
    evaluate(expression) {
      return JSON.parse(vm.runInContext(`JSON.stringify(${expression})`, context));
    },
  };
}

function subsystems(...states) {
  return states.map((status, index) => ({ id: `subsystem-${index}`, status }));
}

function assertHealth(page, label, state) {
  const cards = page.html("[data-health-summary]");
  const overallCard = cards.match(/<article\b[^>]*data-summary-key="healthy"[\s\S]*?<\/article>/)[0];
  assert.match(overallCard, new RegExp(`data-health-state="${state}"`));
  assert.match(overallCard, new RegExp(`Overall Health: ${label}`));

  const summary = page.html("[data-system-summary]");
  assert.match(summary, new RegExp(`class="system-summary-ring"\\s+data-health-state="${state}"`));
  assert.match(summary, new RegExp(`<span>${label}</span>`));
  assert.doesNotMatch(cards + summary, /NaN|Infinity/);
}

test("empty configuration stays Unknown instead of Excellent or Critical", () => {
  const page = loadPage([]);
  assertHealth(page, "Unknown", "no-data");
  assert.match(page.html("[data-system-summary]"), /no current data/);
  assert.match(page.html("[data-system-summary]"), /<strong>\s*—\s*<\/strong>/);
});

test("all missing samples count as No Data and have no numerical health claim", () => {
  const page = loadPage(subsystems("no-data", "no-data"));
  assertHealth(page, "Unknown", "no-data");
  assert.deepEqual(page.evaluate("getHealthCounts(systemStatusData.subsystems)"), {
    total: 2, online: 0, degraded: 0, offline: 0, "no-data": 2,
  });
  assert.match(page.html("[data-system-summary]"), /data-summary-stat="no-data"[\s\S]*?2 \(100%\)/);
  assert.match(page.html("[data-heartbeat-grid]"), /data-health-state="no-data"/);
  assert.doesNotMatch(page.html("[data-heartbeat-grid]"), /data-health-state="online"/);
});

test("partly missing data stays Unknown even when all reporting systems are online", () => {
  const page = loadPage(subsystems("online", "no-data"));
  assertHealth(page, "Unknown", "no-data");
  assert.match(page.html("[data-system-summary]"), /50% of subsystems online/);
  assert.match(page.html("[data-health-summary]"), /1 with no current data/);
});

test("one reported offline system makes both displays Critical even at 90% online", () => {
  const page = loadPage(subsystems(...Array(9).fill("online"), "offline"));
  assertHealth(page, "Critical", "offline");
  assert.match(page.html("[data-system-summary]"), /90% of subsystems online/);
});

test("a reported fault takes priority over missing data and the note discloses both", () => {
  const page = loadPage(subsystems("offline", "degraded", "no-data"));
  assertHealth(page, "Critical", "offline");
  assert.match(page.html("[data-system-summary]"), /1 offline\.[\s\S]*1 with no current data\./);
});

test("degraded data has the same label in the summary card and ring", () => {
  const page = loadPage(subsystems("online", "degraded", "no-data"));
  assertHealth(page, "Degraded", "degraded");
  assert.match(page.html("[data-system-summary]"), /1 reporting degraded health\.[\s\S]*1 with no current data\./);
});

test("all known online systems show Excellent and a matching note", () => {
  const page = loadPage(subsystems("online", "online"));
  assertHealth(page, "Excellent", "online");
  assert.match(page.html("[data-system-summary]"), /100% of subsystems online/);
  assert.match(page.html("[data-system-summary]"), /All subsystems reporting online/);
  assert.doesNotMatch(page.html("[data-system-summary]"), /Minor issues detected/);
});

test("unknown status values cannot disappear from totals or become online", () => {
  const page = loadPage(subsystems("unexpected", undefined, null));
  assertHealth(page, "Unknown", "no-data");
  assert.equal(page.evaluate('getHealthCounts(systemStatusData.subsystems)["no-data"]'), 3);
  assert.doesNotMatch(page.html("[data-subsystem-list]"), /data-health-state="unexpected"/);
  assert.match(page.html("[data-subsystem-list]"), /No Data/);
});

test("a current status never invents historical readings", () => {
  const page = loadPage();
  for (const state of ["online", "degraded", "offline", "no-data"]) {
    const result = page.evaluate(`createHeartbeatStates({ status: "${state}" })`);
    assert.equal(result.length, 30);
    assert.ok(result.every((value) => value === "no-data"));
  }
});

test("supplied historical observations survive a different current status", () => {
  const page = loadPage();
  const result = page.evaluate(`createHeartbeatStates({
    status: "online",
    heartbeatStates: ["offline", "degraded", "online", "no-data", ...Array(26).fill("online")]
  })`);
  assert.equal(result.length, 30);
  assert.deepEqual(result.slice(0, 4), ["offline", "degraded", "online", "no-data"]);
});

test("malformed or unaligned history cannot create false healthy cells", () => {
  const page = loadPage();
  for (const expression of ['["online"]', 'Array(31).fill("online")', '"online"', 'null']) {
    const result = page.evaluate(`createHeartbeatStates({ heartbeatStates: ${expression} })`);
    assert.equal(result.length, 30);
    assert.ok(result.every((state) => state === "no-data"));
  }
  assert.ok(page.evaluate('createHeartbeatStates({ heartbeatStates: Array(30) })')
    .every((state) => state === "no-data"));
});

test("default state contains no demo data or fabricated history", () => {
  const page = loadPage();
  assert.deepEqual(page.evaluate("getHealthCounts(systemStatusData.subsystems)"), {
    total: 0, online: 0, degraded: 0, offline: 0, "no-data": 0,
  });
  assert.equal(page.evaluate("systemStatusData.events.length"), 0);
  assertHealth(page, "Unknown", "no-data");
  const grid = page.html("[data-heartbeat-grid]");
  assert.equal((grid.match(/class="heartbeat-cell"/g) || []).length, 0);
  assert.match(page.html("[data-events-list]"), /No recent faults or events/);
  assert.match(page.html("[data-heartbeat-updated]"), /No history received/);
});
