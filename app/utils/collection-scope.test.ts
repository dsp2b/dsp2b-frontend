import test from "node:test";
import assert from "node:assert/strict";
import {
  ancestors,
  buildVisibleTree,
  computePrivateExcludedCount,
  computeScopedFacets,
  publicDownloadScopeIds,
  retainedQueryForNode,
  scopeIds,
  type RawCollectionNode,
  type ScopeBlueprintInput,
} from "./collection-scope.ts";
import { parseListQuery } from "./list-query.ts";

// 3 层树：Root(公开) -> MidPriv(私有) -> LeafPub(公开)
//                    -> MidPub(公开) -> LeafPub2(公开)
const SAMPLE_COLS: RawCollectionNode[] = [
  { id: "root", title: "全流程", parent_id: null, public: 1 },
  { id: "mid-priv", title: "私有中层", parent_id: "root", public: 2 },
  { id: "leaf-under-priv", title: "私有下的公开", parent_id: "mid-priv", public: 1 },
  { id: "mid-pub", title: "公开中层", parent_id: "root", public: 1 },
  { id: "leaf-pub", title: "公开下级", parent_id: "mid-pub", public: 1 },
];

test("访客查看顶层时，私有下级及其下的公开下级都被隐藏", () => {
  const tree = buildVisibleTree(SAMPLE_COLS, { isOwner: false, focusId: "root" });
  assert.equal(tree.length, 1);
  const ids = scopeIds(tree, "root");
  assert.deepEqual(ids.sort(), ["leaf-pub", "mid-pub", "root"]);
  assert.ok(!ids.includes("mid-priv"));
  assert.ok(!ids.includes("leaf-under-priv"));
});

test("所有者查看顶层时，可见全部包括私有中层和其下级", () => {
  const tree = buildVisibleTree(SAMPLE_COLS, { isOwner: true, focusId: "root" });
  const ids = scopeIds(tree, "root");
  assert.deepEqual(ids.sort(), [
    "leaf-pub",
    "leaf-under-priv",
    "mid-priv",
    "mid-pub",
    "root",
  ]);
});

test("访客直接打开私有中层下的公开蓝图集时，私有上级被省略，树从它自己开始", () => {
  const cols: RawCollectionNode[] = [
    ...SAMPLE_COLS,
    { id: "grand-leaf", title: "更深公开", parent_id: "leaf-under-priv", public: 1 },
  ];
  const tree = buildVisibleTree(cols, { isOwner: false, focusId: "grand-leaf" });
  assert.equal(tree.length, 1);
  assert.equal(tree[0].id, "leaf-under-priv");
  assert.deepEqual(ancestors(tree, "leaf-under-priv"), []);
  assert.deepEqual(ancestors(tree, "grand-leaf"), [
    { id: "leaf-under-priv", title: "私有下的公开" },
  ]);
  const allIds = scopeIds(tree, tree[0].id);
  assert.ok(!allIds.includes("mid-priv"));
  assert.ok(!allIds.includes("root"));
});

test("访客打开私有蓝图集时返回空树", () => {
  const tree = buildVisibleTree(SAMPLE_COLS, { isOwner: false, focusId: "mid-priv" });
  assert.deepEqual(tree, []);
});

test("旧数据里的环和缺失父级不会死循环", () => {
  const dirty: RawCollectionNode[] = [
    { id: "self", title: "自环", parent_id: "self", public: 1 },
    { id: "a", title: "环A", parent_id: "b", public: 1 },
    { id: "b", title: "环B", parent_id: "a", public: 1 },
    { id: "c", title: "环下级", parent_id: "a", public: 1 },
    { id: "orphan", title: "孤儿", parent_id: "missing-id", public: 1 },
  ];

  const tSelf = buildVisibleTree(dirty, { isOwner: true, focusId: "self" });
  assert.deepEqual(scopeIds(tSelf, "self"), ["self"]);

  const tCycle = buildVisibleTree(dirty, { isOwner: true, focusId: "a" });
  assert.deepEqual(scopeIds(tCycle, "a").sort(), ["a", "b", "c"].filter((id) => scopeIds(tCycle, "a").includes(id)));
  assert.ok(scopeIds(tCycle, tCycle[0].id).includes("a"));
  assert.ok(scopeIds(tCycle, tCycle[0].id).includes("b"));
  assert.ok(scopeIds(tCycle, tCycle[0].id).includes("c"));

  const tOrphan = buildVisibleTree(dirty, { isOwner: false, focusId: "orphan" });
  assert.equal(tOrphan.length, 1);
  assert.equal(tOrphan[0].id, "orphan");
  assert.deepEqual(ancestors(tOrphan, "orphan"), []);
});

