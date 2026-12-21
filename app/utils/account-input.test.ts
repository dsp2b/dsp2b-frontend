import test from "node:test";
import assert from "node:assert/strict";
import {
  checkPasswordRules,
  emailLookupCandidates,
  isAllowedEmailDomain,
  isStrongPassword,
  isUsernameValid,
  isValidCodeFormat,
  isValidEmailFormat,
  normalizeEmail,
  resolveSupportedLng,
  validateLoginInput,
  validateRegisterInput,
  validateResetInput,
  validateSendCodeInput,
} from "./account-input.ts";

test("normalizeEmail 去除首尾空格并转为小写，emailLookupCandidates 保留大小写变体", () => {
  assert.deepEqual(normalizeEmail("  User@QQ.COM  "), {
    trimmed: "User@QQ.COM",
    normalized: "user@qq.com",
  });
  assert.deepEqual(emailLookupCandidates("  User@QQ.COM  "), [
    "user@qq.com",
    "User@qq.com",
    "User@QQ.COM",
  ]);
  assert.deepEqual(emailLookupCandidates("user@qq.com"), ["user@qq.com"]);
});

test("isAllowedEmailDomain 按完整域名匹配，拒绝 evilqq.com 和子域", () => {
  assert.equal(isAllowedEmailDomain("a@qq.com"), true);
  assert.equal(isAllowedEmailDomain("a@QQ.COM"), true);
  assert.equal(isAllowedEmailDomain("a@163.com"), true);
  assert.equal(isAllowedEmailDomain("a@gmail.com"), true);
  assert.equal(isAllowedEmailDomain("a@outlook.com"), true);
  assert.equal(isAllowedEmailDomain("a@evilqq.com"), false);
  assert.equal(isAllowedEmailDomain("a@sub.qq.com"), false);
  assert.equal(isAllowedEmailDomain("qq.com"), false);
  assert.equal(isAllowedEmailDomain("a@b@qq.com"), false);
});

test("isValidEmailFormat 校验基本邮箱格式", () => {
  assert.equal(isValidEmailFormat("a@qq.com"), true);
  assert.equal(isValidEmailFormat("a.b+1@example.org"), true);
  assert.equal(isValidEmailFormat("not-an-email"), false);
  assert.equal(isValidEmailFormat("a@"), false);
  assert.equal(isValidEmailFormat("@qq.com"), false);
  assert.equal(isValidEmailFormat("a b@qq.com"), false);
});

test("isUsernameValid 按 4-20 字节校验", () => {
  assert.equal(isUsernameValid("abc"), false);
  assert.equal(isUsernameValid("abcd"), true);
  assert.equal(isUsernameValid("a".repeat(20)), true);
  assert.equal(isUsernameValid("a".repeat(21)), false);
  // 中文占 3 字节：2 字 = 6 字节，6 字 = 18 字节，7 字 = 21 字节
  assert.equal(isUsernameValid("球"), false);
  assert.equal(isUsernameValid("球友"), true);
  assert.equal(isUsernameValid("戴森球蓝图站"), true);
  assert.equal(isUsernameValid("戴森球蓝图站点"), false);
});

test("isStrongPassword 要求至少 8 位且包含字母和数字", () => {
  assert.equal(isStrongPassword("abc1234"), false);
  assert.equal(isStrongPassword("abcdefgh"), false);
  assert.equal(isStrongPassword("12345678"), false);
  assert.equal(isStrongPassword("abcdefg1"), true);
  assert.equal(isStrongPassword("ABCDEFG1"), true);
});

test("isValidCodeFormat 要求 6 位数字", () => {
  assert.equal(isValidCodeFormat("012345"), true);
  assert.equal(isValidCodeFormat("12345"), false);
  assert.equal(isValidCodeFormat("12345a"), false);
});

test("resolveSupportedLng 只接受 zh-CN 和 en，其余返回 null", () => {
  assert.equal(resolveSupportedLng("zh-CN"), "zh-CN");
  assert.equal(resolveSupportedLng("en"), "en");
  assert.equal(resolveSupportedLng("fr"), null);
  assert.equal(resolveSupportedLng(undefined), null);
});

test("validateSendCodeInput 注册检查域名后缀，找回密码只检查邮箱格式", () => {
  assert.deepEqual(
    validateSendCodeInput({ email: "a@evilqq.com", purpose: "register" }),
    { email: "email_domain_not_allowed" }
  );
  assert.deepEqual(
    validateSendCodeInput({ email: "a@evilqq.com", purpose: "reset" }),
    {}
  );
  assert.deepEqual(
    validateSendCodeInput({ email: "bad", purpose: "reset" }),
    { email: "email_invalid" }
  );
});

test("validateRegisterInput 一次返回全部字段错误", () => {
  assert.deepEqual(
    validateRegisterInput({
      email: "a@evilqq.com",
      code: "12",
      username: "ab",
      password: "123",
    }),
    {
      email: "email_domain_not_allowed",
      code: "code_required",
      username: "username_invalid",
      password: "password_too_simple",
    }
  );
});

test("validateResetInput 与 validateLoginInput 一次返回全部字段错误", () => {
  assert.deepEqual(
    validateResetInput({
      email: "bad",
      code: "",
      password: "short",
    }),
    {
      email: "email_invalid",
      code: "code_required",
      password: "password_too_simple",
    }
  );
  assert.deepEqual(
    validateLoginInput({ username: "", password: "" }),
    {
      username: "username_required",
      password: "password_required",
    }
  );
});

test("checkPasswordRules 逐项检查密码要求", () => {
  assert.deepEqual(checkPasswordRules("abc"), {
    minLength: false,
    hasLetter: true,
    hasDigit: false,
    allMet: false,
  });
  assert.deepEqual(checkPasswordRules("12345678"), {
    minLength: true,
    hasLetter: false,
    hasDigit: true,
    allMet: false,
  });
  assert.deepEqual(checkPasswordRules("Pass1234"), {
    minLength: true,
    hasLetter: true,
    hasDigit: true,
    allMet: true,
  });
});
