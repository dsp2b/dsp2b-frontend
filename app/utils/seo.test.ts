import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  DEFAULT_OG_IMAGE_PATH,
  buildBlueprintDescription,
  buildBlueprintJsonLd,
  buildCanonicalAndAlternates,
  buildCollectionDescription,
  buildCollectionJsonLd,
  buildLlmsTxt,
  buildPageMeta,
  buildRobotsTxt,
  buildSitemapXml,
  buildUserDescription,
  buildWebsiteJsonLd,
  normalizeOrigin,
  pickTopItemIds,
  robotsForCollectionDetail,
  robotsForCollectionList,
  robotsForHome,
  robotsForUserPage,
  robotsNoIndex,
} from "./seo.ts";

test("normalizeOrigin 优先用 APP_DOMAIN 并去掉末尾斜杠，缺失时回退到请求来源", () => {
  assert.equal(
    normalizeOrigin("https://www.dsp2b.com/", "http://127.0.0.1:3000/zh-CN"),
    "https://www.dsp2b.com"
  );
  assert.equal(
    normalizeOrigin("", "http://127.0.0.1:3000/zh-CN?sort=like"),
    "http://127.0.0.1:3000"
  );
  assert.equal(normalizeOrigin(undefined, undefined), "");
});

test("buildCanonicalAndAlternates 生成当前语言规范地址与中英文+x-default 对应关系", () => {
  const home = buildCanonicalAndAlternates({
    origin: "https://www.dsp2b.com",
    locale: "zh-CN",
    pathWithoutLocale: "",
    page: 1,
  });
  assert.equal(home.canonical, "https://www.dsp2b.com/zh-CN");
  assert.deepEqual(home.alternates, [
    { hrefLang: "zh-CN", href: "https://www.dsp2b.com/zh-CN" },
    { hrefLang: "en", href: "https://www.dsp2b.com/en" },
    { hrefLang: "x-default", href: "https://www.dsp2b.com/en" },
  ]);

  const page2 = buildCanonicalAndAlternates({
    origin: "https://www.dsp2b.com",
    locale: "en",
    pathWithoutLocale: "/collection",
    page: 2,
  });
  assert.equal(page2.canonical, "https://www.dsp2b.com/en/collection?page=2");
  assert.deepEqual(page2.alternates, [
    { hrefLang: "zh-CN", href: "https://www.dsp2b.com/zh-CN/collection?page=2" },
    { hrefLang: "en", href: "https://www.dsp2b.com/en/collection?page=2" },
    { hrefLang: "x-default", href: "https://www.dsp2b.com/en/collection?page=2" },
  ]);

  const detail = buildCanonicalAndAlternates({
    origin: "https://www.dsp2b.com",
    locale: "zh-CN",
    pathWithoutLocale: "/blueprint/abc123/",
  });
  assert.equal(detail.canonical, "https://www.dsp2b.com/zh-CN/blueprint/abc123");
  assert.equal(
    detail.alternates.find((a) => a.hrefLang === "x-default")?.href,
    "https://www.dsp2b.com/en/blueprint/abc123"
  );
});

test("robotsForHome：有筛选或搜索词时 noindex, follow；分页和排序不算筛选", () => {
  assert.equal(
    robotsForHome({ items: [], purpose: null, traits: [], keyword: "" }, "zh-CN"),
    null
  );
  assert.equal(
    robotsForHome({ items: [1101], purpose: null, traits: [], keyword: "" }, "zh-CN"),
    "noindex, follow"
  );
  assert.equal(
    robotsForHome({ items: [], purpose: "production", traits: [], keyword: "" }, "en"),
    "noindex, follow"
  );
  assert.equal(
    robotsForHome({ items: [], purpose: null, traits: ["heihe"], keyword: "" }, "zh-CN"),
    "noindex, follow"
  );
  assert.equal(
    robotsForHome({ items: [], purpose: null, traits: [], keyword: "铁块" }, "zh-CN"),
    "noindex, follow"
  );
  assert.equal(
    robotsForHome({ items: [], purpose: null, traits: [], keyword: "" }, "ach-UG"),
    "noindex, nofollow"
  );
});

test("robotsForCollectionList：带搜索、蓝图、用户或仅顶层筛选时 noindex, follow", () => {
  assert.equal(robotsForCollectionList({ view: "all" }, "zh-CN"), null);
  assert.equal(robotsForCollectionList({ keyword: "戴森球" }, "zh-CN"), "noindex, follow");
  assert.equal(robotsForCollectionList({ blueprint: "507f1f77bcf86cd799439011" }, "en"), "noindex, follow");
  assert.equal(robotsForCollectionList({ user: "507f1f77bcf86cd799439011" }, "en"), "noindex, follow");
  assert.equal(robotsForCollectionList({ view: "root" }, "zh-CN"), "noindex, follow");
  assert.equal(robotsForCollectionList({}, "ach-UG"), "noindex, nofollow");
});

