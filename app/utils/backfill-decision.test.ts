import test from "node:test";
import assert from "node:assert/strict";
import {
  decide,
  type BackfillBlueprintRow,
  type BackfillParsedEntry,
} from "./backfill-decision.ts";

function makeRow(overrides: Partial<BackfillBlueprintRow> = {}): BackfillBlueprintRow {
  return {
    id: "65f000000000000000000001",
    title: "单塔铁块",
    description: "",
    tags_id: [1101, 1102],
    tag: [],
    buildings: JSON.stringify([
      { item_id: 2104, name: "星际物流运输站", count: 1 },
      { item_id: 2315, name: "位面熔炉", count: 20 },
    ]),
    stack: null,
    purpose: null,
    area_width: null,
    area_height: null,
    area_count: null,
    edited: null,
    products: [
      { item_id: 1101, count: 1200 },
      { item_id: 1102, count: 5 },
      { item_id: 1001, count: -1200 },
    ],
    ...overrides,
  };
}

function makeParsedEntry(overrides: Partial<BackfillParsedEntry> = {}): BackfillParsedEntry {
  return {
    id: "65f000000000000000000001",
    parsed: {
      blueprint: { ShortDesc: "单塔铁块", Desc: "" },
      buildings: [
        { item_id: 2104, name: "星际物流运输站", count: 1 },
        { item_id: 2315, name: "位面熔炉", count: 20, recipe_ids: [1] },
      ],
      products: [
        { item_id: 1101, count: 1200 },
        { item_id: 1102, count: 5 },
        { item_id: 1001, count: -1200 },
      ],
      items: [
        { item_id: 1101, name: "铁块", can_build: false, role: "main", rate: 1200.4 },
        { item_id: 1102, name: "磁铁", can_build: false, role: "surplus", rate: 5.2 },
        { item_id: 1001, name: "铁矿", can_build: false, role: "input", rate: -1200.4 },
      ],
      area: { width: 20, height: 30, count: 1 },
      stack: { per_item: { 2315: 1 } },
    },
    ...overrides,
  };
}

test("decide：未改过的旧蓝图（tags_id 等于旧自动集合）→ replace 并补齐新字段", () => {
  const row = makeRow({ tags_id: [1102, 1101] }); // 顺序无关
  const res = decide(row, makeParsedEntry());

  assert.equal(res.action, "replace");
  assert.equal(res.reason, "matched_old_auto");
  assert.equal(res.changed, true);
  assert.ok(res.next);
  assert.equal(res.next.purpose, "production");
  assert.equal(res.next.area_width, 20);
  assert.equal(res.next.area_height, 30);
  assert.equal(res.next.area_count, 1);
  assert.deepEqual(res.next.tags_id, [1101]); // 只含 main/byproduct，不含 surplus
  assert.deepEqual(res.next.tag, ["yita_yiwu"]);
  assert.equal(res.next.edited, false);
  assert.deepEqual(res.next.products, [
    { item_id: 1101, role: "main", rate: 1200.4, count: 1200 },
    { item_id: 1102, role: "surplus", rate: 5.2, count: 5 },
    { item_id: 1001, role: "input", rate: -1200.4, count: -1200 },
  ]);
  const nextBuildings = JSON.parse(res.next.buildings);
  assert.deepEqual(nextBuildings[0].recipe_ids, []);
  assert.deepEqual(nextBuildings[1].recipe_ids, [1]);
  assert.equal(res.next.stack, JSON.stringify({ per_item: { 2315: 1 } }));
});

test("decide：rate 为 null（如重氢分馏）时 count 为 0 且保留 rate=null", () => {
  const row = makeRow({
    tags_id: [1121],
    products: [{ item_id: 1121, count: 0 }],
  });
  const entry = makeParsedEntry({
    parsed: {
      buildings: [{ item_id: 2314, name: "分馏塔", count: 10 }],
      products: [{ item_id: 1121, count: 1 }],
      items: [
        { item_id: 1121, name: "重氢", role: "main", rate: null },
        { item_id: 1120, name: "氢", role: "input", rate: -1800.6 },
      ],
      area: { width: 10, height: 20, count: 1 },
      stack: null,
    },
  });

  const res = decide(row, entry);
  assert.equal(res.action, "replace");
  assert.ok(res.next);
  assert.deepEqual(res.next.products, [
    { item_id: 1121, role: "main", rate: null, count: 0 },
    { item_id: 1120, role: "input", rate: -1800.6, count: -1801 },
  ]);
});

