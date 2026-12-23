import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

// 全站样式约定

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