test("publicDownloadScopeIds 按整条路径的公开性计算，跳过私有下级及其公开子节点", () => {
  assert.deepEqual(publicDownloadScopeIds(SAMPLE_COLS, "root").sort(), [
    "leaf-pub",
    "mid-pub",
    "root",
  ]);
  // 私有节点自身被打包时，其公开子节点计入，私有子节点跳过
  const cols: RawCollectionNode[] = [
    { id: "p", title: "私有根", parent_id: null, public: 2 },
    { id: "c1", title: "公开子", parent_id: "p", public: 1 },
    { id: "c2", title: "私有子", parent_id: "p", public: 2 },
    { id: "g2", title: "私有子的公开孙", parent_id: "c2", public: 1 },
  ];
  assert.deepEqual(publicDownloadScopeIds(cols, "p").sort(), ["c1", "p"]);
});

test("computePrivateExcludedCount 正确去重：同时在私有和公开下级的蓝图不算被排除", () => {
  const ownerTree = buildVisibleTree(SAMPLE_COLS, { isOwner: true, focusId: "root" });
  const bps: ScopeBlueprintInput[] = [
    { id: "bp1", title: "仅公开", purpose: "production", tagsId: [1101], tag: [], collectionIds: ["mid-pub"] },
    { id: "bp2", title: "公开私有都有", purpose: "production", tagsId: [1101], tag: [], collectionIds: ["mid-pub", "mid-priv"] },
    { id: "bp3", title: "仅私有中层", purpose: "power", tagsId: [1104], tag: [], collectionIds: ["mid-priv"] },
    { id: "bp4", title: "仅私有下的公开", purpose: "power", tagsId: [1104], tag: [], collectionIds: ["leaf-under-priv"] },
  ];
  const excluded = computePrivateExcludedCount(SAMPLE_COLS, ownerTree, "root", bps);
  assert.equal(excluded, 2); // bp3 和 bp4
});

test("computeScopedFacets 去重、按面板排序，且每个数字等于点选后的结果数", () => {
  const tree = buildVisibleTree(SAMPLE_COLS, { isOwner: false, focusId: "root" });
  // 1101=铁块, 1104=铜块, 1103=钢材
  const bps: ScopeBlueprintInput[] = [
    {
      id: "bp1",
      title: "铁块黑盒",
      purpose: "production",
      tagsId: [1101, 1103],
      tag: ["heihe", "xianshu"],
      // 同时在两个可见子蓝图集里，只算一次
      collectionIds: ["mid-pub", "leaf-pub"],
    },
    {
      id: "bp2",
      title: "铜块产线",
      purpose: "production",
      tagsId: [1104],
      tag: ["heihe"],
      collectionIds: ["mid-pub"],
    },
    {
      id: "bp3",
      title: "发电塔",
      purpose: "power",
      tagsId: [1101],
      tag: ["xianshu"],
      collectionIds: ["root"],
    },
  ];

  // 无筛选
  const q0 = parseListQuery("", "collection");
  const f0 = computeScopedFacets({
    tree,
    currentCollectionId: "root",
    rootOnly: false,
    blueprints: bps,
    query: q0,
  });
  assert.equal(f0.scopeTotal, 3);
  assert.equal(f0.matchedTotal, 3);
  assert.equal(f0.showPanel, true); // 有下级目录
  assert.equal(f0.tree[0].count, 3);
  assert.equal(f0.tree[0].children[0].count, 2); // mid-pub 含 bp1(去重) + bp2
  assert.equal(f0.tree[0].children[0].children[0].count, 1); // leaf-pub 含 bp1

  // 选中 purpose=production & trait=heihe
  const q1 = parseListQuery("purpose=production&tag=heihe", "collection");
  const f1 = computeScopedFacets({
    tree,
    currentCollectionId: "root",
    rootOnly: false,
    blueprints: bps,
    query: q1,
  });
  assert.equal(f1.matchedTotal, 2); // bp1, bp2
  // item 计数：去掉 item 条件，保留 purpose=production & tag=heihe
  assert.equal(f1.items.find((i) => i.itemId === 1101)?.count, 1); // bp1
  assert.equal(f1.items.find((i) => i.itemId === 1104)?.count, 1); // bp2
  assert.equal(f1.items.find((i) => i.itemId === 1103)?.count, 1); // bp1
  // purpose 计数：去掉 purpose 条件，保留 tag=heihe
  assert.equal(f1.purposes.find((p) => p.purpose === "production")?.count, 2);
  assert.equal(f1.purposes.find((p) => p.purpose === "power")?.count, 0);
  // trait 计数：AND 组合，保留 purpose=production，已选 heihe + 该 trait
  assert.equal(f1.traits.find((t) => t.trait === "heihe")?.count, 2); // heihe
  assert.equal(f1.traits.find((t) => t.trait === "xianshu")?.count, 1); // heihe AND xianshu -> bp1
  // 目录计数：保留 purpose=production & tag=heihe
  assert.equal(f1.tree[0].count, 2); // root
  assert.equal(f1.tree[0].children[0].count, 2); // mid-pub
  assert.equal(f1.tree[0].children[0].children[0].count, 1); // leaf-pub

  // root=false 只看直属蓝图
  const qRootFalse = parseListQuery("root=false", "collection");
  const fRootFalse = computeScopedFacets({
    tree,
    currentCollectionId: "root",
    rootOnly: true,
    blueprints: bps,
    query: qRootFalse,
  });
  assert.equal(fRootFalse.scopeTotal, 1); // 只有 bp3 直属 root
  assert.equal(fRootFalse.matchedTotal, 1);
  assert.deepEqual(
    fRootFalse.items.map((i) => i.itemId),
    [1101]
  );
});

