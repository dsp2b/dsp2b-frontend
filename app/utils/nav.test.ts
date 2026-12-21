import test from "node:test";
import assert from "node:assert/strict";
import {
  activeNavSection,
  buildSearchTarget,
  isAuthPath,
  replaceSearchParam,
  switchLocalePath,
} from "./nav.ts";

test("activeNavSection：蓝图详情和发布归入蓝图，蓝图集及创建归入蓝图集，工具归入工具", () => {
  assert.equal(activeNavSection("/zh-CN"), "blueprints");
  assert.equal(activeNavSection("/en/"), "blueprints");
  assert.equal(activeNavSection("/zh-CN/blueprint/65abc"), "blueprints");
  assert.equal(activeNavSection("/en/create/blueprint"), "blueprints");
  assert.equal(activeNavSection("/zh-CN/create/blueprint/65abc"), "blueprints");

  assert.equal(activeNavSection("/zh-CN/collection"), "collections");
  assert.equal(activeNavSection("/en/collection/123"), "collections");
  assert.equal(activeNavSection("/zh-CN/create/collection"), "collections");
  assert.equal(activeNavSection("/zh-CN/create/collection/123"), "collections");

  assert.equal(activeNavSection("/zh-CN/tools"), "tools");
  assert.equal(activeNavSection("/en/tools/"), "tools");

  assert.equal(activeNavSection("/zh-CN/login"), null);
  assert.equal(activeNavSection("/zh-CN/register"), null);
  assert.equal(activeNavSection("/zh-CN/reset"), null);
  assert.equal(activeNavSection("/zh-CN/user"), null);
  assert.equal(activeNavSection("/zh-CN/user/123"), null);
  assert.equal(activeNavSection("/zh-CN/ui"), null);
});

test("isAuthPath：识别登录、注册与重置密码页", () => {
  assert.equal(isAuthPath("/zh-CN/login"), true);
  assert.equal(isAuthPath("/en/register"), true);
  assert.equal(isAuthPath("/zh-CN/reset"), true);
  assert.equal(isAuthPath("/en/login/"), true);

  assert.equal(isAuthPath("/zh-CN"), false);
  assert.equal(isAuthPath("/zh-CN/blueprint/login"), false);
  assert.equal(isAuthPath("/zh-CN/user/reset"), false);
});

test("switchLocalePath：只替换第一段语言路径，保留查询参数和 hash", () => {
  assert.equal(
    switchLocalePath("/zh-CN", "?tags=1101&sort=copy", "", "en"),
    "/en?tags=1101&sort=copy"
  );
  assert.equal(
    switchLocalePath("/zh-CN/blueprint/123", "?tags=1101", "#sec", "en"),
    "/en/blueprint/123?tags=1101#sec"
  );
  // 后续路径里出现同名字串时不能被误替换
  assert.equal(
    switchLocalePath("/zh-CN/collection/zh-CN-pack", "", "", "en"),
    "/en/collection/zh-CN-pack"
  );
  assert.equal(
    switchLocalePath("/", "?tags=1101", "", "zh-CN"),
    "/zh-CN?tags=1101"
  );
  assert.equal(
    switchLocalePath("/en/", "", "#top", "zh-CN"),
    "/zh-CN/#top"
  );
});

test("buildSearchTarget：选物品跳首页带 tags 与 product_sort，首页内保留其他筛选并替换旧产物/标题", () => {
  assert.equal(
    buildSearchTarget({
      locale: "zh-CN",
      currentPathname: "/zh-CN/tools",
      currentSearch: "?foo=1",
      itemId: 1101,
    }),
    "/zh-CN?tags=1101&sort=product_sort"
  );

  assert.equal(
    buildSearchTarget({
      locale: "zh-CN",
      currentPathname: "/zh-CN",
      currentSearch: "?tags=1001&keyword=old&use=power&page=3",
      itemId: 1101,
    }),
    "/zh-CN?use=power&tags=1101&sort=product_sort"
  );

  assert.equal(
    buildSearchTarget({
      locale: "en",
      currentPathname: "/en",
      currentSearch: "?tags=1101&sort=copy&use=mall&page=2",
      keyword: "iron ingot",
    }),
    "/en?sort=copy&use=mall&keyword=iron+ingot"
  );

  // 清除产物改为标题搜索时，原 product_sort 不再适用
  assert.equal(
    buildSearchTarget({
      locale: "en",
      currentPathname: "/en",
      currentSearch: "?tags=1101&sort=product_sort&use=mall",
      keyword: "mall",
    }),
    "/en?use=mall&keyword=mall"
  );

  assert.equal(
    buildSearchTarget({
      locale: "zh-CN",
      currentPathname: "/zh-CN/blueprint/123",
      currentSearch: "?from=list",
      keyword: "戴森球",
    }),
    "/zh-CN?keyword=%E6%88%B4%E6%A3%AE%E7%90%83"
  );
});

test("replaceSearchParam：精确匹配参数名并对值编码", () => {
  // "tag" 不应误匹配 "tags" 或 "mytag"
  const r1 = replaceSearchParam("?tags=1101&mytag=foo", { tag: "xianshu" });
  const sp1 = new URLSearchParams(r1);
  assert.equal(sp1.get("tags"), "1101");
  assert.equal(sp1.get("mytag"), "foo");
  assert.equal(sp1.get("tag"), "xianshu");

  // 特殊字符必须编码，不能破坏后续参数
  const r2 = replaceSearchParam("?sort=copy", { keyword: "a&b=c 铁块" });
  const sp2 = new URLSearchParams(r2);
  assert.equal(sp2.get("sort"), "copy");
  assert.equal(sp2.get("keyword"), "a&b=c 铁块");

  // 替换已有参数
  const r3 = replaceSearchParam("?page=1&sort=latest", { page: 2 });
  const sp3 = new URLSearchParams(r3);
  assert.equal(sp3.get("page"), "2");
  assert.equal(sp3.get("sort"), "latest");
});
