import { theme } from "antd";
import type { ThemeConfig } from "antd";

/**
 * antd v6 默认使用 CSS 变量模式：设计 token 以 `--ant-*` 的形式写进一个
 * `<ConfigProvider>` 独享的 scope 类里（形如 `css-var-_R_35_`）。
 *
 * 这个 scope 类名默认由 antd 内部用 React `useId()` 生成，取决于组件在渲染树中
 * 的位置：构建期 `scripts/prebuild.tsx` 的渲染树和运行时 SSR 的渲染树不同，类名
 * 就对不上，`public/styles/antd.min.css` 里预生成的 `--ant-*` 变量全部失效。于是
 * 首屏到 hydration 之间所有 antd 组件都拿不到 token（header 没高度、卡片没边框、
 * 单选按钮宽度为 0……），等客户端 cssinjs 注入正确 scope 的样式才恢复，伴随一次
 * 明显的布局跳动——即“刷新时样式破乱一下”。
 *
 * 所以这里把 key 固定下来，prebuild / SSR / 客户端三处必须完全一致。
 * 注意两种算法不能用同一个 key：CSS 变量块的选择器只由 key 决定，明暗两套值会
 * 互相覆盖（只会生效最后一份），因此按算法分 key。
 */
export const APP_CSS_VAR_KEY = "css-var-dsp2b";
export const LIST_CSS_VAR_KEY = "css-var-dsp2b-list";

function cssVarKey(baseKey: string, darkMode: boolean) {
  return darkMode ? `${baseKey}-dark` : baseKey;
}

/** 根 ConfigProvider 用的 theme（app/root.tsx） */
export function appTheme(darkMode: boolean): ThemeConfig {
  return {
    algorithm: darkMode ? theme.darkAlgorithm : theme.defaultAlgorithm,
    cssVar: { key: cssVarKey(APP_CSS_VAR_KEY, darkMode) },
  };
}

/** BlueprintList 里嵌套的 ConfigProvider 用的 theme */
export function listTheme(darkMode: boolean): ThemeConfig {
  return {
    algorithm: darkMode ? theme.darkAlgorithm : theme.defaultAlgorithm,
    token: { screenXXL: 1700 },
    cssVar: { key: cssVarKey(LIST_CSS_VAR_KEY, darkMode) },
  };
}

/** prebuild 需要预生成的 theme 组合：两套 provider × 明暗两套算法 */
export const prebuildThemes: ThemeConfig[] = [
  appTheme(false),
  appTheme(true),
  listTheme(false),
  listTheme(true),
];
