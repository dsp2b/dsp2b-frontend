import test from "node:test";
import assert from "node:assert/strict";
import {
  isRateLimited,
  normalizeWindowStart,
  windowStartFromSeconds,
} from "./rate-window.ts";

test("windowStartFromSeconds looks backward from now", () => {
  const now = 1_700_000_000_000;
  const start = windowStartFromSeconds(60, now);
  assert.equal(start.getTime(), now - 60_000);
  assert.ok(start.getTime() < now);
});

test("normalizeWindowStart mirrors future timestamps backward across now", () => {
  const now = 1_700_000_000_000;
  const past = new Date(now - 60_000);
  assert.equal(normalizeWindowStart(past, now).getTime(), now - 60_000);

  // upload.tsx:48 传入 now + 5min，修正为回看 5 分钟
  const future = new Date(now + 5 * 60_000);
  assert.equal(normalizeWindowStart(future, now).getTime(), now - 5 * 60_000);
});

test("isRateLimited enforces at most N calls (no off-by-one)", () => {
  assert.equal(isRateLimited(0, 5), false);
  assert.equal(isRateLimited(4, 5), false);
  assert.equal(isRateLimited(5, 5), true);
  assert.equal(isRateLimited(6, 5), true);
});
