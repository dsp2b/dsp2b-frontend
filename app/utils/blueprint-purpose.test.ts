import test from "node:test";
import assert from "node:assert/strict";
import { detectPurpose } from "./blueprint-purpose.ts";

test("detectPurpose：七种用途基本判定", () => {
  // 1. production：有配方机器，非防御非超市
  assert.equal(
    detectPurpose({
      buildings: [{ item_id: 2303, count: 4, recipe_ids: [1] }],
      items: [{ item_id: 1101, role: "main", can_build: false }],
    }),
    "production"
  );

  // 2. mall：有配方机器，成品中至少 2 种建筑/战斗单位且占比 >= 一半
  assert.equal(
    detectPurpose({
      buildings: [{ item_id: 2303, count: 6, recipe_ids: [1, 2] }],
      items: [
        { item_id: 2001, role: "main", can_build: true },
        { item_id: 2011, role: "main", can_build: true },
      ],
    }),
    "mall"
  );

  // 3. power：无配方机器，发电设施得分最高
  assert.equal(
    detectPurpose({
      buildings: [{ item_id: 2210, count: 4 }],
    }),
    "power"
  );

  // 4. mining：无配方机器，采集设备得分最高
  assert.equal(
    detectPurpose({
      buildings: [{ item_id: 2316, count: 2 }],
    }),
    "mining"
  );

  // 5. dyson：无配方机器，戴森球设施得分最高
  assert.equal(
    detectPurpose({
      buildings: [{ item_id: 2312, count: 3 }],
    }),
    "dyson"
  );

  // 6. defense：无配方机器，防御设施得分最高
  assert.equal(
    detectPurpose({
      buildings: [{ item_id: 3001, count: 5 }],
    }),
    "defense"
  );

  // 7. logistics：无配方机器，物流仓储得分最高
  assert.equal(
    detectPurpose({
      buildings: [{ item_id: 2104, count: 2 }],
    }),
    "logistics"
  );
});

test("detectPurpose：无用途返回 null", () => {
  assert.equal(detectPurpose({ buildings: [] }), null);
  // 只有传送带和地基
  assert.equal(
    detectPurpose({
      buildings: [
        { item_id: 2003, count: 100 },
        { item_id: 1131, count: 50 },
      ],
    }),
    null
  );
});

test("detectPurpose：有机器时的 50 座防御阈值边界", () => {
  // 49 座防御 < 50，即使大于机器数也不算 defense
  assert.equal(
    detectPurpose({
      buildings: [
        { item_id: 2303, count: 10, recipe_ids: [1] },
        { item_id: 3001, count: 49 },
      ],
    }),
    "production"
  );

  // 50 座防御 >= 50 且 > 49 台机器 → defense
  assert.equal(
    detectPurpose({
      buildings: [
        { item_id: 2303, count: 49, recipe_ids: [1] },
        { item_id: 3001, count: 20 },
        { item_id: 3010, count: 30 },
      ],
    }),
    "defense"
  );

  // 50 座防御 == 50 台机器（未严格大于）→ production
  assert.equal(
    detectPurpose({
      buildings: [
        { item_id: 2303, count: 50, recipe_ids: [1] },
        { item_id: 3005, count: 50 },
      ],
    }),
    "production"
  );

  // 51 座防御 > 50 台机器 → defense
  assert.equal(
    detectPurpose({
      buildings: [
        { item_id: 2303, count: 50, recipe_ids: [1] },
        { item_id: 3005, count: 51 },
      ],
    }),
    "defense"
  );
});

