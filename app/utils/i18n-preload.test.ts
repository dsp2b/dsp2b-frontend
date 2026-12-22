import test from "node:test";
import assert from "node:assert/strict";
import {
  collectMatchNamespaces,
  collectNamespacesFromHandles,
  preloadI18nForNavigation,
  type I18nPreloadClient,
  type RouteMatchLike,
} from "./i18n-preload.ts";

test("collectNamespacesFromHandles 收集并去重父子路由的 handle.i18n", () => {
  const handles = [
    { i18n: ["common", "ui", "shell"] },
    undefined,
    { i18n: "detail" },
    { i18n: ["common", "detail", "upload", "", 123] },
    { other: true },
  ];

  assert.deepEqual(collectNamespacesFromHandles(handles), [
    "common",
    "ui",
    "shell",
    "detail",
    "upload",
  ]);
});

test("collectNamespacesFromHandles 在无命名空间时回退到 fallbackNS", () => {
  assert.deepEqual(collectNamespacesFromHandles([undefined, {}], "common"), [
    "common",
  ]);
  assert.deepEqual(collectNamespacesFromHandles([]), []);
});

test("collectMatchNamespaces 同时支持已加载路由、routeModules 与懒加载 handle", async () => {
  const matches: RouteMatchLike[] = [
    { route: { id: "root", handle: { i18n: ["common", "ui", "shell"] } } },
    { route: { id: "routes/$lng" } },
    {
      route: {
        id: "routes/$lng.collection_.$id",
        lazy: {
          handle: async () => ({
            i18n: ["common", "list", "ui", "filter", "collection"],
          }),
        },
      },
    },
    {
      route: {
        id: "routes/broken",
        lazy: {
          handle: async () => {
            throw new Error("chunk load failed");
          },
        },
      },
    },
  ];

  const routeModules = {
    "routes/$lng": { handle: { i18n: "shell" } },
  };

  const namespaces = await collectMatchNamespaces(matches, {
    routeModules,
    fallbackNS: "common",
  });

  assert.deepEqual(namespaces, [
    "common",
    "ui",
    "shell",
    "list",
    "filter",
    "collection",
  ]);
});

test("preloadI18nForNavigation 同语言跳转时预加载目标命名空间且不切换语言", async () => {
  const loaded: string[][] = [];
  const changed: string[] = [];

  const i18n: I18nPreloadClient = {
    language: "zh-CN",
    isInitialized: true,
    async loadNamespaces(ns) {
      loaded.push(Array.isArray(ns) ? [...ns] : [ns]);
    },
    async changeLanguage(lng) {
      changed.push(lng);
    },
  };

  const result = await preloadI18nForNavigation({
    i18n,
    matches: [
      { route: { id: "root", handle: { i18n: ["common", "ui"] } } },
      { route: { id: "detail", handle: { i18n: ["detail", "ui"] } } },
    ],
    targetLocale: "zh-CN",
    timeoutMs: 500,
  });

  assert.deepEqual(result, { timedOut: false });
  assert.deepEqual(loaded, [["common", "ui", "detail"]]);
  assert.deepEqual(changed, []);
});

test("preloadI18nForNavigation 切换语言时先注册目标命名空间再切换语言", async () => {
  const events: string[] = [];

  const i18n: I18nPreloadClient = {
    language: "zh-CN",
    isInitialized: true,
    async loadNamespaces(ns) {
      events.push(`load:${Array.isArray(ns) ? ns.join(",") : ns}`);
    },
    async changeLanguage(lng) {
      events.push(`change:${lng}`);
      this.language = lng;
    },
  };

  const result = await preloadI18nForNavigation({
    i18n,
    matches: [
      { route: { id: "root", handle: { i18n: ["common", "shell"] } } },
      { route: { id: "user", handle: { i18n: ["user", "common"] } } },
    ],
    targetLocale: "en",
    timeoutMs: 500,
  });

  assert.deepEqual(result, { timedOut: false });
  assert.deepEqual(events, ["load:common,shell,user", "change:en"]);
});

test("preloadI18nForNavigation 加载超时时有界返回，不永久阻塞导航", async () => {
  const i18n: I18nPreloadClient = {
    language: "zh-CN",
    isInitialized: true,
    loadNamespaces() {
      return new Promise(() => {});
    },
    async changeLanguage() {},
  };

  const start = Date.now();
  const result = await preloadI18nForNavigation({
    i18n,
    matches: [{ route: { id: "detail", handle: { i18n: ["detail"] } } }],
    timeoutMs: 40,
  });
  const elapsed = Date.now() - start;

  assert.deepEqual(result, { timedOut: true });
  assert.ok(elapsed < 500, `超时回退耗时过长: ${elapsed}ms`);
});

test("preloadI18nForNavigation 加载异常时降级放行，不抛出未捕获错误", async () => {
  const changed: string[] = [];
  const i18n: I18nPreloadClient = {
    language: "zh-CN",
    isInitialized: true,
    async loadNamespaces() {
      throw new Error("network error");
    },
    async changeLanguage(lng) {
      changed.push(lng);
      throw new Error("change failed");
    },
  };

  const result = await preloadI18nForNavigation({
    i18n,
    matches: [{ route: { id: "detail", handle: { i18n: ["detail"] } } }],
    targetLocale: "en",
    timeoutMs: 500,
  });

  assert.deepEqual(result, { timedOut: false });
  assert.deepEqual(changed, ["en"]);
});
