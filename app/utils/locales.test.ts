import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { localeLoadPath } from "./locales.ts";
import { SYSTEM_TAG_KEYS } from "./blueprint-tag.ts";

test("localeLoadPath 带构建版本号，部署后浏览器不会继续用旧翻译缓存", () => {
  assert.equal(
    localeLoadPath("d39df3c2"),
    "/locales/{{lng}}/{{ns}}.json?v=d39df3c2"
  );
  assert.equal(localeLoadPath(undefined), "/locales/{{lng}}/{{ns}}.json");
  assert.equal(localeLoadPath("a b"), "/locales/{{lng}}/{{ns}}.json?v=a%20b");
});

test("Remix 路由不得占用 /api 前缀（生产 ingress 把 /api 整个转给 dsp2b-go）", () => {
  const routes = readdirSync("app/routes") // 在仓库根目录运行 node --test;
  assert.deepEqual(
    routes.filter((f) => f === "api" || f.startsWith("api.")),
    []
  );
  assert.ok(routes.includes("open-api.blueprint.$id.ts"));
});

// 站点自己维护的两种语言；ach-UG 由 Crowdin 生成，不在这里比对
const MAINTAINED = ["zh-CN", "en"] as const;
const LOCALES = path.join("public", "locales");

function namespaceFiles(lng: string): string[] {
  const dir = path.join(LOCALES, lng);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((file) => file.endsWith(".json"))
    .sort();
}

function loadNamespace(lng: string, file: string): unknown {
  return JSON.parse(readFileSync(path.join(LOCALES, lng, file), "utf8"));
}

// 嵌套对象的键摊平成 a.b.c，方便逐个比对
function flattenKeys(value: unknown, prefix = ""): string[] {
  if (value === null || typeof value !== "object") return [prefix];
  return Object.entries(value)
    .flatMap(([key, child]) =>
      flattenKeys(child, prefix ? `${prefix}.${key}` : key)
    )
    .sort();
}

test("zh-CN 与 en 的语言文件一一对应，每个文件的键完全一致", () => {
  const [base, other] = MAINTAINED;
  const baseFiles = namespaceFiles(base);
  assert.ok(baseFiles.length > 0, `${base} 下没有语言文件`);
  assert.deepEqual(namespaceFiles(other), baseFiles);
  for (const file of baseFiles) {
    assert.ok(
      file !== "translation",
      `不要占用 i18next 默认的 translation 命名空间：${file}`
    );
    assert.deepEqual(
      flattenKeys(loadNamespace(other, file)),
      flattenKeys(loadNamespace(base, file)),
      `${other}/${file} 与 ${base}/${file} 的键不一致`
    );
  }
});

test("英文语言文件不混入中文字符", () => {
  const cjkRe = /[\u4e00-\u9fff]/;
  const offenders: string[] = [];
  for (const file of namespaceFiles("en")) {
    const dict = loadNamespace("en", file) as Record<string, unknown>;
    for (const [key, val] of Object.entries(dict)) {
      if (typeof val === "string" && cjkRe.test(val)) {
        offenders.push(`en/${file}:${key} = ${val}`);
      }
    }
  }
  assert.deepEqual(offenders, [], `英文语言文件仍包含中文：\n${offenders.join("\n")}`);
});

// 组件里通过 t("...") 取的键；只认 ui 命名空间
function translationKeys(file: string): string[] {
  const source = readFileSync(file, "utf8");
  return [...source.matchAll(/\bt\(\s*"([a-z0-9_]+)"/g)].map((m) =>
    m[1]
  );
}

test("组件自带的文字都有中英文译文", () => {
  for (const lng of MAINTAINED) {
    assert.ok(
      existsSync(path.join(LOCALES, lng, "ui.json")),
      `缺少 ${lng}/ui.json`
    );
  }
  const dictionaries = Object.fromEntries(
    MAINTAINED.map((lng) => [lng, loadNamespace(lng, "ui.json") as Record<string, unknown>])
  );

  const sourceFiles = readdirSync("app/components/ui")
    .filter((file) => file.endsWith(".tsx"))
    .map((file) => path.join("app", "components", "ui", file));
  const used = new Set(sourceFiles.flatMap(translationKeys));
  // 组件库里写死的提示文字，缺一个键就会在页面上直接显示键名
  for (const key of ["close", "previous", "next", "loading"]) {
    assert.ok(used.has(key), `没有组件用到自带文字 ${key}`);
  }

  for (const key of used) {
    for (const lng of MAINTAINED) {
      const value = dictionaries[lng][key];
      assert.ok(
        typeof value === "string" && value.trim().length > 0 && value === value.trim(),
        `${lng}/ui.json 缺少键 ${key}，或译文为空、首尾有空格`
      );
    }
  }
});

test("ui 命名空间只放用得到的键，译文都是去掉首尾空格的非空字符串", () => {
  const sourceFiles = readdirSync("app/components/ui")
    .filter((file) => file.endsWith(".tsx"))
    .map((file) => path.join("app", "components", "ui", file));
  const used = new Set(sourceFiles.flatMap(translationKeys));
  for (const lng of MAINTAINED) {
    const dictionary = loadNamespace(lng, "ui.json") as Record<string, unknown>;
    for (const key of Object.keys(dictionary)) {
      assert.ok(used.has(key), `${lng}/ui.json 的 ${key} 没有任何地方用到`);
    }
    for (const [key, value] of Object.entries(dictionary)) {
      assert.match(key, /^[a-z0-9_]+$/, `${lng}/ui.json 的键 ${key} 不是小写下划线`);
      assert.ok(
        typeof value === "string" && value.trim().length > 0 && value === value.trim(),
        `${lng}/ui.json 的 ${key} 译文为空或首尾有空格`
      );
    }
  }
});

test("每个系统特点在 list/detail/filter/publish 命名空间都有中英文文案", () => {
  for (const lng of MAINTAINED) {
    const listDict = loadNamespace(lng, "list.json") as Record<string, unknown>;
    const detailDict = loadNamespace(lng, "detail.json") as Record<string, unknown>;
    const filterDict = loadNamespace(lng, "filter.json") as Record<string, unknown>;
    const publishDict = loadNamespace(lng, "publish.json") as Record<string, unknown>;
    for (const key of SYSTEM_TAG_KEYS) {
      for (const [ns, dict] of [
        ["list.json", listDict],
        ["detail.json", detailDict],
        ["filter.json", filterDict],
        ["publish.json", publishDict],
      ] as const) {
        const name = dict[`trait_${key}`];
        assert.ok(
          typeof name === "string" && name.trim().length > 0,
          `${lng}/${ns} 缺少 trait_${key}`
        );
      }
      for (const [ns, dict] of [
        ["detail.json", detailDict],
        ["filter.json", filterDict],
        ["publish.json", publishDict],
      ] as const) {
        const desc = dict[`trait_${key}_desc`];
        assert.ok(
          typeof desc === "string" && desc.trim().length > 0,
          `${lng}/${ns} 缺少 trait_${key}_desc`
        );
      }
    }
  }
});
