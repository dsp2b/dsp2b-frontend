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
