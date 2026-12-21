import test from "node:test";
import assert from "node:assert/strict";
import {
  VERIFY_CODE_EXPIRES_MS,
  VERIFY_CODE_MAX_ATTEMPTS,
  evaluateVerifyCodeRecord,
  generateVerifyCode,
  getResendWaitSeconds,
  isVerifyCodeExpired,
  isVerifyCodePurpose,
} from "./verify-code.ts";

test("generateVerifyCode 生成 6 位数字验证码", () => {
  const seen = new Set<string>();
  for (let i = 0; i < 30; i++) {
    const code = generateVerifyCode();
    assert.match(code, /^\d{6}$/);
    seen.add(code);
  }
  assert.ok(seen.size > 1, "验证码应当随机");
});

test("isVerifyCodePurpose 只接受 register 和 reset", () => {
  assert.equal(isVerifyCodePurpose("register"), true);
  assert.equal(isVerifyCodePurpose("reset"), true);
  assert.equal(isVerifyCodePurpose("login"), false);
  assert.equal(isVerifyCodePurpose(""), false);
  assert.equal(isVerifyCodePurpose(null), false);
});

test("getResendWaitSeconds 计算 60 秒重发冷却剩余秒数", () => {
  const now = 1_700_000_000_000;
  assert.equal(getResendWaitSeconds(null, now), 0);
  assert.equal(getResendWaitSeconds(now, now), 60);
  assert.equal(getResendWaitSeconds(now - 10_500, now), 50);
  assert.equal(getResendWaitSeconds(now - 59_100, now), 1);
  assert.equal(getResendWaitSeconds(now - 60_000, now), 0);
  assert.equal(getResendWaitSeconds(now - 120_000, now), 0);
});

test("isVerifyCodeExpired 按 30 分钟有效期判定", () => {
  const now = 1_700_000_000_000;
  assert.equal(isVerifyCodeExpired(now, now), false);
  assert.equal(isVerifyCodeExpired(now - VERIFY_CODE_EXPIRES_MS + 1, now), false);
  assert.equal(isVerifyCodeExpired(now - VERIFY_CODE_EXPIRES_MS, now), true);
  assert.equal(isVerifyCodeExpired(now - VERIFY_CODE_EXPIRES_MS - 1000, now), true);
});

test("evaluateVerifyCodeRecord 拒绝缺失、邮箱不符、用途不符、过期、超限与错误验证码", () => {
  const now = 1_700_000_000_000;
  const base = {
    email: "a@qq.com",
    code: "123456",
    purpose: "register",
    createtime: new Date(now - 60_000),
    attempts: 0,
  };

  assert.deepEqual(
    evaluateVerifyCodeRecord(null, { email: "a@qq.com", code: "123456", purpose: "register" }, now),
    { ok: false, reason: "missing" }
  );

  assert.deepEqual(
    evaluateVerifyCodeRecord(base, { email: "b@qq.com", code: "123456", purpose: "register" }, now),
    { ok: false, reason: "missing" }
  );

  assert.deepEqual(
    evaluateVerifyCodeRecord(base, { email: "a@qq.com", code: "123456", purpose: "reset" }, now),
    { ok: false, reason: "purpose_mismatch" }
  );

  assert.deepEqual(
    evaluateVerifyCodeRecord({ ...base, purpose: null }, { email: "a@qq.com", code: "123456", purpose: "register" }, now),
    { ok: false, reason: "purpose_mismatch" }
  );

  assert.deepEqual(
    evaluateVerifyCodeRecord(
      { ...base, createtime: new Date(now - VERIFY_CODE_EXPIRES_MS) },
      { email: "a@qq.com", code: "123456", purpose: "register" },
      now
    ),
    { ok: false, reason: "expired" }
  );

  assert.deepEqual(
    evaluateVerifyCodeRecord(
      { ...base, attempts: VERIFY_CODE_MAX_ATTEMPTS },
      { email: "a@qq.com", code: "123456", purpose: "register" },
      now
    ),
    { ok: false, reason: "too_many_attempts" }
  );

  assert.deepEqual(
    evaluateVerifyCodeRecord(base, { email: "a@qq.com", code: "654321", purpose: "register" }, now),
    { ok: false, reason: "mismatch" }
  );

  assert.deepEqual(
    evaluateVerifyCodeRecord(base, { email: "a@qq.com", code: "123456", purpose: "register" }, now),
    { ok: true }
  );
});
