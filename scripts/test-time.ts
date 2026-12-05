/**
 * Smoke tests for lib/time.ts.
 *
 * `npm test` runs the Vitest suite and then this script; it exits non-zero on
 * the first failed assertion so CI catches regressions in the shared time
 * helpers used by scheduling, the time picker and exam sessions.
 */
import assert from "node:assert/strict";
import {
  addMinutes,
  formatDuration,
  formatTime,
  minutesBetween,
  minutesToTime,
  parseTime,
  timeToMinutes,
} from "../lib/time";

function parsed(value: string) {
  const time = parseTime(value);
  assert.ok(time, `expected "${value}" to parse`);
  return time;
}

assert.deepEqual(parsed("4:30 PM"), { hour: 4, minute: 30, meridiem: "PM" });
assert.equal(formatTime(parsed("4:30pm")), "4:30 PM");
assert.equal(timeToMinutes(parsed("12:00 AM")), 0);
assert.equal(timeToMinutes(parsed("12:00 PM")), 720);
assert.equal(formatTime(minutesToTime(0)), "12:00 AM");
assert.equal(formatTime(addMinutes(parsed("11:30 PM"), 60)), "12:30 AM");
assert.equal(minutesBetween(parsed("4:30 PM"), parsed("6:00 PM")), 90);
assert.equal(minutesBetween(parsed("6:00 PM"), parsed("4:30 PM")), null);
assert.equal(formatDuration(45), "45m");
assert.equal(formatDuration(60), "1h");
assert.equal(formatDuration(90), "1h 30m");
assert.equal(parseTime("25:00"), null);
assert.equal(parseTime("nonsense"), null);

console.log("time helpers: all checks passed");
