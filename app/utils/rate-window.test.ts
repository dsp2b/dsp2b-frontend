import test from "node:test";
import assert from "node:assert/strict";
import { isRateLimited, windowStartFromSeconds } from "./rate-window.ts";

test("windowStartFromSeconds looks backward from now", () => {
  const now = 1_700_000_000_000;
  const start = windowStartFromSeconds(60, now);
  assert.equal(start.getTime(), now - 60_000);
  assert.ok(start.getTime() < now);
});

test("a negative or zero window starts at now, never in the future", () => {
  const now = 1_700_000_000_000;
  assert.equal(windowStartFromSeconds(0, now).getTime(), now);
  assert.equal(windowStartFromSeconds(-30, now).getTime(), now);
});

// 上传限流传过未来的时间，统计窗口里永远没有记录，次数限制从未生效
test("the upload window (5 minutes) lies entirely in the past", () => {
  const now = Date.now();
  const start = windowStartFromSeconds(300, now);
  assert.equal(start.getTime(), now - 300_000);
  assert.ok(start.getTime() < now);
});

test("isRateLimited enforces at most N calls (no off-by-one)", () => {
  assert.equal(isRateLimited(0, 5), false);
  assert.equal(isRateLimited(4, 5), false);
  assert.equal(isRateLimited(5, 5), true);
  assert.equal(isRateLimited(6, 5), true);
  assert.equal(isRateLimited(19, 20), false);
  assert.equal(isRateLimited(20, 20), true);
});
