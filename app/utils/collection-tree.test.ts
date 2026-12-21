import test from "node:test";
import assert from "node:assert/strict";
import type { collection } from "@prisma/client";
import {
  buildCollectionTree,
  buildSelectTree,
  descendantIds,
  expandedTreeKey,
  flattenTree,
  searchCollections,
  selectableParents,
  type CollectionTree,
} from "./collection-tree.ts";

function row(id: string, parent_id: string | null, title: string): collection {
  return {
    id,
    user_id: "65a1b2c3d4e5f60718293a01",
    title,
    description: null,
    parent_id,
    download_file: null,
    public: 1,
    status: 1,
    createtime: new Date(0),
    updatetime: new Date(0),
  } as collection;
}

// r ─ a ─ a1
// └ b      s
const ROWS = [
  row("r", null, "全流程蓝图包"),
  row("a", "r", "一塔一物"),
  row("a1", "a", "建筑"),
  row("b", "r", "开局建造"),
  row("s", null, "Starter"),
];

const TREE = buildCollectionTree(ROWS);

test("flattenTree：按树的顺序列出，路径从最上层开始，深度从 0 起", () => {
  assert.deepEqual(flattenTree(TREE), [
    { id: "r", title: "全流程蓝图包", path: ["全流程蓝图包"], depth: 0 },
    { id: "a", title: "一塔一物", path: ["全流程蓝图包", "一塔一物"], depth: 1 },
    { id: "a1", title: "建筑", path: ["全流程蓝图包", "一塔一物", "建筑"], depth: 2 },
    { id: "b", title: "开局建造", path: ["全流程蓝图包", "开局建造"], depth: 1 },
    { id: "s", title: "Starter", path: ["Starter"], depth: 0 },
  ]);
  assert.deepEqual(flattenTree([]), []);
  // 旧数据里没有 children 字段的节点也能列出
  assert.deepEqual(flattenTree([{ id: "x", title: "X" } as CollectionTree]), [
    { id: "x", title: "X", path: ["X"], depth: 0 },
  ]);
});

test("flattenTree：成环的旧数据不会死循环，每个节点只出现一次", () => {
  const a = { id: "a", title: "A" } as CollectionTree;
  const b = { id: "b", title: "B", children: [a] } as CollectionTree;
  a.children = [b];
  assert.deepEqual(flattenTree([a, b]), [
    { id: "a", title: "A", path: ["A"], depth: 0 },
    { id: "b", title: "B", path: ["A", "B"], depth: 1 },
  ]);
});

test("descendantIds：包含所有层级的下级，不含自己；叶子或未知 id 为空", () => {
  assert.deepEqual(descendantIds(TREE, "r"), ["a", "a1", "b"]);
  assert.deepEqual(descendantIds(TREE, "a"), ["a1"]);
  assert.deepEqual(descendantIds(TREE, "a1"), []);
  assert.deepEqual(descendantIds(TREE, "nope"), []);
});

test("descendantIds：成环时能结束", () => {
  const a = { id: "a", title: "A" } as CollectionTree;
  const b = { id: "b", title: "B", children: [a] } as CollectionTree;
  a.children = [b];
  assert.deepEqual(descendantIds([a], "a"), ["b"]);
  assert.deepEqual(descendantIds([a], "b"), ["a"]);
});

test("selectableParents：去掉自己和全部下级，其余保持树形和顺序", () => {
  assert.deepEqual(
    flattenTree(selectableParents(TREE, "a")).map((n) => n.id),
    ["r", "b", "s"]
  );
  assert.deepEqual(
    flattenTree(selectableParents(TREE, "r")).map((n) => n.id),
    ["s"]
  );
  assert.deepEqual(
    flattenTree(selectableParents(TREE, "a1")).map((n) => n.id),
    ["r", "a", "b", "s"]
  );
  // 结果仍是树：b 还挂在 r 下
  const parents = selectableParents(TREE, "a");
  assert.equal(parents.length, 2);
  assert.equal(parents[0].id, "r");
  assert.deepEqual(
    parents[0].children?.map((n) => n.id),
    ["b"]
  );
});

test("selectableParents：成环的旧数据里，环上的节点互相不能选", () => {
  const a = { id: "a", title: "A" } as CollectionTree;
  const b = { id: "b", title: "B", children: [a] } as CollectionTree;
  a.children = [b];
  assert.deepEqual(selectableParents([a], "a"), []);
  assert.deepEqual(
    flattenTree(selectableParents([a], "b")).map((n) => n.id),
    ["a"]
  );
});

test("searchCollections：路径任一部分匹配即可，不区分大小写；空关键字返回全部", () => {
  const list = flattenTree(TREE);
  assert.deepEqual(searchCollections(list, "一塔").map((n) => n.id), ["a", "a1"]);
  assert.deepEqual(searchCollections(list, "建筑").map((n) => n.id), ["a1"]);
  assert.deepEqual(searchCollections(list, "starter").map((n) => n.id), ["s"]);
  assert.deepEqual(searchCollections(list, "STAR").map((n) => n.id), ["s"]);
  assert.deepEqual(searchCollections(list, ""), list);
  assert.deepEqual(searchCollections(list, "   "), list);
  assert.deepEqual(searchCollections(list, "没有这个"), []);
});

test("buildCollectionTree：上级缺失或互相成环的旧数据也全部列出，不会丢节点", () => {
  const orphans = buildCollectionTree([
    row("r", null, "根"),
    row("o", "missing", "上级不见了"),
  ]);
  assert.deepEqual(
    orphans.map((n) => n.id),
    ["r", "o"]
  );

  const cycle = buildCollectionTree([
    row("r", null, "根"),
    row("c1", "c2", "环一"),
    row("c2", "c1", "环二"),
  ]);
  assert.equal(cycle.length, 2);
  const head = cycle.find((n) => n.id === "c1");
  assert.ok(head);
  assert.deepEqual(
    head.children?.map((n) => n.id),
    ["c2"]
  );

  const self = buildCollectionTree([row("me", "me", "指向自己")]);
  assert.deepEqual(
    self.map((n) => n.id),
    ["me"]
  );
});

test("buildSelectTree 与 expandedTreeKey 保持旧发布页需要的形状", () => {
  assert.deepEqual(buildSelectTree(TREE), [
    {
      key: "r",
      label: "全流程蓝图包",
      value: "r",
      children: [
        { key: "a", label: "一塔一物", value: "a", children: [{ key: "a1", label: "建筑", value: "a1", children: [] }] },
        { key: "b", label: "开局建造", value: "b", children: [] },
      ],
    },
    { key: "s", label: "Starter", value: "s", children: [] },
  ]);
  assert.deepEqual(expandedTreeKey(TREE, 1), ["r"]);
  assert.deepEqual(expandedTreeKey(TREE, 2), ["r", "a"]);
});