test("decide：解析失败或缺少解析结果 → skip", () => {
  const row = makeRow();
  assert.deepEqual(decide(row, null), {
    action: "skip",
    reason: "missing_parsed",
    next: null,
    changed: false,
  });
  assert.deepEqual(decide(row, { id: row.id, error: "decode failed" }), {
    action: "skip",
    reason: "parse_error",
    next: null,
    changed: false,
  });
  assert.deepEqual(decide(row, { id: row.id, parsed: null }), {
    action: "skip",
    reason: "missing_parsed",
    next: null,
    changed: false,
  });
});

test("decide：超半数建筑（按数量）名为 unknown → skip；恰好一半不跳过", () => {
  const row = makeRow();
  const mostlyUnknown = makeParsedEntry({
    parsed: {
      buildings: [
        { item_id: 9999, name: "unknown", count: 51 },
        { item_id: 2315, name: "位面熔炉", count: 50, recipe_ids: [1] },
      ],
      products: [{ item_id: 1101, count: 1200 }, { item_id: 1102, count: 5 }],
      items: [{ item_id: 1101, role: "main", rate: 1200 }],
    },
  });
  assert.equal(decide(row, mostlyUnknown).action, "skip");
  assert.equal(decide(row, mostlyUnknown).reason, "unknown_buildings");

  const exactHalf = makeParsedEntry({
    parsed: {
      buildings: [
        { item_id: 9999, name: "unknown", count: 50 },
        { item_id: 2315, name: "位面熔炉", count: 50, recipe_ids: [1] },
      ],
      products: [{ item_id: 1101, count: 1200 }, { item_id: 1102, count: 5 }],
      items: [{ item_id: 1101, role: "main", rate: 1200 }],
    },
  });
  assert.equal(decide(row, exactHalf).action, "replace");
});

test("decide：作者已用新页面保存（edited=true 且产物带 role）→ skip", () => {
  const row = makeRow({
    edited: true,
    purpose: "mall",
    tag: ["xianshu", "u:mytag"],
    tags_id: [1101],
    products: [{ item_id: 1101, count: 999, role: "main", rate: 999 }],
  });
  const res = decide(row, makeParsedEntry());
  assert.deepEqual(res, {
    action: "skip",
    reason: "already_edited",
    next: null,
    changed: false,
  });
});

test("decide：作者修改过 tags_id → keep_author，保留数量与副产判断，补充 surplus/input，edited=true", () => {
  const row = makeRow({
    tags_id: [1101, 1120], // 作者保留 1101、手动加入副产 1120，去掉了旧自动结果里的 1102
    products: [
      { item_id: 1101, count: 888 },
      { item_id: 1120, count: 45 },
    ],
  });
  const entry = makeParsedEntry({
    parsed: {
      buildings: [
        { item_id: 2104, name: "星际物流运输站", count: 1 },
        { item_id: 2315, name: "位面熔炉", count: 20, recipe_ids: [1] },
      ],
      products: [
        { item_id: 1101, count: 1200 },
        { item_id: 1102, count: 5 },
      ],
      items: [
        { item_id: 1101, role: "main", rate: 1200 },
        { item_id: 1120, role: "byproduct", rate: 60 },
        { item_id: 1102, role: "surplus", rate: 5.4 },
        { item_id: 1001, role: "input", rate: -1200.2 },
        { item_id: 1103, role: "main", rate: 30 }, // 新结果的另一个 main，作者未选，不应加回
      ],
      area: { width: 20, height: 30, count: 1 },
      stack: null,
    },
  });

  const res = decide(row, entry);
  assert.equal(res.action, "keep_author");
  assert.equal(res.reason, "author_modified_tags");
  assert.equal(res.changed, true);
  assert.ok(res.next);
  assert.equal(res.next.edited, true);
  assert.deepEqual(res.next.tags_id, [1101, 1120]);
  assert.deepEqual(res.next.products, [
    { item_id: 1101, role: "main", rate: 888, count: 888 },
    { item_id: 1120, role: "byproduct", rate: 45, count: 45 },
    { item_id: 1102, role: "surplus", rate: 5.4, count: 5 },
    { item_id: 1001, role: "input", rate: -1200.2, count: -1200 },
  ]);
});