test("无下级且蓝图少于 20 张时 showPanel 为 false；达到 20 张时为 true", () => {
  const single: RawCollectionNode[] = [
    { id: "only", title: "小集", parent_id: null, public: 1 },
  ];
  const tree = buildVisibleTree(single, { isOwner: false, focusId: "only" });
  const makeBps = (n: number): ScopeBlueprintInput[] =>
    Array.from({ length: n }, (_, i) => ({
      id: `bp-${i}`,
      title: `蓝图 ${i}`,
      purpose: "production",
      tagsId: [1101],
      tag: [],
      collectionIds: ["only"],
    }));

  const small = computeScopedFacets({
    tree,
    currentCollectionId: "only",
    rootOnly: false,
    blueprints: makeBps(19),
    query: parseListQuery("", "collection"),
  });
  assert.equal(small.showPanel, false);

  const large = computeScopedFacets({
    tree,
    currentCollectionId: "only",
    rootOnly: false,
    blueprints: makeBps(20),
    query: parseListQuery("", "collection"),
  });
  assert.equal(large.showPanel, true);
});

test("切换目录时逐项保留新目录里还有对应内容的条件，只去掉没有对应内容的条件", () => {
  const cols: RawCollectionNode[] = [
    { id: "root", title: "总集", parent_id: null, public: 1 },
    { id: "dir-a", title: "目录甲", parent_id: "root", public: 1 },
    { id: "dir-b", title: "目录乙", parent_id: "root", public: 1 },
  ];
  const tree = buildVisibleTree(cols, { isOwner: false, focusId: "root" });
  const bps: ScopeBlueprintInput[] = [
    {
      id: "bp-a",
      title: "铁块仙术线",
      purpose: "production",
      tagsId: [1101],
      tag: ["xianshu"],
      collectionIds: ["dir-a"],
    },
    {
      id: "bp-b",
      title: "普通铁块线",
      purpose: "production",
      tagsId: [1101],
      tag: [],
      collectionIds: ["dir-b"],
    },
  ];

  // 当前在目录甲，选中产物 1101 + 特点 xianshu + 关键词“铁块”
  // 目录乙里有 1101 和“铁块”，但没有 xianshu（组合数为 0）
  const q = parseListQuery(
    "tags=1101&tag=xianshu&keyword=铁块&sort=product_sort&view=compare",
    "collection"
  );
  const facets = computeScopedFacets({
    tree,
    currentCollectionId: "dir-a",
    rootOnly: false,
    blueprints: bps,
    query: q,
  });

  const dirB = facets.tree[0].children.find((n) => n.id === "dir-b")!;
  assert.equal(dirB.count, 0);

  const next = retainedQueryForNode(dirB, q);
  assert.deepEqual(next.items, [1101]);
  assert.deepEqual(next.traits, []);
  assert.equal(next.keyword, "铁块");
  assert.equal(next.sort, "product_sort");
  assert.equal(next.view, "compare");

  // 若新目录里没有选中产物，去掉该产物并把 product_sort 恢复为默认按标题排序
  const qMissingItem = parseListQuery(
    "tags=1104&purpose=production&sort=product_sort",
    "collection"
  );
  const facets2 = computeScopedFacets({
    tree,
    currentCollectionId: "dir-a",
    rootOnly: false,
    blueprints: bps,
    query: qMissingItem,
  });
  const dirB2 = facets2.tree[0].children.find((n) => n.id === "dir-b")!;
  const next2 = retainedQueryForNode(dirB2, qMissingItem);
  assert.deepEqual(next2.items, []);
  assert.equal(next2.purpose, "production");
  assert.equal(next2.sort, "title");
});
