import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

function walkFiles(dir: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, out);
    } else {
      out.push(full);
    }
  }
  return out;
}

// 去掉单行与块级注释，避免注释里的色值说明触发误报
function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

const ANTD_RE = /\bantd\b|@ant-design/i;
const REMOVED_PACKAGES = [
  "antd",
  "@ant-design/cssinjs",
  "@ant-design/icons",
  "@emotion/hash",
  "react-lazy-load-image-component",
  "@types/react-lazy-load-image-component",
  "@remixicon/react",
];

test("源码、package.json、锁文件、工作区配置与 Vite 配置不再提及 antd 或 @ant-design", () => {
  const offenders: string[] = [];

  const configFiles = [
    "package.json",
    "pnpm-lock.yaml",
    "pnpm-workspace.yaml",
    "vite.config.ts",
  ];
  for (const file of configFiles) {
    const content = readFileSync(file, "utf8");
    if (ANTD_RE.test(content)) {
      offenders.push(file);
    }
  }

  for (const file of walkFiles("app")) {
    // 测试文件自身需要写出 antd 字样来断言其已移除
    if (file.endsWith(".test.ts")) continue;
    const content = readFileSync(file, "utf8");
    if (ANTD_RE.test(content)) {
      offenders.push(file);
    }
  }

  assert.deepEqual(
    offenders,
    [],
    `仍包含 antd 或 @ant-design 引用：${offenders.join(", ")}`
  );
});

test("已移除的旧依赖不再出现在 package.json 与 pnpm-lock.yaml 中", () => {
  const pkg = JSON.parse(readFileSync("package.json", "utf8")) as {
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
  };
  const allDeps = new Set([
    ...Object.keys(pkg.dependencies ?? {}),
    ...Object.keys(pkg.devDependencies ?? {}),
  ]);
  for (const name of REMOVED_PACKAGES) {
    assert.ok(!allDeps.has(name), `package.json 仍包含旧依赖：${name}`);
  }

  const lock = readFileSync("pnpm-lock.yaml", "utf8");
  for (const name of REMOVED_PACKAGES) {
    assert.ok(!lock.includes(name), `pnpm-lock.yaml 仍包含旧依赖：${name}`);
  }
});

test("服务端入口只渲染一次，不做样式提取或流注入", () => {
  const serverEntry = readFileSync("app/entry.server.tsx", "utf8");
  assert.match(serverEntry, /\brenderToPipeableStream\b/);
  assert.doesNotMatch(serverEntry, /\brenderToString\b/);
  assert.doesNotMatch(serverEntry, /\bStyleProvider\b/);
  assert.doesNotMatch(serverEntry, /\bextractStyle\b/);
  assert.doesNotMatch(serverEntry, /\bcreateStyleInjector\b/);
});

test("app.css 与 root.tsx 不再保留 antd 层、旧覆盖规则与 body.dark", () => {
  const css = readFileSync("app/styles/app.css", "utf8");
  assert.doesNotMatch(css, /\bantd\b/);
  assert.doesNotMatch(css, /\.ant-/);
  assert.doesNotMatch(css, /body\.ui-check/);
  assert.doesNotMatch(css, /body\.dark/);

  const root = readFileSync("app/root.tsx", "utf8");
  assert.doesNotMatch(root, /\bStyleProvider\b/);
  assert.doesNotMatch(root, /\bConfigProvider\b/);
  assert.doesNotMatch(root, /document\.body\.classList/);
});

// 允许出现具体色值的文件清单（除此之外的组件与页面只能用 app.css 的语义颜色）：
// - 封面底色与图片深色舞台：Cover、卡片/上传/灯箱/详情页中压在深色封面图上的半透明角标与舞台底
// - 自动头像调色盘与系统标签种子色：planet-avatar.ts、blueprint-tag.ts（供服务端落库，非组件样式）
const ALLOWED_COLOR_LITERAL_FILES = new Set([
  "app/components/Cover/index.tsx",
  "app/components/BlueprintCard/index.tsx",
  "app/components/ImageUploader/index.tsx",
  "app/components/ImageViewer/index.tsx",
  "app/components/publish/CoverSection.tsx",
  "app/routes/$lng.blueprint.$id.tsx",
  "app/utils/planet-avatar.ts",
  "app/utils/blueprint-tag.ts",
]);

const COLOR_LITERAL_RE = /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(|\boklch\(/;

test("除允许清单和样式表外，组件与页面不直接写色值", () => {
  const offenders: string[] = [];
  for (const dir of ["app/components", "app/routes", "app/utils"]) {
    for (const file of walkFiles(dir)) {
      if (file.endsWith(".test.ts")) continue;
      if (ALLOWED_COLOR_LITERAL_FILES.has(file)) continue;
      const code = stripComments(readFileSync(file, "utf8"));
      if (COLOR_LITERAL_RE.test(code)) {
        offenders.push(file);
      }
    }
  }
  assert.deepEqual(
    offenders,
    [],
    `允许清单外的文件仍直接写了色值：${offenders.join(", ")}`
  );
});

test("响应式媒体查询断点统一使用 rem，不写 px 断点", () => {
  const offenders: string[] = [];
  const PX_BP_RE = /\(\s*(?:min|max)-width\s*:\s*\d+(?:\.\d+)?px\s*\)/;
  for (const file of ["app/styles/app.css", ...walkFiles("app/components"), ...walkFiles("app/routes")]) {
    if (file.endsWith(".test.ts")) continue;
    const code = stripComments(readFileSync(file, "utf8"));
    if (PX_BP_RE.test(code)) {
      offenders.push(file);
    }
  }
  assert.deepEqual(offenders, [], `媒体查询仍使用 px 断点：${offenders.join(", ")}`);
});