test("decide：作者清空 tags_id 而旧规则有产物 → keep_author（不恢复产物）", () => {
  const row = makeRow({
    tags_id: [],
    products: [],
  });
  const res = decide(row, makeParsedEntry());
  assert.equal(res.action, "keep_author");
  assert.equal(res.reason, "author_emptied_tags");
  assert.equal(res.changed, true);
  assert.ok(res.next);
  assert.equal(res.next.edited, true);
  assert.deepEqual(res.next.tags_id, []);
  // 只有新结果里的 surplus 和 input，不含 main
  assert.deepEqual(res.next.products, [
    { item_id: 1102, role: "surplus", rate: 5.2, count: 5 },
    { item_id: 1001, role: "input", rate: -1200.4, count: -1200 },
  ]);
});

test("decide：始终保留 u: 用户标签；edited=true 时不重算特点", () => {
  const row = makeRow({
    tag: ["heihe", "u:萌新可用"],
  });
  const res = decide(row, makeParsedEntry());
  assert.equal(res.action, "replace");
  assert.deepEqual(res.next?.tag, ["yita_yiwu", "u:萌新可用"]);

  // edited=true 但旧产物尚未带 role：不跳过，但不重算特点
  const editedOldRow = makeRow({
    edited: true,
    tag: ["xianshu", "u:自用"],
    products: [{ item_id: 1101, count: 1200 }],
  });
  const res2 = decide(editedOldRow, makeParsedEntry());
  assert.equal(res2.action, "replace");
  assert.deepEqual(res2.next?.tag, ["xianshu", "u:自用"]);
});

test("decide：混带回填为未手动改过特点的旧蓝图补上 hundai，已编辑蓝图保持原样", () => {
  const mixedEntry = makeParsedEntry({
    parsed: {
      buildings: [
        { item_id: 2104, name: "星际物流运输站", count: 1, recipe_ids: [] },
        { item_id: 2303, name: "制造台 Mk.I", count: 10, recipe_ids: [1] },
      ],
      products: [{ item_id: 1101, count: 1200 }, { item_id: 1102, count: 5 }],
      items: [
        { item_id: 1101, name: "铁块", can_build: false, role: "main", rate: 1200.4 },
        { item_id: 1102, name: "铜块", can_build: false, role: "surplus", rate: 5.2 },
        { item_id: 1001, name: "铁矿", can_build: false, role: "input", rate: -1200.4 },
      ],
      area: { width: 20, height: 30, count: 1 },
      stack: { per_item: { 2303: 1 } },
      mixed_belt: true,
    },
  });

  // 未手动改过的旧蓝图（即便之前已按新规则回填过，edited=false）→ 补上 hundai
  const uneditedRow = makeRow({
    edited: false,
    tag: ["yita_yiwu", "u:自用"],
    tags_id: [1101],
    products: [
      { item_id: 1101, role: "main", rate: 1200.4, count: 1200 },
      { item_id: 1102, role: "surplus", rate: 5.2, count: 5 },
      { item_id: 1001, role: "input", rate: -1200.4, count: -1200 },
    ],
  });
  const resUnedited = decide(uneditedRow, mixedEntry);
  assert.equal(resUnedited.action, "replace");
  assert.equal(resUnedited.changed, true);
  assert.deepEqual(resUnedited.next?.tag, ["yita_yiwu", "hundai", "u:自用"]);

  // 已手动编辑过的蓝图（edited=true 且产物带 role）→ 跳过，不补 hundai
  const editedRow = makeRow({
    edited: true,
    tag: ["yita_yiwu"],
    tags_id: [1101],
    products: [{ item_id: 1101, role: "main", rate: 1200.4, count: 1200 }],
  });
  const resEdited = decide(editedRow, mixedEntry);
  assert.equal(resEdited.action, "skip");
  assert.equal(resEdited.reason, "already_edited");
  assert.equal(resEdited.changed, false);
});

