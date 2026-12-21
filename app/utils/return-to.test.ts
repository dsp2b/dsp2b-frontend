import test from "node:test";
import assert from "node:assert/strict";
import {
  buildAuthModeUrl,
  buildLoginUrl,
  checkPasswordRules,
  computeRemainingSeconds,
  extractLocaleFromPath,
  normalizeVerifyCodeInput,
  resolveReturnTo,
  safeReturnTo,
} from "./return-to.ts";
import {
  PENDING_ACTION_TTL_MS,
  consumePendingActionForPath,
  readLastAuthMethod,
  savePendingAction,
  writeLastAuthMethod,
  type StorageLike,
} from "../components/auth/pending-action.ts";

test("safeReturnTo 接受合法站内路径并保留查询参数与锚点", () => {
  assert.equal(safeReturnTo("/zh-CN"), "/zh-CN");
  assert.equal(safeReturnTo("/en/blueprint/abc123"), "/en/blueprint/abc123");
  assert.equal(
    safeReturnTo("/zh-CN/blueprint/abc123?sort=newest#comments"),
    "/zh-CN/blueprint/abc123?sort=newest#comments"
  );
  assert.equal(
    safeReturnTo("/zh-CN/create/blueprint"),
    "/zh-CN/create/blueprint"
  );
  assert.equal(safeReturnTo("/zh-CN/user/edit"), "/zh-CN/user/edit");
  assert.equal(
    safeReturnTo("/zh-CN?tags=1201&keyword=%E9%93%81%E5%9D%97"),
    "/zh-CN?tags=1201&keyword=%E9%93%81%E5%9D%97"
  );
});

test("safeReturnTo 拒绝外部地址、双斜杠、反斜杠、协议与控制字符（含解码后）", () => {
  const rejected = [
    null,
    undefined,
    "",
    "   ",
    "https://evil.example/zh-CN",
    "http://evil.example",
    "javascript:alert(1)",
    "data:text/html,hi",
    "zh-CN/blueprint/1",
    "//evil.example",
    "//evil.example/zh-CN",
    "///evil.example",
    "/\\evil.example",
    "/\\\\evil.example",
    "/zh-CN\\evil",
    "/%2f/evil.example",
    "/%2F%2Fevil.example",
    "/%5cevil.example",
    "/%5Cevil.example",
    "/%252f/evil.example",
    "/%255cevil.example",
    "/zh-CN\r\nSet-Cookie: a=1",
    "/zh-CN%0d%0aSet-Cookie:a=1",
    "/zh-CN\x00evil",
    "/zh-CN%00evil",
    "/zh-CN%7fevil",
    "/zh-CN/%E0%A4%A", // 非法百分号编码
    "/http://evil.example",
    "/zh-CN/https://evil.example",
    "/javascript:alert(1)",
    "/%6aavascript:alert(1)",
  ];
  for (const input of rejected) {
    assert.equal(safeReturnTo(input), null, `expected null for ${JSON.stringify(input)}`);
  }
});

test("safeReturnTo 拒绝登录、注册、找回密码、退出与 web-api 路径", () => {
  const blocked = [
    "/login",
    "/login/oauth?type=qq",
    "/login/logout",
    "/login/discord/callback",
    "/register",
    "/reset",
    "/logout",
    "/web-api/auth",
    "/web-api/blueprint/1",
    "/zh-CN/login",
    "/zh-CN/login?return_to=/zh-CN",
    "/zh-CN/register",
    "/zh-CN/reset",
    "/zh-CN/logout",
    "/en/login",
    "/en/register",
    "/en/reset",
    "/ZH-CN/LOGIN",
    "/zh-CN/%6cogin",
    "/%77eb-api/auth",
  ];
  for (const input of blocked) {
    assert.equal(safeReturnTo(input), null, `expected null for ${JSON.stringify(input)}`);
  }
});

test("resolveReturnTo 非法地址回退到当前语言首页", () => {
  assert.equal(resolveReturnTo("//evil.example", "zh-CN"), "/zh-CN");
  assert.equal(resolveReturnTo(null, "en"), "/en");
  assert.equal(
    resolveReturnTo("/en/blueprint/42", "zh-CN"),
    "/en/blueprint/42"
  );
});

