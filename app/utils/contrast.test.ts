import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

// 正文与控件文字的对比度下限（spec：外观）
const MIN_CONTRAST = 4.5;
const CSS = readFileSync(path.join("app", "styles", "app.css"), "utf8");
const UI_DIR = path.join("app", "components", "ui");

type Rgb = [number, number, number];
type Theme = Map<string, Rgb>;

// 取出 `selector { … }` 块（花括号配对）里的自定义属性
function customProperties(selector: string): Map<string, string> {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const start = CSS.search(new RegExp(`(^|\\n)\\s*${escaped}\\s*\\{`));
  assert.ok(start !== -1, `app.css 里没有 ${selector} { … }`);
  const open = CSS.indexOf("{", start);
  let depth = 1;
  let end = open + 1;
  for (; depth > 0 && end < CSS.length; end++) {
    if (CSS[end] === "{") depth++;
    else if (CSS[end] === "}") depth--;
  }
  const body = CSS.slice(open + 1, end - 1);
  return new Map(
    [...body.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)].map((m) => [
      m[1],
      m[2].trim(),
    ])
  );
}

function parseHex(value: string, token: string): Rgb {
  const m = /^#([0-9a-f]{6})$/i.exec(value);
  assert.ok(m, `${token} 不是 #RRGGBB 形式的颜色：${value}`);
  return [
    Number.parseInt(m[1].slice(0, 2), 16),
    Number.parseInt(m[1].slice(2, 4), 16),
    Number.parseInt(m[1].slice(4, 6), 16),
  ];
}

// 只解析用到的变量；--radius 这类非颜色不在这里。键不带 -- 前缀
function readTheme(selector: string, names: Iterable<string>): Theme {
  const props = customProperties(selector);
  const resolved = new Map<string, Rgb>();
  const resolve = (token: string, seen = new Set<string>()): Rgb => {
    if (resolved.has(token)) return resolved.get(token)!;
    assert.ok(!seen.has(token), `${selector} 里 ${token} 循环引用`);
    const value = props.get(`--${token}`);
    assert.ok(value, `${selector} 里没有定义 --${token}`);
    seen.add(token);
    const ref = /^var\(--([a-z0-9-]+)\)$/.exec(value);
    const rgb = ref ? resolve(ref[1], seen) : parseHex(value, token);
    resolved.set(token, rgb);
    return rgb;
  };
  for (const name of names) resolve(name.replace(/^--/, ""));
  return resolved;
}

// @theme inline 里 --color-x: var(--y)：工具类名 → 主题变量
function colourUtilities(): Map<string, string> {
  const block = customProperties("@theme inline");
  const utilities = new Map<string, string>();
  for (const [utility, value] of block) {
    if (!utility.startsWith("--color-")) continue;
    const ref = /^var\((--[a-z0-9-]+)\)$/.exec(value);
    assert.ok(ref, `${utility} 必须写成 var(--…)，页面才拿不到具体色值`);
    utilities.set(utility.slice("--color-".length), ref[1]);
  }
  assert.ok(utilities.size > 0, "@theme inline 里没有颜色工具类");
  return utilities;
}

