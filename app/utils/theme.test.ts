import test from "node:test";
import assert from "node:assert/strict";
import {
  RESOLVED_THEME_COOKIE,
  THEME_CLASS,
  THEME_COOKIE,
  parseThemePreference,
  resolveTheme,
  serializeThemePreference,
} from "./theme.ts";

test("resolveTheme：跟随系统时取系统偏好", () => {
  assert.equal(resolveTheme("system", true), "dark");
  assert.equal(resolveTheme("system", false), "light");
});

test("resolveTheme：手动选了浅色或深色时不看系统", () => {
  assert.equal(resolveTheme("light", true), "light");
  assert.equal(resolveTheme("dark", false), "dark");
});

test("resolveTheme：类型之外的值也按跟随系统处理，不会返回非法主题", () => {
  assert.equal(resolveTheme("auto" as never, true), "dark");
  assert.equal(resolveTheme(undefined as never, false), "light");
});

test("parseThemePreference：旧站写进 cookie 的 auto 仍然表示跟随系统", () => {
  assert.equal(parseThemePreference("auto"), "system");
  assert.equal(parseThemePreference("system"), "system");
  assert.equal(parseThemePreference("light"), "light");
  assert.equal(parseThemePreference("dark"), "dark");
});

test("parseThemePreference：认不出的值一律回退为跟随系统", () => {
  for (const value of [undefined, null, "", "  ", "LIGHT", "blue", "0", "true"]) {
    assert.equal(parseThemePreference(value), "system", `值 ${String(value)}`);
  }
});

test("serializeThemePreference：跟随系统写回 auto，还在读这个 cookie 的旧布局才认得", () => {
  assert.equal(serializeThemePreference("system"), "auto");
  assert.equal(serializeThemePreference("light"), "light");
  assert.equal(serializeThemePreference("dark"), "dark");
  // 写出去的值读回来必须还是同一个偏好
  for (const preference of ["system", "light", "dark"] as const) {
    assert.equal(
      parseThemePreference(serializeThemePreference(preference)),
      preference
    );
  }
});

test("cookie 名和深色 class 名沿用站点已有的", () => {
  assert.equal(THEME_COOKIE, "styleMode");
  assert.equal(RESOLVED_THEME_COOKIE, "darkMode");
  assert.equal(THEME_CLASS, "dark");
});