test("decide：重复执行幂等（replace 第二次 changed=false；keep_author 第二次 skip）", () => {
  const entry = makeParsedEntry();

  // replace 第一次
  const row1 = makeRow({ tags_id: [1101, 1102] });
  const first = decide(row1, entry);
  assert.equal(first.action, "replace");
  assert.equal(first.changed, true);
  assert.ok(first.next);

  // 把第一次的 next 应用回 row 再跑一次
  const afterFirst: BackfillBlueprintRow = {
    ...row1,
    purpose: first.next.purpose,
    area_width: first.next.area_width,
    area_height: first.next.area_height,
    area_count: first.next.area_count,
    tag: first.next.tag,
    tags_id: first.next.tags_id,
    buildings: first.next.buildings,
    stack: first.next.stack,
    edited: first.next.edited,
    products: first.next.products,
  };
  const second = decide(afterFirst, entry);
  assert.equal(second.action, "replace");
  assert.equal(second.reason, "matched_new_auto");
  assert.equal(second.changed, false);

  // keep_author 第一次 -> 第二次
  const authorRow = makeRow({ tags_id: [1101], products: [{ item_id: 1101, count: 500 }] });
  const authorFirst = decide(authorRow, entry);
  assert.equal(authorFirst.action, "keep_author");
  assert.ok(authorFirst.next);

  const afterAuthorFirst: BackfillBlueprintRow = {
    ...authorRow,
    ...authorFirst.next,
  };
  const authorSecond = decide(afterAuthorFirst, entry);
  assert.equal(authorSecond.action, "skip");
  assert.equal(authorSecond.reason, "already_edited");
  assert.equal(authorSecond.changed, false);
});

test("decide：旧程序读错的建筑清单整份换成新结果，再跑一次不变", () => {
  const row = makeRow({
    title: "带文字的蓝图",
    tags_id: [],
    tag: [],
    buildings: JSON.stringify([
      { item_id: 2205, name: "太阳能板", icon_path: "a", count: 1, recipe_ids: [] },
      { item_id: -6722, name: "unknown", icon_path: "unknown", count: 99, recipe_ids: [453] },
    ]),
    stack: JSON.stringify({ per_item: { 0: 99 } }),
    products: [],
  });
  const entry = makeParsedEntry({
    parsed: {
      buildings: [{ item_id: 2205, name: "太阳能板", icon_path: "a", count: 100 }],
      products: [],
      items: [],
      area: { width: 15, height: 15, count: 1 },
    },
  });
  const first = decide(row, entry);
  assert.deepEqual(JSON.parse(first.next!.buildings), [
    { item_id: 2205, name: "太阳能板", icon_path: "a", count: 100, recipe_ids: [] },
  ]);
  assert.equal(first.next!.stack, null);
  assert.equal(decide({ ...row, ...first.next! }, entry).changed, false);
});

test("decide：作者改过的蓝图只换读错的建筑清单，分类和产物保持原样", () => {
  const row = makeRow({
    edited: true,
    purpose: "mall",
    tag: ["heihe"],
    tags_id: [1101],
    area_width: 9,
    area_height: 9,
    area_count: 1,
    products: [{ item_id: 1101, role: "main", rate: 77, count: 77 }],
    buildings: JSON.stringify([{ item_id: 0, name: "unknown", icon_path: "unknown", count: 99 }]),
    stack: JSON.stringify({ per_item: { 0: 99 } }),
  });
  const entry = makeParsedEntry();
  const first = decide(row, entry);
  assert.equal(first.action, "keep_author");
  assert.equal(first.changed, true);
  const { buildings, stack: _stack, ...rest } = first.next!;
  assert.ok(!buildings.includes("unknown"));
  assert.equal(JSON.parse(buildings).length, entry.parsed!.buildings!.length);
  assert.deepEqual(rest, {
    purpose: "mall",
    area_width: 9,
    area_height: 9,
    area_count: 1,
    tag: ["heihe"],
    tags_id: [1101],
    products: [{ item_id: 1101, role: "main", rate: 77, count: 77 }],
    edited: true,
  });
  assert.equal(decide({ ...row, ...first.next! }, entry).action, "skip");
});

