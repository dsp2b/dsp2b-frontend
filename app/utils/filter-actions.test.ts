import test from "node:test";
import assert from "node:assert/strict";
import { parseListQuery, type ListQuery } from "./list-query.ts";
import {
  clearAll,
  countActiveFilters,
  pickItem,
  removeCondition,
  setPurpose,
  toggleTrait,
} from "./filter-actions.ts";

function makeQuery(search = ""): ListQuery {
  return parseListQuery(search, "home");
}

test("pickItem: 点选物品切到产量排序并回到第 1 页", () => {
  const q = makeQuery("?sort=like&page=3&purpose=production&tag=heihe");
  const next = pickItem(q, 1101);
  assert.deepEqual(next.items, [1101]);
  assert.equal(next.sort, "product_sort");
  assert.equal(next.page, 1);
  assert.equal(next.purpose, "production");
  assert.deepEqual(next.traits, ["heihe"]);
  // 不修改原对象
  assert.deepEqual(q.items, []);
  assert.equal(q.page, 3);
});

test("pickItem: 再点同一物品取消选中并恢复之前的排序（默认 latest）", () => {
  const initial = makeQuery("?sort=like&page=2");
  const picked = pickItem(initial, 1101, initial.sort);
  assert.deepEqual(picked.items, [1101]);
  assert.equal(picked.sort, "product_sort");

  const unpicked = pickItem(picked, 1101, initial.sort);
  assert.deepEqual(unpicked.items, []);
  assert.equal(unpicked.sort, "like");
  assert.equal(unpicked.page, 1);

  // 未传 prevSort 或 prevSort 为 product_sort 时回退到 latest
  const unpickedDefault = pickItem(picked, 1101);
  assert.equal(unpickedDefault.sort, "latest");
  const unpickedFromProduct = pickItem(picked, 1101, "product_sort");
  assert.equal(unpickedFromProduct.sort, "latest");
});

test("pickItem: 换一个物品会替换当前选中，旧链接多选物品时也会替换", () => {
  const single = makeQuery("?tags=1101&sort=product_sort&page=4");
  const replaced = pickItem(single, 1102);
  assert.deepEqual(replaced.items, [1102]);
  assert.equal(replaced.sort, "product_sort");
  assert.equal(replaced.page, 1);

  const legacyMulti = makeQuery("?tags=1101,1102,1103&sort=copy&page=2");
  const replacedLegacy = pickItem(legacyMulti, 1104);
  assert.deepEqual(replacedLegacy.items, [1104]);
  assert.equal(replacedLegacy.sort, "product_sort");
  assert.equal(replacedLegacy.page, 1);
});

test("pickItem: 传入 null 清空物品并恢复排序", () => {
  const legacyMulti = makeQuery("?tags=1101,1102&sort=product_sort&page=3");
  const cleared = pickItem(legacyMulti, null, "copy");
  assert.deepEqual(cleared.items, []);
  assert.equal(cleared.sort, "copy");
  assert.equal(cleared.page, 1);
});

test("setPurpose: 单选用途，再点取消，不影响其他条件，回到第 1 页", () => {
  const q = makeQuery("?tags=1101&tag=xianshu&page=5&view=compare");
  const selected = setPurpose(q, "power");
  assert.equal(selected.purpose, "power");
  assert.deepEqual(selected.items, [1101]);
  assert.deepEqual(selected.traits, ["xianshu"]);
  assert.equal(selected.view, "compare");
  assert.equal(selected.page, 1);

  const switched = setPurpose(selected, "mall");
  assert.equal(switched.purpose, "mall");

  const cleared = setPurpose(switched, "mall");
  assert.equal(cleared.purpose, null);
  assert.deepEqual(cleared.items, [1101]);
});

