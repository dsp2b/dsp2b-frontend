import test from "node:test";
import assert from "node:assert/strict";
import {
  OUTPUT_PRODUCT_WHERE,
  listWhere,
  parseListQuery,
  toSearch,
} from "./list-query.ts";

test("parseListQuery 默认值与作用域默认排序", () => {
  const home = parseListQuery(new URLSearchParams(), "home");
  assert.deepEqual(home, {
    items: [],
    purpose: null,
    traits: [],
    keyword: "",
    sort: "latest",
    view: "cards",
    page: 1,
    root: true,
  });

  const col = parseListQuery(new URLSearchParams(), "collection");
  assert.equal(col.sort, "title");

  const user = parseListQuery(new URLSearchParams(), "user");
  assert.equal(user.sort, "latest");
});

test("parseListQuery 兼容旧链接参数与旧视图回退为卡片", () => {
  for (const oldView of ["cover", "tag_view", "game_view", "product_view", "unknown"]) {
    const q = parseListQuery(
      new URLSearchParams(
        `view=${oldView}&tags=1101,1104&tag=heihe,yita_yiwu&sort=product_sort&page=2`
      ),
      "home"
    );
    assert.equal(q.view, "cards");
    assert.deepEqual(q.items, [1101, 1104]);
    assert.deepEqual(q.traits, ["heihe", "yita_yiwu"]);
    assert.equal(q.sort, "product_sort");
    assert.equal(q.page, 2);
  }

  const cmp = parseListQuery(new URLSearchParams("view=compare&root=false"), "collection");
  assert.equal(cmp.view, "compare");
  assert.equal(cmp.root, false);
});

test("parseListQuery 过滤非法参数、去重、截断上限与回退", () => {
  // 无产物时 product_sort 回退到默认排序
  assert.equal(
    parseListQuery(new URLSearchParams("sort=product_sort"), "home").sort,
    "latest"
  );
  assert.equal(
    parseListQuery(new URLSearchParams("sort=product_sort"), "collection").sort,
    "title"
  );
  // 未知用途和未知排序回退
  const q1 = parseListQuery(
    new URLSearchParams("purpose=bogus&sort=bogus&page=0"),
    "home"
  );
  assert.equal(q1.purpose, null);
  assert.equal(q1.sort, "latest");
  assert.equal(q1.page, 1);

  assert.equal(parseListQuery(new URLSearchParams("page=-3"), "home").page, 1);
  assert.equal(parseListQuery(new URLSearchParams("page=2.5"), "home").page, 1);
  assert.equal(parseListQuery(new URLSearchParams("page=abc"), "home").page, 1);

  // 物品 ID：只保留正整数、去重、最多 20 个
  const manyIds = Array.from({ length: 25 }, (_, i) => i + 1001);
  const q2 = parseListQuery(
    new URLSearchParams(
      `tags=0,-1,abc,1101abc,1001,1002,1001,${manyIds.join(",")}`
    ),
    "home"
  );
  assert.equal(q2.items.length, 20);
  assert.deepEqual(q2.items.slice(0, 3), [1001, 1002, 1003]);

  // 关键词去首尾空白，最多 100 字符，保留字面文本
  const longKw = "  " + "a".repeat(120) + "  ";
  const q3 = parseListQuery(new URLSearchParams({ keyword: longKw }), "home");
  assert.equal(q3.keyword.length, 100);

  // 合法用途与特点（含旧用户标签）
  const q4 = parseListQuery(
    new URLSearchParams("purpose=mall&tag=heihe,u:custom,heihe, ,xianshu"),
    "home"
  );
  assert.equal(q4.purpose, "mall");
  assert.deepEqual(q4.traits, ["heihe", "u:custom", "xianshu"]);
});

test("toSearch 生成最短查询串并省略默认值", () => {
  assert.equal(
    toSearch(
      {
        items: [],
        purpose: null,
        traits: [],
        keyword: "",
        sort: "latest",
        view: "cards",
        page: 1,
        root: true,
      },
      "home"
    ),
    ""
  );

  // collection 默认排序为 title，省略 sort=title
  assert.equal(
    toSearch({ sort: "title", page: 1, view: "cards" }, "collection"),
    ""
  );
  // 无产物时 product_sort 被丢弃
  assert.equal(
    toSearch({ items: [], sort: "product_sort" }, "home"),
    ""
  );

  assert.equal(
    toSearch(
      {
        items: [1101, 1104],
        purpose: "mall",
        traits: ["heihe", "yita_yiwu"],
        keyword: "铁块",
        sort: "product_sort",
        view: "compare",
        page: 2,
        root: false,
      },
      "home"
    ),
    "?tags=1101%2C1104&purpose=mall&tag=heihe%2Cyita_yiwu&keyword=%E9%93%81%E5%9D%97&sort=product_sort&view=compare&page=2&root=false"
  );
});

test("listWhere 组合 AND 条件、产物 hasSome、特点 hasEvery、关键词字面匹配", () => {
  const empty = listWhere(parseListQuery(new URLSearchParams(), "home"), "home");
  assert.deepEqual(empty, {});

  const q = parseListQuery(
    new URLSearchParams(
      "tags=1101,1104&purpose=production&tag=heihe,yita_yiwu&keyword= [test] "
    ),
    "home"
  );
  const w = listWhere(q, "home");
  assert.deepEqual(w, {
    AND: [
      { tags_id: { hasSome: [1101, 1104] } },
      { purpose: "production" },
      { tag: { hasEvery: ["heihe", "yita_yiwu"] } },
      { title: { contains: "\\[test\\]", mode: "insensitive" } },
    ],
  });

  // collection 作用域（默认含下级 vs root=false 仅直属）
  const colAll = listWhere(parseListQuery(new URLSearchParams(), "collection"), {
    collectionId: "col1",
  });
  assert.deepEqual(colAll, {
    blueprint_collection: {
      some: {
        OR: [{ collection_id: "col1" }, { root_collection_id: "col1" }],
      },
    },
  });

  const colDirect = listWhere(
    parseListQuery(new URLSearchParams("root=false"), "collection"),
    { collectionId: "col1" }
  );
  assert.deepEqual(colDirect, {
    blueprint_collection: {
      some: { collection_id: "col1" },
    },
  });
});

test("OUTPUT_PRODUCT_WHERE 同时兼容新角色与旧数据缺失 role 字段", () => {
  assert.deepEqual(OUTPUT_PRODUCT_WHERE, {
    OR: [
      { role: { in: ["main", "byproduct"] } },
      {
        AND: [
          { OR: [{ role: null }, { role: { isSet: false } }] },
          { count: { gt: 0 } },
        ],
      },
    ],
  });
});

test("listWhere 把标题关键字里的正则符号当普通文字", () => {
  assert.deepEqual(listWhere(parseListQuery("keyword=a.*(1)")), {
    title: { contains: "a\\.\\*\\(1\\)", mode: "insensitive" },
  });
});
