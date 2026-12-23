import test from "node:test";
import assert from "node:assert/strict";
import { detectBlueprint } from "./detect.ts";

test("detectBlueprint：返回 purpose、traits、清洗后的 items 和 area", () => {
  const result = detectBlueprint({
    title: "单塔铁块",
    description: "",
    parsed: {
      blueprint: { ShortDesc: "铁块", Desc: "" },
      buildings: [
        { item_id: 2104, count: 1 },
        { item_id: 2315, count: 20, recipe_ids: [1] },
      ],
      items: [
        { item_id: 1101, name: "铁块", icon_path: "iron", can_build: false, role: "main", rate: 1200 },
        { item_id: 1001, name: "铁矿", icon_path: "ore", can_build: false, role: "input", rate: -1200 },
        { item_id: 1121, name: "重氢", icon_path: "deut", can_build: false, role: "byproduct", rate: null },
        // 无效项应被过滤
        { item_id: 0, role: "main", rate: 10 },
        { item_id: 1102, role: "unknown", rate: 10 },
        { item_id: 1103, role: "main", rate: Number.NaN },
      ],
      area: { width: 20, height: 30, count: 1 },
      stack: null,
    },
  });

  assert.equal(result.purpose, "production");
  assert.deepEqual(result.traits, ["yita_yiwu"]);
  assert.deepEqual(result.items, [
    { item_id: 1101, role: "main", rate: 1200 },
    { item_id: 1001, role: "input", rate: -1200 },
    { item_id: 1121, role: "byproduct", rate: null },
  ]);
  assert.deepEqual(result.area, { width: 20, height: 30, count: 1 });
});

test("detectBlueprint：超市判断保留 can_build，但返回 items 只含 item_id/role/rate", () => {
  const result = detectBlueprint({
    parsed: {
      buildings: [{ item_id: 2303, count: 4, recipe_ids: [1, 2] }],
      items: [
        { item_id: 2001, name: "传送带", can_build: true, role: "main", rate: 60 },
        { item_id: 2011, name: "分拣器", can_build: true, role: "main", rate: 60 },
      ],
      area: null,
    },
  });

  assert.equal(result.purpose, "mall");
  assert.deepEqual(result.items, [
    { item_id: 2001, role: "main", rate: 60 },
    { item_id: 2011, role: "main", rate: 60 },
  ]);
  assert.equal(result.area, null);
});

test("detectBlueprint：title/description 缺省时回退到 parsed.blueprint.ShortDesc/Desc", () => {
  const result = detectBlueprint({
    parsed: {
      blueprint: { ShortDesc: "仙术矿机", Desc: "" },
      buildings: [{ item_id: 2316, count: 2 }],
    },
  });
  assert.equal(result.purpose, "mining");
  assert.deepEqual(result.traits, ["xianshu"]);
});

test("detectBlueprint：老版本服务缺少 items 和 area 时不崩溃，不判一塔一物", () => {
  const result = detectBlueprint({
    title: "老蓝图",
    parsed: {
      buildings: [
        { item_id: 2104, count: 1 },
        { item_id: 2303, count: 5, recipe_ids: [1] },
      ],
    },
  });
  assert.equal(result.purpose, "production");
  assert.deepEqual(result.traits, []);
  assert.deepEqual(result.items, []);
  assert.equal(result.area, null);
});

test("detectBlueprint：透传 parsed.mixed_belt 为 hundai 特点", () => {
  const withMixed = detectBlueprint({
    title: "混带产线",
    parsed: {
      buildings: [{ item_id: 2303, count: 4, recipe_ids: [1] }],
      mixed_belt: true,
    },
  });
  assert.deepEqual(withMixed.traits, ["hundai"]);

  const withoutMixed = detectBlueprint({
    title: "普通产线",
    parsed: {
      buildings: [{ item_id: 2303, count: 4, recipe_ids: [1] }],
      mixed_belt: false,
    },
  });
  assert.deepEqual(withoutMixed.traits, []);
});