test("decide：已有 recipe_ids 和 stack 不覆盖；无产物蓝图重复执行幂等", () => {
  const existingBuildings = JSON.stringify([
    { item_id: 2205, name: "太阳能板", count: 100, recipe_ids: [99] },
  ]);
  const existingStack = JSON.stringify({ per_item: { 2205: 2 } });
  const row = makeRow({
    title: "太阳能发电",
    tags_id: [],
    tag: [],
    buildings: existingBuildings,
    stack: existingStack,
    products: [],
  });
  const entry = makeParsedEntry({
    parsed: {
      buildings: [{ item_id: 2205, name: "太阳能板", count: 100, recipe_ids: [] }],
      products: [],
      items: [],
      area: { width: 15, height: 15, count: 1 },
      stack: { per_item: { 2205: 1 } },
    },
  });

  const first = decide(row, entry);
  assert.equal(first.action, "replace");
  assert.equal(first.changed, true);
  assert.ok(first.next);
  assert.equal(first.next.purpose, "power");
  assert.equal(first.next.buildings, existingBuildings);
  assert.equal(first.next.stack, existingStack);
  assert.equal(first.next.edited, false);

  const afterFirst: BackfillBlueprintRow = { ...row, ...first.next };
  const second = decide(afterFirst, entry);
  assert.equal(second.action, "replace");
  assert.equal(second.changed, false);
});

test("decide：旧规则有产物但新规则全为 surplus（新 tags_id 为空）时重复执行幂等", () => {
  const row = makeRow({
    tags_id: [1102],
    products: [{ item_id: 1102, count: 5 }],
  });
  const entry = makeParsedEntry({
    parsed: {
      buildings: [{ item_id: 2315, name: "位面熔炉", count: 4, recipe_ids: [1] }],
      products: [{ item_id: 1102, count: 5 }],
      items: [{ item_id: 1102, role: "surplus", rate: 5 }],
      area: { width: 8, height: 8, count: 1 },
      stack: null,
    },
  });

  const first = decide(row, entry);
  assert.equal(first.action, "replace");
  assert.equal(first.reason, "matched_old_auto");
  assert.deepEqual(first.next?.tags_id, []);
  assert.equal(first.next?.edited, false);

  const afterFirst: BackfillBlueprintRow = { ...row, ...first.next! };
  const second = decide(afterFirst, entry);
  assert.equal(second.action, "replace");
  assert.equal(second.reason, "matched_new_auto");
  assert.equal(second.changed, false);
});

test("decide：keep_author 时作者所列主产物旧数量 <= 0（0 或负数）绝不产出 <= 0 的 rate", () => {
  // 1) 旧数量为 0，新识别为正数 -> 用新识别的正数 rate
  const rowZeroWithPos = makeRow({
    tags_id: [1101],
    products: [{ item_id: 1101, count: 0 }],
  });
  const res1 = decide(rowZeroWithPos, makeParsedEntry());
  assert.equal(res1.action, "keep_author");
  assert.deepEqual(
    res1.next?.products.find((p) => p.item_id === 1101),
    { item_id: 1101, role: "main", rate: 1200.4, count: 1200 }
  );

  // 2) 旧数量为负数（净消耗），且新识别 rate 也是负数 -> rate 必须为 null，count 为 0
  const rowNegWithNeg = makeRow({
    tags_id: [1001],
    products: [{ item_id: 1001, count: -1200 }],
  });
  const res2 = decide(rowNegWithNeg, makeParsedEntry());
  assert.equal(res2.action, "keep_author");
  assert.deepEqual(
    res2.next?.products.find((p) => p.item_id === 1001),
    { item_id: 1001, role: "main", rate: null, count: 0 }
  );

  // 3) 旧数量为负数，但新识别 rate 为正数 -> 用新识别的正数 rate
  const rowNegWithPos = makeRow({
    tags_id: [1101],
    products: [{ item_id: 1101, count: -50 }],
  });
  const res3 = decide(rowNegWithPos, makeParsedEntry());
  assert.equal(res3.action, "keep_author");
  assert.deepEqual(
    res3.next?.products.find((p) => p.item_id === 1101),
    { item_id: 1101, role: "main", rate: 1200.4, count: 1200 }
  );

  // 4) 作者列了无旧 product 行且新识别为负数的物品 -> rate 为 null，count 为 0
  const rowMissingProdWithNeg = makeRow({
    tags_id: [1001],
    products: [],
  });
  const res4 = decide(rowMissingProdWithNeg, makeParsedEntry());
  assert.equal(res4.action, "keep_author");
  assert.deepEqual(
    res4.next?.products.find((p) => p.item_id === 1001),
    { item_id: 1001, role: "main", rate: null, count: 0 }
  );
});


