import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import routes from "../routes.ts";
import {
  buildAuthorizationURL,
  discordOAuth,
  qqOAuth,
  startOAuthRedirect,
  validateOAuthState,
} from "./oauth/providers.server.ts";

test("buildAuthorizationURL 正确构造 OAuth2 授权跳转参数", () => {
  const url = buildAuthorizationURL(
    {
      authorizationURL: "https://example.com/oauth/authorize",
      clientID: () => "cid-123",
      callbackURL: () => "https://www.dsp2b.com/login/discord/callback",
      scope: "identify email",
    },
    "state-xyz"
  );
  assert.equal(url.origin + url.pathname, "https://example.com/oauth/authorize");
  assert.equal(url.searchParams.get("response_type"), "code");
  assert.equal(url.searchParams.get("client_id"), "cid-123");
  assert.equal(
    url.searchParams.get("redirect_uri"),
    "https://www.dsp2b.com/login/discord/callback"
  );
  assert.equal(url.searchParams.get("scope"), "identify email");
  assert.equal(url.searchParams.get("state"), "state-xyz");
});

test("startOAuthRedirect 与 validateOAuthState 校验 CSRF state", async () => {
  const resp = await startOAuthRedirect(discordOAuth);
  assert.equal(resp.status, 302);
  const location = resp.headers.get("Location");
  const setCookie = resp.headers.get("Set-Cookie");
  assert.ok(location);
  assert.ok(setCookie);
  const state = new URL(location).searchParams.get("state");
  assert.ok(state && state.length === 32);

  const cookiePair = setCookie.split(";")[0];
  const validReq = new Request(
    `https://www.dsp2b.com/login/discord/callback?code=abc123&state=${state}`,
    { headers: { Cookie: cookiePair } }
  );
  assert.equal(await validateOAuthState(validReq), "abc123");

  const mismatchReq = new Request(
    "https://www.dsp2b.com/login/discord/callback?code=abc123&state=wrong",
    { headers: { Cookie: cookiePair } }
  );
  assert.equal(await validateOAuthState(mismatchReq), null);

  const noCookieReq = new Request(
    `https://www.dsp2b.com/login/discord/callback?code=abc123&state=${state}`
  );
  assert.equal(await validateOAuthState(noCookieReq), null);
});

test("QQ OAuth token 响应解析兼容 URLSearchParams", async () => {
  const resp = new Response(
    "access_token=qq-token-999&expires_in=7776000&refresh_token=ref-111"
  );
  assert.equal(await qqOAuth.parseTokenResponse(resp), "qq-token-999");
});

test("app/routes.ts 所有路由文件均存在且不占用 /api 前缀", () => {
  const seenFiles: string[] = [];
  const walk = (entries: typeof routes, prefix = "") => {
    for (const entry of entries) {
      const fullPath = entry.path ? `${prefix}/${entry.path}` : prefix;
      assert.ok(
        !fullPath.startsWith("/api/") && fullPath !== "/api",
        `Route must not claim /api: ${fullPath}`
      );
      seenFiles.push(entry.file);
      assert.ok(
        existsSync(path.join("app", entry.file)),
        `Missing route file: app/${entry.file}`
      );
      if (entry.children) {
        walk(entry.children, fullPath);
      }
    }
  };
  walk(routes);
  assert.equal(seenFiles.length, 27);
});
