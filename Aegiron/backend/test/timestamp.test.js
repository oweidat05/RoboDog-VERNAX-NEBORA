import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { parseRfc3339Timestamp } from "../src/utils/timestamp.js";

function assertInvalid(value, fieldName = "checkedAt") {
  assert.throws(() => parseRfc3339Timestamp(value, fieldName), {
    name: "Error",
    status: 400,
    message: `${fieldName} must be an RFC 3339 timestamp with a timezone.`,
  });
}

test("rejects impossible calendar dates instead of normalizing them", () => {
  for (const value of [
    "2026-02-30T12:00:00Z",
    "2026-04-31T12:00:00Z",
    "2026-00-01T12:00:00Z",
    "2026-13-01T12:00:00Z",
    "2026-09-00T12:00:00Z",
  ]) {
    assertInvalid(value);
  }
});

test("respects leap years including century boundaries", () => {
  for (const year of ["2000", "2024"]) {
    const value = `${year}-02-29T12:00:00Z`;
    assert.equal(
      parseRfc3339Timestamp(value, "checkedAt").toISOString(),
      `${year}-02-29T12:00:00.000Z`,
    );
  }
  for (const year of ["1900", "2026", "2100"]) {
    assertInvalid(`${year}-02-29T12:00:00Z`);
  }
});

test("requires a complete timestamp with a timezone and valid clock fields", () => {
  for (const value of [
    "2026-09-12",
    "2026-09-12T12:00:00",
    "2026-09-12 12:00:00Z",
    "2026-09-12T12:00Z",
    "2026-09-12T24:00:00Z",
    "2026-09-12T12:60:00Z",
    "2026-09-12T12:00:60Z",
    "2026-09-12T12:00:00+24:00",
    "2026-09-12T12:00:00+03:60",
    "2026-09-12T12:00:00+0300",
    " 2026-09-12T12:00:00Z",
    "2026-09-12T12:00:00Z ",
  ]) {
    assertInvalid(value);
  }
});

test("rejects missing or non-string input and identifies the field", () => {
  for (const value of [undefined, null, "", " ", 0, true, {}, [], new Date()]) {
    assertInvalid(value, "lastHeartbeatAt");
  }
});

test("normalizes explicit offsets and preserves existing fractional handling", () => {
  for (const value of [
    "2026-09-12T12:34:56.789Z",
    "2026-09-12t12:34:56.789z",
    "2026-09-12T15:34:56.789+03:00",
    "2026-09-12T07:04:56.789-05:30",
    "2026-09-12T12:34:56.789123Z",
  ]) {
    assert.equal(
      parseRfc3339Timestamp(value, "observedAt").toISOString(),
      "2026-09-12T12:34:56.789Z",
    );
  }
  assert.equal(
    parseRfc3339Timestamp("2026-01-01T00:30:00+03:00", "checkedAt")
      .toISOString(),
    "2025-12-31T21:30:00.000Z",
  );
});

test("leaves future-time policy to the calling service", () => {
  assert.equal(
    parseRfc3339Timestamp("9999-12-31T23:59:59Z", "checkedAt").getUTCFullYear(),
    9999,
  );
});

test("produces the same instant in different server timezones", () => {
  const moduleUrl = new URL("../src/utils/timestamp.js", import.meta.url).href;
  const source = `
    import { parseRfc3339Timestamp } from ${JSON.stringify(moduleUrl)};
    console.log(parseRfc3339Timestamp(
      "2026-09-12T15:34:56+03:00", "checkedAt"
    ).toISOString());
  `;
  for (const timezone of ["UTC", "Asia/Amman", "America/New_York"]) {
    const result = spawnSync(process.execPath, ["--input-type=module", "-e", source], {
      env: { ...process.env, TZ: timezone },
      encoding: "utf8",
    });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.trim(), "2026-09-12T12:34:56.000Z");
  }
});
