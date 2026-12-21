import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync } from "node:fs";
import { PREVIEW_IMAGE, tools } from "./tools.ts";

const MAINTAINED = ["zh-CN", "en"] as const;
const ROUTE = "app/routes/$lng.tools.tsx";

function dictionary(lng: string): Record<string, unknown> {
  return JSON.parse(readFileSync(`public/locales/${lng}/tools.json`, "utf8"));
}

function keyPaths(value: unknown, prefix = ""): string[] {
  if (value === null || typeof value !== "object") return [prefix];
  return Object.entries(value).flatMap(([key, child]) =>
    keyPaths(child, prefix ? `${prefix}.${key}` : key)
  );
}

test("第一个工具是 3D 预览，计算器是 dsp-calc.pro 和 dsq.svlik.com", () => {
  assert.ok(tools.length >= 3);
  assert.equal(tools[0].id, "preview");
  assert.equal(tools[0].group, "preview");
  assert.equal(tools[0].url, "https://dsp2b.github.io/dsp_blueprint_editor/");
  const calculators = tools.filter((tool) => tool.group === "calculator");
  assert.deepEqual(
    new Set(calculators.map((tool) => tool.url)),
    new Set(["https://dsp-calc.pro/", "https://dsq.svlik.com/"])
  );
  assert.equal(tools.filter((tool) => tool.group === "preview").length, 1);
  for (const tool of calculators) {
    assert.ok(tool.gameVersion, `${tool.id} 缺少支持的游戏版本`);
  }
  assert.equal(
    tools.find((tool) => tool.url === "https://dsq.svlik.com/")?.gameVersion,
    "0.10.35"
  );
  assert.equal(
    tools.find((tool) => tool.url === "https://dsp-calc.pro/")?.gameVersion,
    "0.10.31"
  );
});

test("所有工具地址是 https 且唯一，显示的主机名与地址一致", () => {
  const urls = tools.map((tool) => tool.url);
  assert.equal(new Set(urls).size, urls.length);
  for (const tool of tools) {
    const url = new URL(tool.url);
    assert.equal(url.protocol, "https:", tool.url);
    assert.equal(tool.host, url.host, tool.id);
  }
});

test("工具数据和页面不含已下线的 cying.xyz 与旧 svlik 地址", () => {
  const files = [
    "app/utils/tools.ts",
    ROUTE,
    ...MAINTAINED.map((lng) => `public/locales/${lng}/tools.json`),
  ];
  for (const file of files) {
    assert.ok(!existsSync(file) || !readFileSync(file, "utf8").includes("cying.xyz"), file);
    assert.ok(
      !existsSync(file) || !readFileSync(file, "utf8").includes("www.svlik.com/t/dsq"),
      file
    );
  }
});

test("工具数据的文字键在中英文里都有非空译文", () => {
  const dictionaries = Object.fromEntries(
    MAINTAINED.map((lng) => [lng, dictionary(lng)])
  ) as Record<string, Record<string, unknown>>;
  const dataKeys = tools.flatMap((tool) => [
    tool.nameKey,
    tool.descKey,
    ...tool.featureKeys,
    ...(tool.gameVersion ? [tool.gameVersionKey ?? ""] : []),
  ]);
  assert.ok(dataKeys.length > 0);
  for (const key of dataKeys) {
    for (const lng of MAINTAINED) {
      const value = dictionaries[lng][key];
      assert.ok(
        typeof value === "string" && value.trim().length > 0 && value === value.trim(),
        `${lng}/tools.json 缺少键 ${key}`
      );
    }
  }
});

test("中英文工具语言文件键完全一致", () => {
  const [base, other] = MAINTAINED;
  assert.deepEqual(keyPaths(dictionary(other)).sort(), keyPaths(dictionary(base)).sort());
});

test("工具页不使用 antd，带头像同款页面标题和 tools 语言文件", () => {
  const source = readFileSync(ROUTE, "utf8");
  assert.ok(!/from\s+["']antd["']/.test(source), "工具页仍引用 antd");
  assert.ok(!/from\s+["']@ant-design\//.test(source), "工具页仍引用 antd 图标");
  assert.match(source, /i18n:\s*\[[^\]]*["']tools["']/);
});

test("3D 预览使用 public/images/tools 下的 webp 图片，少于 150 KB，尺寸已定", () => {
  assert.match(PREVIEW_IMAGE.src, /^\/images\/tools\/[^/]+\.webp$/);
  assert.ok(PREVIEW_IMAGE.width > 0 && PREVIEW_IMAGE.height > 0);
  const file = `public${PREVIEW_IMAGE.src}`;
  assert.ok(existsSync(file), `缺少图片 ${file}`);
  const bytes = statSync(file).size;
  assert.ok(bytes < 150 * 1024, `图片 ${bytes} 字节，超过 150 KB`);
  const header = readFileSync(file).subarray(0, 12).toString("ascii");
  assert.equal(header.slice(0, 4), "RIFF");
  assert.equal(header.slice(8, 12), "WEBP");
});