test("extractLocaleFromPath 从路径提取语言", () => {
  assert.equal(extractLocaleFromPath("/zh-CN/blueprint/1"), "zh-CN");
  assert.equal(extractLocaleFromPath("/en/user/edit"), "en");
  assert.equal(extractLocaleFromPath("/zh-cn/collection"), "zh-CN");
  assert.equal(extractLocaleFromPath("/"), null);
  assert.equal(extractLocaleFromPath("/fr/blueprint/1"), null);
  assert.equal(extractLocaleFromPath(null), null);
});

test("buildLoginUrl 与 buildAuthModeUrl 仅附带安全的 return_to", () => {
  assert.equal(
    buildLoginUrl("zh-CN", "/zh-CN/blueprint/1"),
    "/zh-CN/login?return_to=%2Fzh-CN%2Fblueprint%2F1"
  );
  assert.equal(buildLoginUrl("zh-CN", "//evil.example"), "/zh-CN/login");
  assert.equal(
    buildLoginUrl("en", "/en/blueprint/1", {
      oauth_error: "cancelled",
      provider: "discord",
    }),
    "/en/login?return_to=%2Fen%2Fblueprint%2F1&oauth_error=cancelled&provider=discord"
  );
  assert.equal(
    buildAuthModeUrl("zh-CN", "reset", "/zh-CN/create/blueprint"),
    "/zh-CN/reset?return_to=%2Fzh-CN%2Fcreate%2Fblueprint"
  );
  assert.equal(buildAuthModeUrl("en", "register", "/en/login"), "/en/register");
});

test("normalizeVerifyCodeInput 去除空格与非数字并截断为 6 位", () => {
  assert.equal(normalizeVerifyCodeInput(" 123 456 "), "123456");
  assert.equal(normalizeVerifyCodeInput("12-34-56-78"), "123456");
  assert.equal(normalizeVerifyCodeInput("abc98"), "98");
});

test("computeRemainingSeconds 按截止时间戳计算剩余秒数，标签页休眠后仍准确", () => {
  const deadline = 1_000_000 + 60_000;
  assert.equal(computeRemainingSeconds(deadline, 1_000_000), 60);
  assert.equal(computeRemainingSeconds(deadline, 1_000_000 + 45_200), 15);
  assert.equal(computeRemainingSeconds(deadline, 1_000_000 + 60_000), 0);
  assert.equal(computeRemainingSeconds(deadline, 1_000_000 + 90_000), 0);
  assert.equal(computeRemainingSeconds(null, 1_000_000), 0);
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

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => map.set(k, v),
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

test("pending-action 仅在 15 分钟内且回到同一路径时执行一次", () => {
  const storage = createMemoryStorage();
  const now = 1_700_000_000_000;
  savePendingAction(
    storage,
    { kind: "like", payload: { id: "bp1", liked: true } },
    "/zh-CN/blueprint/bp1",
    now
  );

  // 不同路径不消费
  assert.equal(
    consumePendingActionForPath(storage, "/zh-CN", now + 1000),
    null
  );

  // 同一路径消费一次
  assert.deepEqual(
    consumePendingActionForPath(storage, "/zh-CN/blueprint/bp1", now + 1000),
    { kind: "like", payload: { id: "bp1", liked: true } }
  );

  // 第二次已被清除，不再执行
  assert.equal(
    consumePendingActionForPath(storage, "/zh-CN/blueprint/bp1", now + 2000),
    null
  );

  // 超过 15 分钟失效
  savePendingAction(
    storage,
    { kind: "like", payload: { id: "bp2", liked: true } },
    "/zh-CN/blueprint/bp2",
    now
  );
  assert.equal(
    consumePendingActionForPath(
      storage,
      "/zh-CN/blueprint/bp2",
      now + PENDING_ACTION_TTL_MS + 1
    ),
    null
  );
});

test("lastAuthMethod 仅保存登录方式，拒绝无关值", () => {
  const storage = createMemoryStorage();
  assert.equal(readLastAuthMethod(storage), null);
  writeLastAuthMethod(storage, "qq");
  assert.equal(readLastAuthMethod(storage), "qq");
  writeLastAuthMethod(storage, "discord");
  assert.equal(readLastAuthMethod(storage), "discord");
  writeLastAuthMethod(storage, "password");
  assert.equal(readLastAuthMethod(storage), "password");
  storage.setItem("dsp2b_last_auth_method", "user@example.com");
  assert.equal(readLastAuthMethod(storage), null);
});

test("safeReturnTo 保留含百分号的搜索条件", () => {
  assert.equal(safeReturnTo("/zh-CN?keyword=100%25"), "/zh-CN?keyword=100%25");
  assert.equal(safeReturnTo("/zh-CN?keyword=%"), null);
});