test("robotsForCollectionDetail 与 robotsForUserPage 与 robotsNoIndex", () => {
  assert.equal(
    robotsForCollectionDetail(
      {
        isPublic: true,
        query: { items: [], purpose: null, traits: [], keyword: "", root: true },
      },
      "zh-CN"
    ),
    null
  );
  assert.equal(
    robotsForCollectionDetail(
      {
        isPublic: false,
        query: { items: [], purpose: null, traits: [], keyword: "", root: true },
      },
      "zh-CN"
    ),
    "noindex, nofollow"
  );
  assert.equal(
    robotsForCollectionDetail(
      {
        isPublic: true,
        query: { items: [], purpose: null, traits: [], keyword: "test", root: true },
      },
      "en"
    ),
    "noindex, follow"
  );
  assert.equal(robotsForUserPage({ hasUid: true }, "zh-CN"), null);
  assert.equal(robotsForUserPage({ hasUid: false }, "zh-CN"), "noindex, nofollow");
  assert.equal(
    robotsForUserPage(
      { hasUid: true, query: { items: [1101], purpose: null, traits: [], keyword: "" } },
      "en"
    ),
    "noindex, follow"
  );
  assert.equal(robotsNoIndex(), "noindex, nofollow");
});

test("buildBlueprintDescription：有作者说明时去 Markdown 截到 160 字", () => {
  const md = "# 标题\n\n这是**高效**[产线](https://example.com)，![图](https://img.example.com/a.png)每分钟稳定产出。";
  const desc = buildBlueprintDescription({
    title: "测试蓝图",
    description: md,
    locale: "zh-CN",
  });
  assert.equal(desc, "标题 这是高效产线， 每分钟稳定产出。");
  assert.ok(desc.length <= 160);

  const longMd = "a".repeat(200);
  const truncated = buildBlueprintDescription({
    title: "Long",
    description: longMd,
    locale: "en",
  });
  assert.equal(truncated.length, 160);
  assert.ok(truncated.endsWith("…"));
});

test("buildBlueprintDescription：无说明时由用途、主产物及每分钟数量、占地和建筑数生成", () => {
  const zh = buildBlueprintDescription({
    title: "蓝糖产线",
    description: "   ",
    purpose: "production",
    products: [
      { item_id: 6001, role: "main", rate: 60 },
      { item_id: 1101, role: "input", rate: 120 },
    ],
    areaWidth: 40,
    areaHeight: 30,
    buildingTotal: 128,
    locale: "zh-CN",
  });
  assert.match(zh, /生产线/);
  assert.match(zh, /电磁矩阵 60\/分/);
  assert.doesNotMatch(zh, /\/min/);
  assert.match(zh, /40×30/);
  assert.match(zh, /128/);
  assert.doesNotMatch(zh, /铁块/);

  const en = buildBlueprintDescription({
    title: "Blue Science",
    description: "",
    purpose: "production",
    products: [{ item_id: 6001, role: "main", rate: 60 }],
    areaCount: 2,
    buildingTotal: 128,
    locale: "en",
  });
  assert.match(en, /Production/);
  assert.match(en, /Electromagnetic Matrix 60\/min/i);
  assert.match(en, /2 areas/);
  assert.match(en, /128 buildings/);

  // 旧数据无 role 字段：不能说成主产物
  const legacy = buildBlueprintDescription({
    title: "旧蓝图",
    description: "",
    products: [{ item_id: 6001, role: null, rate: null }],
    buildingTotal: 50,
    locale: "zh-CN",
  });
  assert.doesNotMatch(legacy, /电磁矩阵/);
  assert.match(legacy, /50/);
});

test("buildCollectionDescription：有说明取前 160 字，无说明写共 N 张蓝图及主要产物", () => {
  assert.equal(
    buildCollectionDescription({
      description: "**全流程**蓝图集",
      blueprintCount: 12,
      topItemIds: [6001],
      locale: "zh-CN",
    }),
    "全流程蓝图集"
  );

  const zhFallback = buildCollectionDescription({
    description: "",
    blueprintCount: 12,
    topItemIds: [6001, 6002],
    locale: "zh-CN",
  });
  assert.match(zhFallback, /共 12 张蓝图/);
  assert.match(zhFallback, /电磁矩阵/);
  assert.match(zhFallback, /能量矩阵/);

  const enFallback = buildCollectionDescription({
    description: "",
    blueprintCount: 1,
    topItemIds: [6001],
    locale: "en",
  });
  assert.match(enFallback, /1 blueprint/);
  assert.match(enFallback, /Electromagnetic Matrix/i);
});

