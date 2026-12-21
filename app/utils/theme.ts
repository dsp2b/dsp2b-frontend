// 站点已有的主题 cookie 名，root.tsx 的 loader 一直在读这两个。
export const THEME_COOKIE = "styleMode";
export const RESOLVED_THEME_COOKIE = "darkMode";
// 深色靠 <body> 或 <html> 上的这个 class 生效
export const THEME_CLASS = "dark";

export type ThemePreference = "system" | "light" | "dark";
export type ResolvedTheme = "light" | "dark";

export function resolveTheme(
  preference: ThemePreference,
  systemDark: boolean
): ResolvedTheme {
  if (preference === "light" || preference === "dark") {
    return preference;
  }
  return systemDark ? "dark" : "light";
}

export function parseThemePreference(
  value: string | null | undefined
): ThemePreference {
  if (value === "light" || value === "dark") {
    return value;
  }
  // 旧界面把“跟随系统”写成 auto；认不出的值也按跟随系统处理
  return "system";
}

export function serializeThemePreference(preference: ThemePreference): string {
  // 还在读这个 cookie 的旧界面只认 auto，不认 system
  return preference === "system" ? "auto" : preference;
}
