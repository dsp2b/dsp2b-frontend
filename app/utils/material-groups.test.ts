import test from "node:test";
import assert from "node:assert/strict";
import {
  areaSummary,
  groupMaterials,
  noProductReason,
  sprayNote,
  stripMarkdown,
} from "./material-groups.ts";

test("groupMaterials 按角色分为需要、产出、副产和余量，并按数量降序排列", () => {
  const result = groupMaterials([
    { item_id: 1101, count: -120, role: "input", rate: -120 },
    { item_id: 1104, count: -360, role: "input", rate: -360 },
    { item_id: 1124, count: 180, role: "main", rate: 180 },
    { item_id: 1120, count: 60, role: "byproduct", rate: 60 },
    { item_id: 1109, count: 15, role: "surplus", rate: 15.5 },
    { item_id: 1103, count: 45, role: "surplus", rate: 45 },
    { item_id: 1123, count: 300, role: "main", rate: 300 },
  ]);

  assert.deepEqual(result.need, [
    { item_id: 1104, rate: 360 },
    { item_id: 1101, rate: 120 },
  ]);
  assert.deepEqual(result.output, [
    { item_id: 1123, rate: 300 },
    { item_id: 1124, rate: 180 },
  ]);
  assert.deepEqual(result.byproduct, [{ item_id: 1120, rate: 60 }]);
  assert.deepEqual(result.surplus, [
    { item_id: 1103, rate: 45 },
    { item_id: 1109, rate: 15.5 },
  ]);
  assert.deepEqual(result.legacy, []);
});

test("groupMaterials 无法计算数量（如分馏塔重氢）排在同组最后且 rate 为 null", () => {
  const result = groupMaterials([
    { item_id: 1121, count: 0, role: "main", rate: null },
    { item_id: 1124, count: 90, role: "main", rate: 90 },
    { item_id: 1120, count: 0, role: "input", rate: null },
    { item_id: 1101, count: -30, role: "input", rate: -30 },
  ]);

  assert.deepEqual(result.output, [
    { item_id: 1124, rate: 90 },
    { item_id: 1121, rate: null },
  ]);
  assert.deepEqual(result.need, [
    { item_id: 1101, rate: 30 },
    { item_id: 1120, rate: null },
  ]);
});

test("groupMaterials 旧数据无 role：正数归入中性 legacy 组（绝不归入主产物），负数归入 need", () => {
  const result = groupMaterials([
    { item_id: 1101, count: -180 },
    { item_id: 1104, count: -60 },
    { item_id: 1301, count: 90 },
    { item_id: 1303, count: 240 },
    { item_id: 1109, count: 0 },
  ]);

  assert.deepEqual(result.output, []);
  assert.deepEqual(result.byproduct, []);
  assert.deepEqual(result.surplus, []);
  assert.deepEqual(result.legacy, [
    { item_id: 1303, rate: 240 },
    { item_id: 1301, rate: 90 },
  ]);
  assert.deepEqual(result.need, [
    { item_id: 1101, rate: 180 },
    { item_id: 1104, rate: 60 },
  ]);
});

test("noProductReason 根据用途和建筑说明无产物原因", () => {
  assert.equal(noProductReason("mining", []), "mining");
  assert.equal(noProductReason("power", []), "power");
  assert.equal(noProductReason("defense", []), "defense");
  assert.equal(noProductReason("dyson", []), "dyson");
  assert.equal(noProductReason("logistics", []), "logistics");
  assert.equal(noProductReason("production", []), "generic");
  // 无用途时按建筑推断
  assert.equal(noProductReason(null, [{ item_id: 2301, count: 8 }]), "mining");
  assert.equal(noProductReason(null, [{ item_id: 2205, count: 200 }]), "power");
  assert.equal(noProductReason(null, []), "generic");
});

test("areaSummary 区分单区域、多区域与缺失", () => {
  assert.deepEqual(areaSummary({ width: 82, height: 21, count: 1 }), {
    kind: "single",
    width: 82,
    height: 21,
  });
  assert.deepEqual(areaSummary({ width: 82, height: 21, count: 5 }), {
    kind: "multi",
    count: 5,
  });
  assert.deepEqual(areaSummary({ width: null, height: null, count: 3 }), {
    kind: "multi",
    count: 3,
  });
  assert.equal(areaSummary({ width: null, height: null, count: null }), null);
  assert.equal(areaSummary({ width: 0, height: 0, count: 0 }), null);
  assert.equal(areaSummary(null), null);
});

test("sprayNote 按是否含喷涂机 2313 判定增产口径", () => {
  assert.equal(
    sprayNote([
      { item_id: 2303, count: 12 },
      { item_id: 2313, count: 4 },
    ]),
    "proliferated"
  );
  assert.equal(
    sprayNote([
      { item_id: 2303, count: 12 },
      { item_id: 2313, count: 0 },
    ]),
    "no_proliferator"
  );
  assert.equal(sprayNote([{ item_id: 2303, count: 12 }]), "no_proliferator");
  assert.equal(
    sprayNote(JSON.stringify([{ item_id: 2313, count: 1 }])),
    "proliferated"
  );
  assert.equal(sprayNote(null), "no_proliferator");
});

test("stripMarkdown 去除 Markdown 语法、脚本标签并截断为纯文本", () => {
  assert.equal(
    stripMarkdown("# 标题\n\n这是 **粗体** 和 [链接](https://example.com) ![图](a.png)\n- 列表"),
    "标题 这是 粗体 和 链接 列表"
  );
  assert.equal(
    stripMarkdown("说明 <script>alert(1)</script> &amp; <b>正文</b>"),
    "说明 & 正文"
  );
  assert.equal(stripMarkdown(""), "");
  assert.equal(stripMarkdown("a".repeat(200), 50).length, 50);
});
