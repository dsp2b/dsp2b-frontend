import test from "node:test";
import assert from "node:assert/strict";
import { cardSummary, formatRate } from "./card-summary.ts";

test("formatRate 小于 0.1、小于 10 保留一位小数、千分位与未知数量", () => {
  assert.equal(formatRate(null, "zh-CN"), null);
  assert.equal(formatRate(undefined, "en"), null);
  assert.equal(formatRate(0.04, "zh-CN"), "<0.1");
  assert.equal(formatRate(-0.09, "en"), "<0.1");
  assert.equal(formatRate(0.1, "zh-CN"), "0.1");
  assert.equal(formatRate(3.45, "en"), "3.5");
  assert.equal(formatRate(9, "zh-CN"), "9.0");
  assert.equal(formatRate(10, "en"), "10");
  assert.equal(formatRate(1665, "en"), "1,665");
  assert.equal(formatRate(-12000, "zh-CN"), "12,000");
});

test("cardSummary 一种主产物与最多 3 种原料 +N", () => {
  const res = cardSummary({
    products: [
      { item_id: 1101, role: "main", rate: 1200, count: 1200 },
      { item_id: 1001, role: "input", rate: -1200, count: -1200 },
      { item_id: 1002, role: "input", rate: -600, count: -600 },
      { item_id: 1003, role: "input", rate: -300, count: -300 },
      { item_id: 1004, role: "input", rate: -150, count: -150 },
      { item_id: 1104, role: "surplus", rate: 5, count: 5 },
    ],
    purpose: "production",
    locale: "zh-CN",
  });
  assert.equal(res.output.kind, "product");
  if (res.output.kind === "product") {
    assert.equal(res.output.item.itemId, 1101);
    assert.equal(res.output.item.formattedRate, "1,200");
    assert.equal(res.output.totalCount, 1);
    assert.equal(res.output.isSelected, false);
  }
  assert.equal(res.input.kind, "materials");
  if (res.input.kind === "materials") {
    assert.equal(res.input.inputs.length, 3);
    assert.equal(res.input.extraInputCount, 1);
    assert.equal(res.input.byproduct, null);
  }
});

test("cardSummary 多种主产物：蓝图图标里的物品优先，再按产量从高到低", () => {
  const res = cardSummary({
    products: [
      { item_id: 1101, role: "main", rate: 900, count: 900 },
      { item_id: 1104, role: "main", rate: 120, count: 120 },
      { item_id: 1105, role: "main", rate: 600, count: 600 },
    ],
    icons: { Layout: 10, Icon0: { ItemID: 1104 } },
    purpose: "production",
    locale: "en",
  });
  assert.equal(res.output.kind, "product");
  if (res.output.kind === "product") {
    assert.equal(res.output.item.itemId, 1104);
    assert.equal(res.output.item.formattedRate, "120");
    assert.equal(res.output.totalCount, 3);
  }
});

test("cardSummary 有副产时放在原料之后；选中副产时主行显示该产物", () => {
  const base = {
    products: [
      { item_id: 1114, role: "main", rate: 180, count: 180 },
      { item_id: 1120, role: "byproduct", rate: 60, count: 60 },
      { item_id: 1007, role: "input", rate: -120, count: -120 },
    ],
    purpose: "production",
    locale: "zh-CN",
  };
  const normal = cardSummary(base);
  assert.equal(normal.output.kind, "product");
  if (normal.output.kind === "product") {
    assert.equal(normal.output.item.itemId, 1114);
  }
  assert.equal(normal.input.kind, "materials");
  if (normal.input.kind === "materials") {
    assert.equal(normal.input.byproduct?.itemId, 1120);
    assert.equal(normal.input.byproduct?.formattedRate, "60");
  }

  const selected = cardSummary({ ...base, selectedItem: 1120 });
  assert.equal(selected.output.kind, "product");
  if (selected.output.kind === "product") {
    assert.equal(selected.output.item.itemId, 1120);
    assert.equal(selected.output.item.formattedRate, "60");
    assert.equal(selected.output.isSelected, true);
  }
});

test("cardSummary 超市显示最多 6 个图标和总数；选中物品时仍显示该物品产量", () => {
  const products = [1, 2, 3, 4, 5, 6, 7].map((i) => ({
    item_id: 2000 + i,
    role: "main",
    rate: 30 * i,
    count: 30 * i,
  }));
  const mall = cardSummary({ products, purpose: "mall", locale: "zh-CN" });
  assert.equal(mall.output.kind, "mall");
  if (mall.output.kind === "mall") {
    assert.equal(mall.output.items.length, 6);
    assert.equal(mall.output.totalCount, 7);
  }

  const selected = cardSummary({
    products,
    purpose: "mall",
    selectedItem: 2003,
    locale: "zh-CN",
  });
  assert.equal(selected.output.kind, "product");
  if (selected.output.kind === "product") {
    assert.equal(selected.output.item.itemId, 2003);
    assert.equal(selected.output.item.formattedRate, "90");
    assert.equal(selected.output.isSelected, true);
  }
});

test("cardSummary 没有产物显示主要建筑和用途（采集特殊）", () => {
  const power = cardSummary({
    products: [],
    buildings: [
      { item_id: 2001, count: 5000 }, // 传送带被排除
      { item_id: 2205, count: 1665 }, // 太阳能板
    ],
    purpose: "power",
    locale: "zh-CN",
  });
  assert.equal(power.output.kind, "building");
  if (power.output.kind === "building") {
    assert.equal(power.output.itemId, 2205);
    assert.equal(power.output.formattedCount, "1,665");
  }
  assert.deepEqual(power.input, { kind: "no_product", purpose: "power" });

  const mining = cardSummary({
    products: [],
    buildings: [{ item_id: 2316, count: 12 }],
    purpose: "mining",
    locale: "en",
  });
  assert.deepEqual(mining.input, { kind: "no_product", purpose: "mining" });
});

test("cardSummary 数量无法计算（有 role 但 rate 为空）不显示数字", () => {
  const res = cardSummary({
    products: [{ item_id: 1121, role: "main", rate: null, count: 0 }],
    purpose: "production",
    locale: "zh-CN",
  });
  assert.equal(res.output.kind, "product");
  if (res.output.kind === "product") {
    assert.equal(res.output.item.itemId, 1121);
    assert.equal(res.output.item.rate, null);
    assert.equal(res.output.item.formattedRate, null);
  }
});

test("cardSummary 旧数据无 role 返回中性 legacy 标签且不报错，未知物品 ID 不崩溃", () => {
  const res = cardSummary({
    products: [
      { item_id: 1101, count: 60 },
      { item_id: 9999999, count: 10 },
      { item_id: 1001, count: -60 },
    ],
    locale: "en",
  });
  assert.equal(res.output.kind, "legacy");
  if (res.output.kind === "legacy") {
    assert.equal(res.output.totalCount, 2);
    assert.equal(res.output.items[1].name, "Unknown item");
  }
});