function luminance([r, g, b]: Rgb): number {
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrast(fg: Rgb, bg: Rgb): number {
  const a = luminance(fg);
  const b = luminance(bg);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

// 半透明颜色叠在不透明底色上的实际颜色
function blend(top: Rgb, bottom: Rgb, alpha: number): Rgb {
  return [
    Math.round(top[0] * alpha + bottom[0] * (1 - alpha)),
    Math.round(top[1] * alpha + bottom[1] * (1 - alpha)),
    Math.round(top[2] * alpha + bottom[2] * (1 - alpha)),
  ];
}

// 组件里出现文字的表面
const SURFACES = ["background", "card", "popover", "muted", "secondary", "accent"];
const onEverySurface = (text: string, where: string): Pair[] =>
  SURFACES.map((bg) => ({ text, bg, where }));

type Pair = {
  text: string;
  bg: string;
  // 背景是 bg 按这个比例叠在 card（弹层）上，例如高亮的 destructive 菜单项
  tint?: number;
  where: string;
};

// 组件里实际会出现的文字与背景组合；新增组合要加进来
const PAIRS: Pair[] = [
  ...onEverySurface("foreground", "正文、按钮、菜单项"),
  ...onEverySurface("muted-foreground", "说明文字、占位符、未选中的标签页"),
  ...onEverySurface("primary", "链接按钮、链接样式的徽标"),
  { text: "card-foreground", bg: "card", where: "卡片、输入框里的文字" },
  { text: "popover-foreground", bg: "popover", where: "弹层、下拉、菜单" },
  { text: "primary-foreground", bg: "primary", where: "主按钮、复选框勾、默认徽标" },
  { text: "primary-foreground", bg: "primary-hover", where: "悬停时的主按钮" },
  { text: "secondary-foreground", bg: "secondary", where: "次要按钮、secondary 徽标" },
  { text: "accent-foreground", bg: "accent", where: "高亮的菜单项、下拉项、按下的开关按钮" },
  { text: "destructive", bg: "background", where: "错误提示" },
  { text: "destructive", bg: "card", where: "表单错误、destructive 警告框" },
  { text: "destructive", bg: "popover", where: "删除确认框" },
  { text: "destructive", bg: "destructive", tint: 0.1, where: "高亮的 destructive 菜单项" },
  { text: "warning", bg: "background", where: "警告提示" },
  { text: "warning", bg: "card", where: "警告文字" },
  { text: "success", bg: "background", where: "成功提示" },
  { text: "success", bg: "card", where: "成功文字" },
  // 提示气泡是反色
  { text: "background", bg: "foreground", where: "tooltip" },
];

test("深浅两套主题定义同一组语义颜色", () => {
  const light = customProperties(":root");
  const dark = customProperties(".dark");
  assert.deepEqual(
    [...dark.keys()].sort(),
    [...light.keys()].sort(),
    ".dark 与 :root 的变量名不一致"
  );
  // 深色靠 class 生效，放在 html 或 body 上都要能用，所以选择器只能是 .dark
  assert.match(CSS, /(^|\n)\s*\.dark\s*\{/);
  assert.match(CSS, /@custom-variant dark \(&:where\(\.dark, \.dark \*\)\)/);
});

test("@theme 里的每个颜色工具类都指向两套主题都定义了的变量", () => {
  const utilities = colourUtilities();
  const tokens = [...utilities.values()];
  const themes = { light: readTheme(":root", tokens), dark: readTheme(".dark", tokens) };
  for (const name of [
    "background",
    "foreground",
    "card",
    "popover",
    "primary",
    "secondary",
    "muted",
    "accent",
    "destructive",
    "border",
    "input",
    "ring",
    "warning",
    "success",
  ]) {
    assert.ok(utilities.has(name), `缺少颜色工具类 ${name}`);
  }
  for (const [utility, token] of utilities) {
    for (const [themeName, theme] of Object.entries(themes)) {
      assert.ok(
        theme.has(token.replace(/^--/, "")),
        `${themeName} 主题没有定义 ${token}（${utility}）`
      );
    }
  }
});

test("两套主题里用到的文字与背景组合对比度都不低于 4.5:1", () => {
  for (const [themeName, selector] of [
    ["light", ":root"],
    ["dark", ".dark"],
  ] as const) {
    const tokens = new Set(PAIRS.flatMap((p) => [p.text, p.bg, "card"]));
    const theme = readTheme(selector, tokens);
    for (const { text, bg, tint = 0, where } of PAIRS) {
      const background = tint
        ? blend(theme.get(bg)!, theme.get("card")!, tint)
        : theme.get(bg)!;
      const ratio = contrast(theme.get(text)!, background);
      assert.ok(
        ratio >= MIN_CONTRAST,
        `${themeName}：${text} 在 ${bg}${tint ? `（${tint * 100}% 叠在 card 上）` : ""} 上（${where}）只有 ${ratio.toFixed(2)}:1`
      );
    }
  }
});

// 组件源码里用到的文字颜色，如 text-muted-foreground、data-placeholder:text-muted-foreground
function textColoursIn(source: string, names: Set<string>): string[] {
  return [...source.matchAll(/text-([a-z0-9-]+)(\/\d+)?(?![a-z0-9-])/g)]
    .filter((m) => names.has(m[1]))
    .map((m) => m[1]);
}

test("组件用到的每种文字颜色都列进了对比度清单", () => {
  const names = new Set(colourUtilities().keys());
  const listed = new Set(PAIRS.map((p) => p.text));
  const files = readdirSync(UI_DIR).filter((file) => file.endsWith(".tsx"));
  assert.ok(files.length > 0, `${UI_DIR} 下没有组件`);
  for (const file of files) {
    for (const name of textColoursIn(readFileSync(path.join(UI_DIR, file), "utf8"), names)) {
      assert.ok(listed.has(name), `${file} 用了文字颜色 ${name}，但对比度清单里没有`);
    }
  }
});

// text- 后面不是颜色名的，只能是这些字号和对齐工具
const NON_COLOUR_TEXT = new Set([
  "xs", "sm", "base", "lg", "xl", "2xl", "left", "center", "right",
  "balance", "pretty", "wrap", "nowrap", "truncate", "current", "inherit",
])

test("组件里的 text-* 不是拼错的颜色名", () => {
  const names = new Set(colourUtilities().keys())
  for (const file of readdirSync(UI_DIR).filter((f) => f.endsWith(".tsx"))) {
    const source = readFileSync(path.join(UI_DIR, file), "utf8")
    for (const m of source.matchAll(/(?:^|[\s"':[!])text-([a-z][a-z0-9-]*)(?![a-z0-9-])/g)) {
      assert.ok(
        names.has(m[1]) || NON_COLOUR_TEXT.has(m[1]),
        `${file} 里的 text-${m[1]} 既不是语义颜色，也不是已知的文字工具类`
      )
    }
  }
})

test("组件的文字颜色不带透明度，否则实际对比度无法保证", () => {
  const names = new Set(colourUtilities().keys());
  for (const file of readdirSync(UI_DIR).filter((f) => f.endsWith(".tsx"))) {
    const source = readFileSync(path.join(UI_DIR, file), "utf8");
    for (const m of source.matchAll(/text-([a-z0-9-]+)\/(\d+)(?![a-z0-9-])/g)) {
      if (names.has(m[1])) {
        assert.fail(`${file} 里 text-${m[1]}/${m[2]} 带透明度`);
      }
    }
  }
});

test("系统要求减少动态效果时不播放动画", () => {
  assert.match(CSS, /@media \(prefers-reduced-motion: reduce\)/);
});

test("控件 821px 以下高 44px、及以上高 36px", () => {
  // 手机断点与画稿一致，shadcn 组件里的 max-md: 才会落在 820px
  assert.match(CSS, /--breakpoint-md:\s*51\.3125rem/);
  for (const file of ["button.tsx", "input.tsx", "select.tsx", "input-group.tsx", "tabs.tsx"]) {
    const source = readFileSync(path.join(UI_DIR, file), "utf8");
    assert.match(source, /(?:^|[\s"])(?:data-\[size=default\]:)?h-9(?:[\s"]|$)/, `${file} 桌面高度不是 36px`);
    assert.match(source, /max-md:(?:data-\[size=default\]:)?h-11(?:[\s"]|$)/, `${file} 手机高度不是 44px`);
  }
});