test("buildUserDescription 输出 N 张蓝图、M 个蓝图集", () => {
  assert.equal(
    buildUserDescription({ blueprintCount: 5, collectionCount: 2, locale: "zh-CN" }),
    "5 张蓝图、2 个蓝图集"
  );
  assert.equal(
    buildUserDescription({ blueprintCount: 1, collectionCount: 1, locale: "en" }),
    "1 blueprint, 1 collection"
  );
  assert.equal(
    buildUserDescription({ blueprintCount: 3, collectionCount: 0, locale: "en" }),
    "3 blueprints, 0 collections"
  );
});

test("buildPageMeta 生成单标题、单描述、规范地址、语言对应、分享卡片和结构化数据", () => {
  const websiteLd = buildWebsiteJsonLd({
    origin: "https://www.dsp2b.com",
    locale: "zh-CN",
    description: "戴森球计划蓝图分享社区",
  });
  const tags = buildPageMeta({
    title: "DSP2B - 戴森球计划蓝图与社区",
    description: "戴森球计划蓝图分享社区",
    origin: "https://www.dsp2b.com",
    locale: "zh-CN",
    pathWithoutLocale: "",
    ogType: "website",
    jsonLd: [websiteLd],
  });

  const titles = tags.filter((t) => "title" in t);
  const descs = tags.filter((t) => "name" in t && t.name === "description");
  const canonicals = tags.filter(
    (t) => "tagName" in t && t.tagName === "link" && t.rel === "canonical"
  );
  const alternates = tags.filter(
    (t) => "tagName" in t && t.tagName === "link" && t.rel === "alternate"
  );
  const ogImage = tags.find((t) => "property" in t && t.property === "og:image");
  const twitterCard = tags.find(
    (t) => "name" in t && t.name === "twitter:card"
  );
  const ld = tags.find((t) => "script:ld+json" in t);

  assert.equal(titles.length, 1);
  assert.equal(descs.length, 1);
  assert.equal(canonicals.length, 1);
  assert.equal(alternates.length, 3);
  assert.equal(
    (ogImage as { content?: string })?.content,
    `https://www.dsp2b.com${DEFAULT_OG_IMAGE_PATH}`
  );
  assert.equal((twitterCard as { content?: string })?.content, "summary_large_image");
  assert.ok(ld);
});

test("结构化数据：首页 WebSite、蓝图详情 CreativeWork+BreadcrumbList、蓝图集 CollectionPage", () => {
  const ws = buildWebsiteJsonLd({
    origin: "https://www.dsp2b.com",
    locale: "zh-CN",
    description: "戴森球计划蓝图站",
  });
  assert.equal(ws["@type"], "WebSite");
  assert.equal(
    (ws.potentialAction as { target: { urlTemplate: string } }).target.urlTemplate,
    "https://www.dsp2b.com/zh-CN?keyword={search_term_string}"
  );

  const [work, breadcrumb] = buildBlueprintJsonLd({
    origin: "https://www.dsp2b.com",
    locale: "zh-CN",
    blueprint: {
      id: "507f1f77bcf86cd799439011",
      title: "蓝糖产线",
      gameVersion: "0.10.30.23430",
      copyCount: 42,
      createtime: "2026-01-01T00:00:00.000Z",
      updatetime: "2026-01-02T00:00:00.000Z",
      user: { id: "507f1f77bcf86cd799439012", username: "工程师" },
    },
    description: "每分钟 60 蓝糖",
    image: "https://cdn.dsp2b.com/cover.png",
    mainProductNames: ["电磁矩阵"],
    likeCount: 15,
  });
  assert.equal(work["@type"], "CreativeWork");
  assert.equal(work.name, "蓝糖产线");
  assert.equal((work.about as { name: string }).name, "戴森球计划");
  assert.equal(work.softwareVersion, "0.10.30.23430");
  assert.deepEqual(work.keywords, ["电磁矩阵"]);
  assert.equal((work.author as { url: string }).url, "https://www.dsp2b.com/zh-CN/user/507f1f77bcf86cd799439012");
  const stats = work.interactionStatistic as Array<{ userInteractionCount: number }>;
  assert.deepEqual(
    stats.map((s) => s.userInteractionCount),
    [42, 15]
  );

  assert.equal(breadcrumb["@type"], "BreadcrumbList");
  const crumbs = breadcrumb.itemListElement as Array<{ position: number; name: string; item: string }>;
  assert.equal(crumbs.length, 2);
  assert.equal(crumbs[0].item, "https://www.dsp2b.com/zh-CN");
  assert.equal(crumbs[1].name, "蓝糖产线");

  const [colPage] = buildCollectionJsonLd({
    origin: "https://www.dsp2b.com",
    locale: "en",
    collection: {
      id: "507f1f77bcf86cd799439013",
      title: "Starter Pack",
      updatedAt: "2026-02-01T00:00:00.000Z",
      user: { id: "507f1f77bcf86cd799439012", username: "Engineer" },
    },
    description: "2 blueprints",
    image: "https://cdn.dsp2b.com/c1.png",
    totalBlueprints: 2,
    items: [
      { id: "bp1", title: "Iron Smelter" },
      { id: "bp2", title: "Copper Smelter" },
    ],
    startPosition: 1,
  });
  assert.equal(colPage["@type"], "CollectionPage");
  const mainEntity = colPage.mainEntity as {
    "@type": string;
    numberOfItems: number;
    itemListElement: Array<{ position: number; name: string; url: string }>;
  };
  assert.equal(mainEntity["@type"], "ItemList");
  assert.equal(mainEntity.numberOfItems, 2);
  assert.equal(mainEntity.itemListElement[0].url, "https://www.dsp2b.com/en/blueprint/bp1");
});

