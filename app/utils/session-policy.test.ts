import test from "node:test";
import assert from "node:assert/strict";
import {
  SESSION_MAX_AGE,
  isSessionValid,
  oauthEmailToStore,
} from "./session-policy.ts";
import { discordOAuth } from "./oauth/providers.server.ts";

const at = (iso: string) => new Date(iso).getTime();

test("登录 cookie 名不变，有效期 30 天", async () => {
  process.env.SESSION_SECRET ||= "session-policy-test-secret";
  const { sessionStorage } = await import("../services/session.server.ts");
  const session = await sessionStorage.getSession();
  session.set("user", { id: "u1", username: "a", avatar: "" });
  const cookie = await sessionStorage.commitSession(session);
  assert.match(cookie, /^_session=/);
  assert.equal(SESSION_MAX_AGE, 30 * 24 * 60 * 60);
  assert.ok(cookie.includes(`Max-Age=${SESSION_MAX_AGE}`), cookie);
});

test("没改过密码：没有签发时间的旧会话继续有效", () => {
  assert.equal(isSessionValid(null, { password_updated_at: null }), true);
  assert.equal(isSessionValid(undefined, { password_updated_at: null }), true);
  assert.equal(isSessionValid(at("2020-01-01T00:00:00.000Z"), { password_updated_at: null }), true);
});

test("改过密码：没有签发时间的旧会话失效", () => {
  const changed = { password_updated_at: new Date(at("2026-12-21T10:00:00.000Z")) };
  assert.equal(isSessionValid(null, changed), false);
  assert.equal(isSessionValid(undefined, changed), false);
});

test("改过密码：签发早于改密码的会话失效，等于或晚于的保持", () => {
  const pwd = at("2026-12-21T10:00:00.400Z");
  const changed = { password_updated_at: new Date(pwd) };
  assert.equal(isSessionValid(pwd - 1, changed), false);
  assert.equal(isSessionValid(at("2020-01-01T00:00:00.000Z"), changed), false);
  assert.equal(isSessionValid(pwd, changed), true);
  assert.equal(isSessionValid(pwd + 1, changed), true);
});

test("同一秒内改密码：改密码的设备保持登录，改密码前签发的其他设备失效", () => {
  const changed = { password_updated_at: new Date(at("2026-12-21T10:00:00.400Z")) };
  // 改密码的设备在写库后才签发会话
  assert.equal(isSessionValid(at("2026-12-21T10:00:00.450Z"), changed), true);
  // 同一秒内、改密码之前登录的其他设备
  assert.equal(isSessionValid(at("2026-12-21T10:00:00.300Z"), changed), false);
});

test("用户已删除：会话无效", () => {
  assert.equal(isSessionValid(null, null), false);
  assert.equal(isSessionValid(Date.now(), null), false);
});

test("只有已验证的第三方邮箱才会写进账号，并统一去空格转小写", () => {
  assert.equal(oauthEmailToStore("a@b.com", true), "a@b.com");
  assert.equal(oauthEmailToStore("  Alice@Gmail.COM ", true), "alice@gmail.com");
  assert.equal(oauthEmailToStore("   ", true), undefined);
  assert.equal(oauthEmailToStore("a@b.com", false), undefined);
  assert.equal(oauthEmailToStore("a@b.com", undefined), undefined);
  assert.equal(oauthEmailToStore(undefined, true), undefined);
  assert.equal(oauthEmailToStore("", true), undefined);
});

test("Discord 资料读取 verified", async () => {
  const originalFetch = globalThis.fetch;
  const reply = (body: unknown) =>
    (async () =>
      new Response(JSON.stringify(body), {
        status: 200,
        headers: { "content-type": "application/json" },
      })) as typeof fetch;
  try {
    globalThis.fetch = reply({ id: "1", username: "u", email: "a@b.com", verified: true });
    let profile = await discordOAuth.fetchProfile("token", "cid");
    assert.equal(profile.email, "a@b.com");
    assert.equal(profile.verified, true);

    globalThis.fetch = reply({ id: "1", username: "u", email: "a@b.com", verified: false });
    profile = await discordOAuth.fetchProfile("token", "cid");
    assert.equal(profile.email, "a@b.com");
    assert.equal(profile.verified, false);

    // Discord 没给邮箱和 verified
    globalThis.fetch = reply({ id: "1", username: "u" });
    profile = await discordOAuth.fetchProfile("token", "cid");
    assert.equal(profile.email, undefined);
    assert.equal(profile.verified, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
