import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import routes from "../routes.ts";
import {
  buildAuthorizationURL,
  discordOAuth,
  qqOAuth,
} from "./oauth/providers.server.ts";
import {
  ERR_BIND_DISCORD,
  ERR_BIND_QQ,
  buildOAuthErrorRedirect,
  classifyOAuthCallbackFailure,
  readOAuthFlowCookie,
  resolveOAuthLocale,
  startOAuthFlow,
} from "../routes/login/oauth-state.server.ts";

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

  const diskRouteFiles: string[] = [];
  const scanDir = (dir: string, relPrefix: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const rel = `${relPrefix}/${entry.name}`;
      if (entry.isDirectory()) {
        scanDir(path.join(dir, entry.name), rel);
      } else if (
        /\.(ts|tsx)$/.test(entry.name) &&
        !entry.name.endsWith(".server.ts") &&
        !entry.name.endsWith(".test.ts")
      ) {
        diskRouteFiles.push(rel);
      }
    }
  };
  scanDir(path.join("app", "routes"), "routes");

  assert.equal(new Set(seenFiles).size, seenFiles.length, "Duplicate route file in app/routes.ts");
  assert.deepEqual([...seenFiles].sort(), [...diskRouteFiles].sort());
});

test("startOAuthFlow 把 return_to 写入签名 cookie，不放进第三方授权 URL", async () => {
  const resp = await startOAuthFlow(discordOAuth, {
    returnTo: "/en/blueprint/bp1",
    lng: "en",
    binding: false,
  });
  assert.equal(resp.status, 302);
  const location = resp.headers.get("Location");
  const setCookie = resp.headers.get("Set-Cookie");
  assert.ok(location);
  assert.ok(setCookie);

  const authUrl = new URL(location);
  assert.equal(authUrl.searchParams.get("return_to"), null);
  assert.ok(!location.includes("blueprint"));
  const state = authUrl.searchParams.get("state");
  assert.ok(state && state.length === 32);

  const cookiePair = setCookie.split(";")[0];
  const cbReq = new Request("https://www.dsp2b.com/login/discord/callback", {
    headers: { Cookie: cookiePair },
  });
  const parsed = await readOAuthFlowCookie(cbReq);
  assert.deepEqual(parsed, {
    state,
    returnTo: "/en/blueprint/bp1",
    lng: "en",
    binding: false,
  });

  // 篡改签名 cookie 后解析为 null
  const tamperedReq = new Request("https://www.dsp2b.com/login/discord/callback", {
    headers: { Cookie: cookiePair + "tampered" },
  });
  assert.equal(await readOAuthFlowCookie(tamperedReq), null);
});

test("startOAuthFlow 拒绝把外部 return_to 写入状态 cookie", async () => {
  const resp = await startOAuthFlow(qqOAuth, {
    returnTo: "//evil.example/phish",
    lng: "zh-CN",
    binding: false,
  });
  const cookiePair = resp.headers.get("Set-Cookie")!.split(";")[0];
  const parsed = await readOAuthFlowCookie(
    new Request("https://www.dsp2b.com/login/qq/callback", {
      headers: { Cookie: cookiePair },
    })
  );
  assert.equal(parsed?.returnTo, null);
});

test("resolveOAuthLocale 优先取 return_to 中的语言，其次 cookie", () => {
  assert.equal(
    resolveOAuthLocale({
      returnTo: "/en/blueprint/1",
      cookieLng: "zh-CN",
      langCookieValue: "zh-CN",
    }),
    "en"
  );
  assert.equal(
    resolveOAuthLocale({
      returnTo: null,
      cookieLng: "en",
      langCookieValue: "zh-CN",
    }),
    "en"
  );
  assert.equal(
    resolveOAuthLocale({
      returnTo: null,
      cookieLng: null,
      langCookieValue: "en",
    }),
    "en"
  );
  assert.equal(resolveOAuthLocale({}), "zh-CN");
});

test("buildOAuthErrorRedirect 登录失败回登录页保留 return_to，绑定冲突回个人资料页且区分 QQ/Discord 错误码", () => {
  assert.equal(
    buildOAuthErrorRedirect({
      provider: "discord",
      reason: "cancelled",
      lng: "en",
      returnTo: "/en/blueprint/42",
      binding: false,
    }),
    "/en/login?return_to=%2Fen%2Fblueprint%2F42&oauth_error=cancelled&provider=discord"
  );

  assert.equal(
    buildOAuthErrorRedirect({
      provider: "qq",
      reason: "already_bound",
      lng: "zh-CN",
      returnTo: null,
      binding: true,
    }),
    `/zh-CN/user/edit?oauth_error=already_bound&provider=qq&code=${ERR_BIND_QQ}`
  );

  assert.equal(
    buildOAuthErrorRedirect({
      provider: "discord",
      reason: "already_bound",
      lng: "en",
      returnTo: "/en/user/edit",
      binding: true,
    }),
    `/en/user/edit?oauth_error=already_bound&provider=discord&code=${ERR_BIND_DISCORD}`
  );

  assert.equal(
    classifyOAuthCallbackFailure(
      new URL("https://www.dsp2b.com/login/discord/callback?error=access_denied")
    ),
    "cancelled"
  );
  assert.equal(
    classifyOAuthCallbackFailure(
      new URL("https://www.dsp2b.com/login/discord/callback?error=server_error")
    ),
    "failed"
  );
});
