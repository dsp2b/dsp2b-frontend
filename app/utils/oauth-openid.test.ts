import test from "node:test";
import assert from "node:assert/strict";
import { SKIP_WITHOUT_DB, loadApp, newId, seeder, type App } from "../../test/load-app.ts";
import { discordOAuth, qqOAuth } from "./oauth/providers.server.ts";

async function withFetch<T>(reply: () => Response, fn: () => Promise<T>): Promise<T> {
  const original = globalThis.fetch;
  globalThis.fetch = (async () => reply()) as typeof fetch;
  try {
    return await fn();
  } finally {
    globalThis.fetch = original;
  }
}

test("QQ 返回 200 但没有可用的 openid 时抛错，不返回资料", async () => {
  for (const body of [
    { error: 100016, error_description: "access token check failed" },
    { openid: "" },
    { openid: "  " },
    { openid: 123 },
    { openid: null },
  ]) {
    await assert.rejects(
      withFetch(() => Response.json(body), () => qqOAuth.fetchProfile("t", "cid")),
      /openid/,
      JSON.stringify(body)
    );
  }
  const profile = await withFetch(
    () => Response.json({ openid: "OPENID-1", nickname: "昵称" }),
    () => qqOAuth.fetchProfile("t", "cid")
  );
  assert.equal(profile.id, "OPENID-1");
});

test("Discord 返回 200 但没有可用的 id 时抛错", async () => {
  for (const body of [{}, { id: "" }, { id: 42 }, { id: null }]) {
    await assert.rejects(
      withFetch(() => Response.json(body), () => discordOAuth.fetchProfile("t", "cid")),
      /missing id/,
      JSON.stringify(body)
    );
  }
});

test("oauthVerify 拿到空 openid 时拒绝，不会登录到别人的 QQ 账号，也不新建账号", { skip: SKIP_WITHOUT_DB }, async (t) => {
  let app: App | undefined;
  let seed: Awaited<ReturnType<typeof seeder>> | undefined;
  t.after(async () => {
    await seed?.cleanup();
    await app?.close();
  });
  app = await loadApp();
  seed = await seeder(app);
  const { oauthVerify } = await app.load("services/auth.server.ts");
  const victim = await seed.user();
  await seed.prisma.oauth.create({
    data: { user_id: victim.id, type: "qq", openid: `victim-${newId()}` },
  });
  // 其他测试同时也在建账号（用户名是 seeder 的格式），不能只比总数
  const accounts = async () =>
    (await seed!.prisma.user.findMany({ select: { username: true } }))
      .map((user) => user.username)
      .filter((name) => !/^t[0-9a-f]{10}\d+$/.test(name));
  for (const bad of [undefined, null, "", "   "]) {
    const before = await accounts();
    await assert.rejects(
      oauthVerify(new Request("http://site.test/login/qq/callback"), bad, "qq", {}),
      /openid/,
      String(bad)
    );
    assert.deepEqual(await accounts(), before);
  }
});
