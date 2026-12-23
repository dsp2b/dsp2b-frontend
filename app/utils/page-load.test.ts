import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { loadApp } from "../../test/load-app.ts";

// 弹层、菜单、提示和 Markdown 渲染只在用到时才加载，不拖慢首屏
const DEFERRED = [
  "components/auth/auth-dialog.tsx",
  "components/BuildingReplace/index.tsx",
  "components/DetailDialogs/CollectDialog.tsx",
  "components/MarkdownView/index.tsx",
  "components/layout/header-menus.tsx",
  "components/ui/alert-dialog.tsx",
  "components/ui/dialog.tsx",
  "components/ui/dropdown-menu.tsx",
  "components/ui/select.tsx",
  "components/ui/sheet.tsx",
  "components/ui/sonner.tsx",
];

test("打开首页、列表和详情页时不加载弹层、菜单、提示等按需组件", async (t) => {
  const app = await loadApp();
  t.after(() => app.close());
  for (const route of [
    "root.tsx",
    "routes/$lng._index.tsx",
    "routes/$lng.blueprint.$id.tsx",
    "routes/$lng.collection.tsx",
    "routes/$lng.collection_.$id.tsx",
  ]) {
    await app.load(route);
    const loaded = app.loaded();
    assert.ok(loaded.includes(route));
    assert.deepEqual(
      DEFERRED.filter((file) => loaded.includes(file)),
      [],
      `${route} 首屏多加载了这些组件`
    );
  }
  // 确认上面的判断有效：真的用到时能看见
  await app.load("components/DetailDialogs/CollectDialog.tsx");
  assert.ok(app.loaded().includes("components/ui/dialog.tsx"));
});

test("首张封面优先加载，其余封面延迟加载", async (t) => {
  const app = await loadApp();
  t.after(() => app.close());
  const { Cover } = await app.load("components/Cover/index.tsx");
  const html = (priority: boolean) =>
    renderToStaticMarkup(
      createElement(Cover, {
        sources: [{ kind: "image", source: "upload", url: "/dsp2b/a.png" }],
        title: "封面",
        priority,
      })
    );
  assert.match(html(true), /fetchPriority="high"/i);
  assert.doesNotMatch(html(true), /loading="lazy"/);
  assert.match(html(false), /loading="lazy"/);
  assert.doesNotMatch(html(false), /fetchPriority/i);
});

test("没带图标路径的主要建筑也能显示图标", async (t) => {
  const app = await loadApp();
  t.after(() => app.close());
  const { Cover } = await app.load("components/Cover/index.tsx");
  const html = renderToStaticMarkup(
    createElement(Cover, { sources: [{ kind: "building", item_id: 2303, count: 1 }], title: "封面" })
  );
  assert.match(html, /icons\/item_recipe\/assembler-1/);
});

test("未登录打开发布页和蓝图集编辑页时跳到登录页，登录后回到原地址", async (t) => {
  const app = await loadApp();
  t.after(() => app.close());
  for (const [file, path] of [
    ["routes/$lng.create.blueprint.$(id).tsx", "/zh-CN/create/blueprint?from=a"],
    ["routes/$lng.create.collection.$(id).tsx", "/en/create/collection"],
  ]) {
    const { loader } = await app.load(file);
    const thrown = await loader({ request: new Request(`http://site.test${path}`), params: {} }).then(
      () => assert.fail(`${path} 没有跳转`),
      (error: unknown) => error as Response
    );
    assert.equal(thrown.status, 302);
    const location = new URL(thrown.headers.get("Location")!, "http://site.test");
    assert.equal(location.pathname, `/${path.split("/")[1]}/login`);
    assert.equal(location.searchParams.get("return_to"), path);
  }
});
