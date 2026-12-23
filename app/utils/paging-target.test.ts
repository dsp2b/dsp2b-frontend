import assert from "node:assert/strict";
import { test } from "node:test";
import { pagingTarget } from "./paging-target.ts";

test("pagingTarget：只有页码不同才算翻页，第 1 页的地址不带 page", () => {
  assert.equal(pagingTarget("", "?page=4"), 4);
  assert.equal(pagingTarget("?page=4", ""), 1);
  assert.equal(pagingTarget("?items=1101&sort=like&page=2", "?sort=like&items=1101&page=3"), 3);
  assert.equal(pagingTarget("", ""), 1);
});

test("pagingTarget：换了筛选或排序不算翻页", () => {
  assert.equal(pagingTarget("?page=4", "?purpose=mall"), null);
  assert.equal(pagingTarget("?sort=like&page=2", "?page=2"), null);
  assert.equal(pagingTarget("?items=1101", "?items=1102"), null);
});

test("pagingTarget：地址里的页码不合法时按第 1 页", () => {
  assert.equal(pagingTarget("?page=2", "?page=abc"), 1);
  assert.equal(pagingTarget("?page=2", "?page=-3"), 1);
});