test("detectPurpose：超市半数规则边界与战斗单位", () => {
  const machines = [{ item_id: 2303, count: 4, recipe_ids: [1] }];

  // 只有 1 种建筑（不足 2 种）→ production
  assert.equal(
    detectPurpose({
      buildings: machines,
      items: [{ item_id: 2001, role: "main", can_build: true }],
    }),
    "production"
  );

  // 2/4 = 50%（恰好一半）→ mall
  assert.equal(
    detectPurpose({
      buildings: machines,
      items: [
        { item_id: 2001, role: "main", can_build: true },
        { item_id: 2011, role: "main", can_build: true },
        { item_id: 1101, role: "main", can_build: false },
        { item_id: 1120, role: "byproduct", can_build: false },
      ],
    }),
    "mall"
  );

  // 2/5 = 40%（不足一半）→ production
  assert.equal(
    detectPurpose({
      buildings: machines,
      items: [
        { item_id: 2001, role: "main", can_build: true },
        { item_id: 2011, role: "main", can_build: true },
        { item_id: 1101, role: "main", can_build: false },
        { item_id: 1102, role: "main", can_build: false },
        { item_id: 1120, role: "byproduct", can_build: false },
      ],
    }),
    "production"
  );

  // 3/5 = 60%（超过一半）→ mall
  assert.equal(
    detectPurpose({
      buildings: machines,
      items: [
        { item_id: 2001, role: "main", can_build: true },
        { item_id: 5001, role: "main", can_build: false },
        { item_id: 5112, role: "main", can_build: false },
        { item_id: 1101, role: "main", can_build: false },
        { item_id: 1102, role: "main", can_build: false },
      ],
    }),
    "mall"
  );

  // input 和 surplus 不计入成品分母
  assert.equal(
    detectPurpose({
      buildings: machines,
      items: [
        { item_id: 5002, role: "main", can_build: false },
        { item_id: 5103, role: "main", can_build: false },
        { item_id: 1001, role: "input", can_build: false },
        { item_id: 1002, role: "input", can_build: false },
        { item_id: 1101, role: "surplus", can_build: false },
      ],
    }),
    "mall"
  );

  // 老版本未传 items 时不报错，返回 production
  assert.equal(detectPurpose({ buildings: machines }), "production");
});

test("detectPurpose：仅有分馏塔(2314)也算有生产设备", () => {
  assert.equal(
    detectPurpose({
      buildings: [{ item_id: 2314, count: 12 }],
    }),
    "production"
  );
  // 分馏塔 + 物流站 → production，不是 logistics
  assert.equal(
    detectPurpose({
      buildings: [
        { item_id: 2314, count: 12 },
        { item_id: 2104, count: 2 },
      ],
    }),
    "production"
  );
});

test("detectPurpose：风力涡轮机(2203)、太阳能板(2205)按 0.05、蓄电器(2206)按 0.2 加权", () => {
  // 19 太阳能板 = 0.95 < 1 物流站 → logistics
  assert.equal(
    detectPurpose({
      buildings: [
        { item_id: 2205, count: 19 },
        { item_id: 2104, count: 1 },
      ],
    }),
    "logistics"
  );

  // 20 太阳能板 = 1.0 == 1 物流站，平分按顺序 power 优先 → power
  assert.equal(
    detectPurpose({
      buildings: [
        { item_id: 2205, count: 20 },
        { item_id: 2104, count: 1 },
      ],
    }),
    "power"
  );

  // 19 风力涡轮机 = 0.95 < 1 矿机 → mining
  assert.equal(
    detectPurpose({
      buildings: [
        { item_id: 2203, count: 19 },
        { item_id: 2301, count: 1 },
      ],
    }),
    "mining"
  );

  // 21 风力涡轮机 = 1.05 > 1 矿机 → power
  assert.equal(
    detectPurpose({
      buildings: [
        { item_id: 2203, count: 21 },
        { item_id: 2301, count: 1 },
      ],
    }),
    "power"
  );

  // 4 蓄电器 = 0.8 < 1 矿机 → mining；5 蓄电器 = 1.0 == 1 矿机 → power
  assert.equal(
    detectPurpose({
      buildings: [
        { item_id: 2206, count: 4 },
        { item_id: 2301, count: 1 },
      ],
    }),
    "mining"
  );
  assert.equal(
    detectPurpose({
      buildings: [
        { item_id: 2206, count: 5 },
        { item_id: 2301, count: 1 },
      ],
    }),
    "power"
  );
});

test("detectPurpose：无机器时平分按 dyson > power > defense > mining > logistics 顺序", () => {
  assert.equal(
    detectPurpose({ buildings: [{ item_id: 2208, count: 1 }, { item_id: 2210, count: 1 }] }),
    "dyson"
  );
  assert.equal(
    detectPurpose({ buildings: [{ item_id: 2210, count: 1 }, { item_id: 3001, count: 1 }] }),
    "power"
  );
  assert.equal(
    detectPurpose({ buildings: [{ item_id: 3001, count: 1 }, { item_id: 2301, count: 1 }] }),
    "defense"
  );
  assert.equal(
    detectPurpose({ buildings: [{ item_id: 2301, count: 1 }, { item_id: 2104, count: 1 }] }),
    "mining"
  );
});