test("buildSitemapXml、buildRobotsTxt、buildLlmsTxt 生成规范输出", () => {
  const xml = buildSitemapXml("https://www.dsp2b.com", [
    { path: "/blueprint/abc123", lastmod: new Date("2026-03-01T12:00:00.000Z") },
    { path: "/collection/def456", lastmod: "2026-03-02T00:00:00.000Z" },
  ]);
  assert.match(xml, /^<\?xml version="1\.0" encoding="UTF-8"\?>/);
  assert.match(xml, /xmlns:xhtml="http:\/\/www\.w3\.org\/1999\/xhtml"/);
  assert.match(xml, /<loc>https:\/\/www\.dsp2b\.com\/zh-CN\/blueprint\/abc123<\/loc>/);
  assert.match(xml, /<loc>https:\/\/www\.dsp2b\.com\/en\/blueprint\/abc123<\/loc>/);
  assert.match(xml, /<lastmod>2026-03-01T12:00:00\.000Z<\/lastmod>/);
  assert.match(xml, /hreflang="x-default" href="https:\/\/www\.dsp2b\.com\/en\/blueprint\/abc123"/);
  assert.match(xml, /<loc>https:\/\/www\.dsp2b\.com\/zh-CN\/collection\/def456<\/loc>/);

  const robots = buildRobotsTxt("https://www.dsp2b.com");
  assert.doesNotMatch(robots, /ScriptCat/i);
  assert.match(robots, /Disallow:\s*\/ach-UG\//);
  assert.match(robots, /Sitemap:\s*https:\/\/www\.dsp2b\.com\/sitemap\.xml/);

  const llms = buildLlmsTxt("https://www.dsp2b.com");
  assert.match(llms, /DSP2B/);
  assert.match(llms, /戴森球计划/);
  assert.match(llms, /Dyson Sphere Program/);
  assert.match(llms, /https:\/\/www\.dsp2b\.com\/zh-CN/);
  assert.match(llms, /https:\/\/www\.dsp2b\.com\/en/);
  assert.match(llms, /https:\/\/www\.dsp2b\.com\/sitemap\.xml/);
});

test("pickTopItemIds 按出现次数降序取主要产物并跳过数量为 0 的项", () => {
  assert.deepEqual(
    pickTopItemIds(
      [
        { itemId: 1101, count: 1 },
        { itemId: 6006, count: 42 },
        { itemId: 1102, count: 0 },
        { itemId: 6001, count: 10 },
        { itemId: 6002, count: 10 },
      ],
      3
    ),
    [6006, 6001, 6002]
  );
  const colDetail = readFileSync("app/routes/$lng.collection_.$id.tsx", "utf8");
  assert.match(colDetail, /pickTopItemIds\(/);
});

test("已删除蓝图与蓝图集（status !== 1）在详情、代码接口与范围查询中返回 404", () => {
  const detail = readFileSync("app/routes/$lng.blueprint.$id.tsx", "utf8");
  const openApi = readFileSync("app/routes/open-api.blueprint.$id.ts", "utf8");
  const scope = readFileSync("app/services/scope.server.ts", "utf8");
  assert.match(detail, /blueprint\.status\s*!==\s*1/);
  assert.match(openApi, /blueprint\.status\s*!==\s*1/);
  assert.match(scope, /targetCol\.status\s*!==\s*1/);
});