test("toggleTrait: 多选特点，重复点击取消，不影响用户旧标签和其他条件", () => {
  const q = makeQuery("?tag=u:custom&purpose=defense&page=3");
  const added = toggleTrait(q, "xianshu");
  assert.deepEqual(added.traits, ["u:custom", "xianshu"]);
  assert.equal(added.purpose, "defense");
  assert.equal(added.page, 1);

  const added2 = toggleTrait(added, "heihe");
  assert.deepEqual(added2.traits, ["u:custom", "xianshu", "heihe"]);

  const removed = toggleTrait(added2, "xianshu");
  assert.deepEqual(removed.traits, ["u:custom", "heihe"]);
  // 不修改原数组
  assert.deepEqual(q.traits, ["u:custom"]);
});

test("removeCondition: 只去掉指定条件，其他条件保持不变", () => {
  const q = makeQuery(
    "?tags=1101,1102&purpose=production&tag=xianshu,u:old&keyword=铁&sort=product_sort&view=compare&page=4"
  );

  // 去掉旧多选中的一个物品：仍剩 1102，保持 product_sort
  const rmOneItem = removeCondition(q, "item", 1101, "like");
  assert.deepEqual(rmOneItem.items, [1102]);
  assert.equal(rmOneItem.sort, "product_sort");
  assert.equal(rmOneItem.purpose, "production");
  assert.deepEqual(rmOneItem.traits, ["xianshu", "u:old"]);
  assert.equal(rmOneItem.keyword, "铁");
  assert.equal(rmOneItem.view, "compare");
  assert.equal(rmOneItem.page, 1);

  // 去掉最后一个物品：恢复之前的排序
  const rmLastItem = removeCondition(rmOneItem, "item", 1102, "like");
  assert.deepEqual(rmLastItem.items, []);
  assert.equal(rmLastItem.sort, "like");
  assert.equal(rmLastItem.purpose, "production");

  // 只去掉用途
  const rmPurpose = removeCondition(q, "purpose");
  assert.equal(rmPurpose.purpose, null);
  assert.deepEqual(rmPurpose.items, [1101, 1102]);
  assert.deepEqual(rmPurpose.traits, ["xianshu", "u:old"]);
  assert.equal(rmPurpose.keyword, "铁");
  assert.equal(rmPurpose.page, 1);

  // 只去掉一个旧用户标签
  const rmUserTag = removeCondition(q, "trait", "u:old");
  assert.deepEqual(rmUserTag.traits, ["xianshu"]);
  assert.deepEqual(rmUserTag.items, [1101, 1102]);
  assert.equal(rmUserTag.purpose, "production");

  // 只去掉关键字
  const rmKeyword = removeCondition(q, "keyword");
  assert.equal(rmKeyword.keyword, "");
  assert.deepEqual(rmKeyword.items, [1101, 1102]);
  assert.equal(rmKeyword.purpose, "production");
});

test("clearAll: 清空筛选并保留 view 与非 product_sort 排序", () => {
  const q1 = makeQuery(
    "?tags=1101&purpose=mall&tag=heihe&keyword=超市&sort=copy&view=compare&page=3"
  );
  const c1 = clearAll(q1);
  assert.deepEqual(c1.items, []);
  assert.equal(c1.purpose, null);
  assert.deepEqual(c1.traits, []);
  assert.equal(c1.keyword, "");
  assert.equal(c1.view, "compare");
  assert.equal(c1.sort, "copy");
  assert.equal(c1.page, 1);

  const q2 = makeQuery(
    "?tags=1101&sort=product_sort&view=compare&page=2"
  );
  const c2 = clearAll(q2, "like");
  assert.equal(c2.sort, "like");
  assert.equal(c2.view, "compare");
  assert.equal(c2.page, 1);

  const c3 = clearAll(q2);
  assert.equal(c3.sort, "latest");
});

test("countActiveFilters: 统计已选筛选条件数", () => {
  assert.equal(countActiveFilters(makeQuery("")), 0);
  assert.equal(countActiveFilters(makeQuery("?keyword=铁&view=compare&sort=copy")), 0);
  assert.equal(countActiveFilters(makeQuery("?tags=1101")), 1);
  assert.equal(
    countActiveFilters(makeQuery("?tags=1101&purpose=power&tag=xianshu,heihe")),
    4
  );
});
