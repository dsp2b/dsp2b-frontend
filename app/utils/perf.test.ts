import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  clientFallbackLng,
  extractI18nResources,
  parseI18nBootstrap,
  serializeI18nBootstrap,
} from "./i18n-bootstrap.ts";

test("server.mjs 保留 Accept-CH 但不发 Critical-CH（避免首访 307 二次 SSR）", () => {
  const srv = readFileSync("server.mjs", "utf8");
  assert.match(srv, /Accept-CH/);
  assert.doesNotMatch(srv, /setHeader\(\s*["']Critical-CH["']/);
});

test("root.tsx 与 i18n.ts 不再引入未使用的 dayjs", () => {
  const root = readFileSync("app/root.tsx", "utf8");
  const i18n = readFileSync("app/i18n.ts", "utf8");
  assert.doesNotMatch(root, /\bdayjs\b/);
  assert.doesNotMatch(i18n, /\bdayjs\b/);
});

test("i18n-bootstrap 安全序列化与解析，并避免完整语言触发冗余 fallback 请求", () => {
  const raw = serializeI18nBootstrap("zh-CN", {
    common: { title: "</script><script>alert(1)</script>\u2028\u2029" },
  });
  assert.ok(!raw.includes("</script>"));
  assert.ok(!raw.includes("\u2028"));
  assert.ok(!raw.includes("\u2029"));

  const parsed = parseI18nBootstrap(raw);
  assert.deepEqual(parsed, {
    lng: "zh-CN",
    resources: {
      "zh-CN": {
        common: { title: "</script><script>alert(1)</script>\u2028\u2029" },
      },
    },
  });

  assert.equal(parseI18nBootstrap(null), null);
  assert.equal(parseI18nBootstrap("{invalid"), null);
  assert.equal(parseI18nBootstrap(JSON.stringify({ lng: 123 })), null);

  const extracted = extractI18nResources(
    {
      getResourceBundle(lng: string, ns: string) {
        if (lng === "zh-CN" && ns === "common") return { ok: "是" };
        return undefined;
      },
    },
    "zh-CN",
    ["common", "missing"]
  );
  assert.deepEqual(extracted, { common: { ok: "是" } });

  const fb = clientFallbackLng();
  assert.deepEqual(fb["zh-CN"], []);
  assert.deepEqual(fb.en, []);
  assert.deepEqual(fb.default, ["en"]);
});

test("详情页与蓝图集详情页由服务端渲染 Markdown，客户端不静态导入 MarkdownView", () => {
  const detail = readFileSync("app/routes/$lng.blueprint.$id.tsx", "utf8");
  const col = readFileSync("app/routes/$lng.collection_.$id.tsx", "utf8");
  assert.doesNotMatch(detail, /import\s+MarkdownView\b/);
  assert.doesNotMatch(col, /import\s+MarkdownView\b/);
});

test("Cover 在 priority 时设置 fetchPriority=high，列表首张卡片标记 priority", () => {
  const cover = readFileSync("app/components/Cover/index.tsx", "utf8");
  const results = readFileSync(
    "app/components/BlueprintList/BlueprintResults.tsx",
    "utf8"
  );
  assert.match(cover, /fetchPriority=\{priority \? "high" : undefined\}/);
  assert.match(results, /priority=\{idx === 0\}/);
});

test("notify.ts 与 auth-context.tsx 不在首屏静态拉入 sonner、auth 翻译与 AuthDialog", () => {
  const notify = readFileSync("app/components/layout/notify.ts", "utf8");
  const authCtx = readFileSync("app/components/auth/auth-context.tsx", "utf8");
  assert.doesNotMatch(notify, /import\s+.*from\s+["']sonner["']/);
  assert.doesNotMatch(authCtx, /useTranslation\(\s*["']auth["']/);
  assert.doesNotMatch(authCtx, /import\s+\{\s*AuthDialog\s*\}\s+from\s+["']\.\/auth-dialog["']/);
});

test("顶栏、列表与详情页不在首屏静态拉入关闭态弹层与菜单依赖，详情页封面回退过滤已失败上传图", () => {
  const header = readFileSync("app/components/layout/header.tsx", "utf8");
  const results = readFileSync("app/components/BlueprintList/BlueprintResults.tsx", "utf8");
  const colList = readFileSync("app/components/CollectionList/index.tsx", "utf8");
  const detail = readFileSync("app/routes/$lng.blueprint.$id.tsx", "utf8");
  const i18nUtil = readFileSync("app/utils/i18n.tsx", "utf8");
  assert.doesNotMatch(header, /from\s+["']~\/components\/ui\/dropdown-menu["']/);
  assert.doesNotMatch(header, /from\s+["']~\/components\/ui\/sheet["']/);
  assert.doesNotMatch(results, /from\s+["']~\/components\/ui\/select["']/);
  assert.doesNotMatch(colList, /from\s+["']~\/components\/ui\/select["']/);
  assert.doesNotMatch(detail, /from\s+["']~\/components\/ui\/alert-dialog["']/);
  assert.doesNotMatch(detail, /from\s+["']~\/components\/ui\/dialog["']/);
  assert.match(detail, /effectiveCoverSources/);
  assert.doesNotMatch(i18nUtil, /\buseTranslation\b/);
});
