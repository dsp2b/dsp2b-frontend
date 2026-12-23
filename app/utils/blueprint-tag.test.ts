import test from "node:test";
import assert from "node:assert/strict";
import {
  detectSystemTags,
  isXianshu,
  isYitaYiwu,
  userTagKey,
  isValidUserTagName,
  SYSTEM_TAGS,
} from "./blueprint-tag.ts";
import { detectStackXianshu, isXianshuByStack } from "./blueprint-xianshu.ts";

// 用例里的建筑构成取自站上真实蓝图（用 dsp2b-go 的解析器跑出来的 item_id 计数），不是手编的。

test("isXianshu：标题/描述为空或 null 时不抛错", () => {
  assert.equal(isXianshu({ title: "", description: null }), false);
  assert.equal(isXianshu({ title: undefined as unknown as string, description: "" }), false);
  assert.equal(isXianshu({ title: "【仙术】无限储氢塔", description: "" }), true);
  assert.equal(isXianshu({ title: "普通蓝图", description: "参考王一之仙术矩阵系列设计" }), true);
});

test("isXianshu：否定写法不算", () => {
  assert.equal(isXianshu({ title: "7200铁片 无仙术", description: "" }), false);
  assert.equal(isXianshu({ title: "非仙术版矩阵", description: "" }), false);
  assert.equal(isXianshu({ title: "不用仙术的矿机", description: "" }), false);
  assert.equal(isXianshu({ title: "白糖", description: "无需仙术即可满速" }), false);
  // 前面有别的字隔开的不算否定
  assert.equal(isXianshu({ title: "无敌仙术矩阵", description: "" }), true);
});

test("isYitaYiwu：只有站和地基不算（地基是装饰）", () => {
  const oneMain = [{ item_id: 1101, role: "main" }];
  assert.equal(
    isYitaYiwu({ buildings: [{ item_id: 2104, count: 1 }, { item_id: 1131, count: 1 }], items: oneMain }),
    false
  );
  assert.equal(
    isYitaYiwu({ buildings: [{ item_id: 2104, count: 1 }, { item_id: 2201, count: 1 }], items: oneMain }),
    true
  );
});

test("isYitaYiwu：物流站(2103)和星际站(2104)都算站，两个行星内站也不行", () => {
  const oneMain = [{ item_id: 1101, role: "main" }];
  assert.equal(
    isYitaYiwu({ buildings: [{ item_id: 2103, count: 2 }, { item_id: 2303, count: 1 }], items: oneMain }),
    false
  );
  assert.equal(
    isYitaYiwu({ buildings: [{ item_id: 2103, count: 1 }, { item_id: 2303, count: 1 }], items: oneMain }),
    true
  );
});

test("isYitaYiwu：需要恰好 1 种主产物，副产不计为主产物，缺省 items 不判", () => {
  const buildings = [{ item_id: 2104, count: 1 }, { item_id: 2303, count: 4 }];
  // 未传 items（老调用方）→ 不判一塔一物
  assert.equal(isYitaYiwu({ buildings }), false);
  assert.equal(isYitaYiwu({ buildings, items: null }), false);
  // 0 种主产物 → false
  assert.equal(isYitaYiwu({ buildings, items: [] }), false);
  assert.equal(isYitaYiwu({ buildings, items: [{ item_id: 1001, role: "input" }] }), false);
  // 只有副产没有主产物 → false（副产不计为主产物）
  assert.equal(isYitaYiwu({ buildings, items: [{ item_id: 1120, role: "byproduct" }] }), false);
  // 恰好 1 种主产物（带副产/原料/余量）→ true
  assert.equal(
    isYitaYiwu({
      buildings,
      items: [
        { item_id: 1101, role: "main" },
        { item_id: 1120, role: "byproduct" },
        { item_id: 1102, role: "surplus" },
        { item_id: 1001, role: "input" },
      ],
    }),
    true
  );
  // 2 种主产物 → false
  assert.equal(
    isYitaYiwu({
      buildings,
      items: [
        { item_id: 1101, role: "main" },
        { item_id: 1102, role: "main" },
      ],
    }),
    false
  );
});

test("detectCategories：空建筑列表 → 无分类", () => {
  assert.deepEqual(detectSystemTags({ title: "空", description: "", buildings: [] }), []);
});

test("userTagKey：按名字规范化，同名同 key（重名合并），加 u: 前缀和系统标签隔开", () => {
  assert.equal(userTagKey("黑盒"), "u:黑盒");
  assert.equal(userTagKey("  黑盒  "), "u:黑盒");
  assert.equal(userTagKey("Newbie Friendly"), "u:newbiefriendly");
  assert.equal(userTagKey("ＡＢＣ"), "u:abc"); // NFKC 全角转半角
  assert.equal(userTagKey("xianshu"), "u:xianshu"); // 不会撞系统标签 key
  assert.notEqual(userTagKey("xianshu"), "xianshu");
  assert.equal(userTagKey(""), "");
  assert.equal(userTagKey("   "), "");
});

test("isValidUserTagName：1~20 个码点，全空白不行", () => {
  assert.equal(isValidUserTagName("黑盒"), true);
  assert.equal(isValidUserTagName("  黑盒  "), true);
  assert.equal(isValidUserTagName(""), false);
  assert.equal(isValidUserTagName("   "), false);
  assert.equal(isValidUserTagName("a".repeat(20)), true);
  assert.equal(isValidUserTagName("a".repeat(21)), false);
  // 中文按码点算，不按字节数
  assert.equal(isValidUserTagName("黑".repeat(20)), true);
  assert.equal(isValidUserTagName("黑".repeat(21)), false);
});

test("SYSTEM_TAGS：系统标签定义完整，key 和 detectSystemTags 输出一致", () => {
  assert.deepEqual(Object.keys(SYSTEM_TAGS).sort(), ["heihe", "hundai", "xianshu", "yita_yiwu"]);
  for (const [k, v] of Object.entries(SYSTEM_TAGS)) {
    assert.equal(v.key, k);
    assert.equal(v.kind, "system");
    assert.ok(v.name.length > 0);
    assert.ok(v.color.length > 0);
  }
});

test("原矿化工厂：没叫黑盒但原料进成品出中间自产 → 黑盒（看结构不看标题）", () => {
  // 真实蓝图「原矿化工厂」的建筑构成 + 配方（解析器跑出来的）
  const buildings = [
    { item_id: 2003, count: 645 }, { item_id: 2013, count: 118 }, { item_id: 2020, count: 4 }, { item_id: 2102, count: 8 }, { item_id: 2104, count: 3 }, { item_id: 2212, count: 2 }, { item_id: 2305, count: 9, recipe_ids: [10, 50, 112, 22, 6] }, { item_id: 2315, count: 50, recipe_ids: [1, 63, 4, 57, 3, 2] }
  ];
  assert.deepEqual(detectSystemTags({ title: "原矿化工厂", description: "", buildings }), ["heihe"]);
});
test("180白糖黑盒：外供重氢/有机晶体/临界光子（惯例算原料）→ 黑盒", () => {
  // 真实蓝图「180白糖黑盒-----（4x16）」的建筑构成 + 配方（解析器跑出来的）
  const buildings = [
    { item_id: 2003, count: 4326 }, { item_id: 2013, count: 482 }, { item_id: 2020, count: 35 }, { item_id: 2104, count: 4 }, { item_id: 2201, count: 1 }, { item_id: 2212, count: 8 }, { item_id: 2305, count: 82, recipe_ids: [51, 101, 36, 38, 98, 50, 28, 52, 97, 53, 106, 99, 6, 108, 26, 107, 79, 5, 30] }, { item_id: 2308, count: 4, recipe_ids: [16] }, { item_id: 2309, count: 15, recipe_ids: [23, 35, 32] }, { item_id: 2310, count: 6, recipe_ids: [104, 74] }, { item_id: 2313, count: 54 }, { item_id: 2315, count: 57, recipe_ids: [59, 37, 3, 1, 65, 60, 17, 57, 2] }, { item_id: 2901, count: 134, recipe_ids: [55, 102, 75, 18, 9, 27] }
  ];
  assert.deepEqual(detectSystemTags({ title: "180白糖黑盒-----（4x16）", description: "", buildings }), ["heihe"]);
});
test("红糖黑盒600：外供氢（惯例算原料）→ 黑盒", () => {
  // 真实蓝图「红糖黑盒600/min」的建筑构成 + 配方（解析器跑出来的）
  const buildings = [
    { item_id: 2003, count: 455 }, { item_id: 2013, count: 92 }, { item_id: 2103, count: 1 }, { item_id: 2212, count: 2 }, { item_id: 2302, count: 40, recipe_ids: [17] }, { item_id: 2901, count: 60, recipe_ids: [18] }
  ];
  // 单站 + 1 种主产物 + 封闭 → 同时是一塔一物和黑盒
  assert.deepEqual(
    detectSystemTags({
      title: "红糖黑盒600/min",
      description: "",
      buildings,
      items: [{ item_id: 6002, role: "main" }],
    }),
    ["yita_yiwu", "heihe"]
  );
});
test("多站黑盒（绿糖黑盒600/min）→ 黑盒，多站不是一塔一物", () => {
  // 真实蓝图「绿糖黑盒600/min」的建筑构成 + 配方（解析器跑出来的）
  const buildings = [
    { item_id: 2003, count: 11122 }, { item_id: 2013, count: 2366 }, { item_id: 2020, count: 17 }, { item_id: 2104, count: 7 }, { item_id: 2201, count: 108 }, { item_id: 2212, count: 9 }, { item_id: 2305, count: 425, recipe_ids: [50, 53, 51, 30, 52, 26, 28, 38, 5, 6, 97, 98, 99, 101] }, { item_id: 2309, count: 40, recipe_ids: [32] }, { item_id: 2310, count: 40, recipe_ids: [104] }, { item_id: 2315, count: 330, recipe_ids: [1, 3, 59, 57, 65, 2, 17, 60] }, { item_id: 2901, count: 120, recipe_ids: [102] }
  ];
  assert.deepEqual(detectSystemTags({ title: "绿糖黑盒600/min", description: "", buildings }), ["heihe"]);
});
test("6.5打包机（半黑盒）：外供超级磁场环/处理器半成品 → 不算黑盒", () => {
  // 真实蓝图「6.5打包机（半黑盒）」的建筑构成 + 配方（解析器跑出来的）
  const buildings = [
    { item_id: 2001, count: 19 }, { item_id: 2011, count: 13 }, { item_id: 2101, count: 3 }, { item_id: 2201, count: 1 }, { item_id: 2302, count: 3, recipe_ids: [63, 1] }, { item_id: 2303, count: 2, recipe_ids: [5, 120] }
  ];
  assert.deepEqual(detectSystemTags({ title: "6.5打包机（半黑盒）", description: "", buildings }), []);
});
test("三级增产剂5850（非黑盒）：外供钛合金/处理器 → 不算黑盒，作者说得对", () => {
  // 真实蓝图「三级增产剂5850（非黑盒）」的建筑构成 + 配方（解析器跑出来的）
  const buildings = [
    { item_id: 2003, count: 1343 }, { item_id: 2011, count: 81 }, { item_id: 2012, count: 60 }, { item_id: 2013, count: 61 }, { item_id: 2014, count: 120 }, { item_id: 2104, count: 1 }, { item_id: 2201, count: 25 }, { item_id: 2313, count: 14 }, { item_id: 2318, count: 120, recipe_ids: [106, 107, 108] }
  ];
  assert.deepEqual(
    detectSystemTags({
      title: "三级增产剂5850（非黑盒）",
      description: "",
      buildings,
      items: [{ item_id: 1143, role: "main" }],
    }),
    ["yita_yiwu"]
  );
});
test("铁块《产量25K》单配方：原料进成品出但只有 1 个配方 → 不是黑盒（一塔一物）", () => {
  // 真实蓝图「铁块       《产量25K》」的建筑构成 + 配方（解析器跑出来的）
  const buildings = [
    { item_id: 1131, count: 1 }, { item_id: 2003, count: 2063 }, { item_id: 2013, count: 336 }, { item_id: 2040, count: 26 }, { item_id: 2104, count: 1 }, { item_id: 2201, count: 25 }, { item_id: 2313, count: 7 }, { item_id: 2315, count: 168, recipe_ids: [1] }
  ];
  assert.deepEqual(
    detectSystemTags({
      title: "铁块       《产量25K》",
      description: "",
      buildings,
      items: [{ item_id: 1101, role: "main" }],
    }),
    ["yita_yiwu"]
  );
});
test("黑盒 + 仙术 + 一塔一物 + 混带 可以同时命中，顺序按 SYSTEM_TAGS", () => {
  // 单站 + 2 个配方 + 封闭 → 一塔一物 + 黑盒；标题含仙术 → 仙术；mixed_belt → 混带
  // 配方 1: 铁矿→铁块；配方 2: 铁矿→磁铁。两个都从铁矿出，中间无外供
  const tags = detectSystemTags({
    title: "仙术黑盒",
    description: "",
    buildings: [
      { item_id: 2104, count: 1 },
      { item_id: 2302, count: 10, recipe_ids: [1, 2] },
    ],
    items: [{ item_id: 1101, role: "main" }],
    mixed_belt: true,
  });
  assert.deepEqual(tags, ["xianshu", "yita_yiwu", "heihe", "hundai"]);
});

test("混带：仅当 mixed_belt 为 true 时返回 hundai", () => {
  assert.deepEqual(
    detectSystemTags({ title: "普通蓝图", description: "", buildings: [], mixed_belt: true }),
    ["hundai"]
  );
  assert.deepEqual(
    detectSystemTags({ title: "普通蓝图", description: "", buildings: [], mixed_belt: false }),
    []
  );
  assert.deepEqual(
    detectSystemTags({ title: "普通蓝图", description: "", buildings: [], mixed_belt: null }),
    []
  );
  assert.deepEqual(
    detectSystemTags({ title: "混带蓝图", description: "混带", buildings: [] }),
    []
  );
});

test("黑盒：老数据没有 recipe_ids 字段 → 视为无配方，不判黑盒（不误判）", () => {
  assert.deepEqual(
    detectSystemTags({
      title: "任意",
      description: "",
      buildings: [{ item_id: 2104, count: 1 }, { item_id: 2302, count: 10 }],
      items: [{ item_id: 1101, role: "main" }],
    }),
    ["yita_yiwu"]
  );
});

test("仙术堆叠：虾米「钛晶石」制造台叠 6 层 → 仙术（标题不含「仙术」也认）", () => {
  const stack = { per_item: {"2003": 12, "2013": 1, "2020": 1, "2040": 1, "2104": 1, "2201": 3, "2305": 6, "2313": 3} };
  assert.equal(isXianshuByStack(stack), true);
  const hits = detectStackXianshu(stack);
  assert.ok(hits.some((h) => h.item_id === 2305 && h.layers === 6)); // 制造台 Mk.III
});

test("仙术堆叠：「1170白糖 slyf」只有集装机/喷涂机叠 2（跟着带子交叉）→ 不是仙术", () => {
  const stack = { per_item: {"2001": 1, "2003": 12, "2013": 1, "2030": 1, "2040": 2, "2103": 1, "2201": 1, "2212": 1, "2305": 1, "2308": 1, "2309": 1, "2310": 1, "2313": 2, "2315": 1, "2901": 15} };
  assert.equal(isXianshuByStack(stack), false); // 研究站 15 层是科技上限内，集装机/喷涂机 2 层正常
});

test("仙术堆叠：按游戏科技上限判——研究站 15 层正常、16 层仙术；储物仓 8 正常、9 仙术", () => {
  assert.equal(isXianshuByStack({ per_item: { "2901": 15 } }), false);
  assert.equal(isXianshuByStack({ per_item: { "2901": 16 } }), true);
  assert.equal(isXianshuByStack({ per_item: { "2101": 8 } }), false);
  assert.equal(isXianshuByStack({ per_item: { "2101": 9 } }), true);
  assert.equal(isXianshuByStack({ per_item: { "2106": 8 } }), false);
  assert.equal(isXianshuByStack({ per_item: { "2020": 9 } }), true);
});

test("仙术堆叠：不可叠建筑 2 层就是仙术；传送带不参与判定", () => {
  assert.equal(isXianshuByStack({ per_item: { "2302": 2 } }), true);   // 电弧熔炉
  assert.equal(isXianshuByStack({ per_item: { "2205": 2 } }), true);   // 太阳能板
  assert.equal(isXianshuByStack({ per_item: { "2201": 2 } }), true);   // 电力感应塔
  // 喷涂机/集装机附在带子上，叠多少层都跟着带子，不判
  assert.equal(isXianshuByStack({ per_item: { "2313": 3 } }), false);
  assert.equal(isXianshuByStack({ per_item: { "2313": 4 } }), false);
  assert.equal(isXianshuByStack({ per_item: { "2040": 4 } }), false);
  // 传送带：数据上分不开仙术带和正常立体布线，不判
  assert.equal(isXianshuByStack({ belt_same_yaw_max: 10 }), false);
  assert.equal(isXianshuByStack({ per_item: { "2003": 12 } }), false);
});

test("一之哥人工判定的样本（2026-12-20）：13/14 一致，1 张已知漏判", () => {
  const cases: Array<[boolean, object, string]> = [
    // 是仙术 → 应命中
    [true,  { per_item: { "2040": 4, "2201": 3, "2315": 7 } }, "金刚石12.6K：感应塔3/位面熔炉7"],
    [true,  { per_item: { "2201": 2, "2206": 4 } },             "火电51MW：感应塔2/火力发电厂4"],
    // 不是仙术 → 不应命中
    [false, { per_item: { "2040": 2, "2313": 2, "2901": 15 } }, "1170白糖 slyf：研究站15在上限内"],
    [false, { per_item: { "2902": 15 } },                      "9000能量矩阵：研究站Mk.II 15在上限内"],
    [false, { per_item: { "2313": 3 } },                       "最终版：只有喷涂机3"],
    [false, { per_item: { "2313": 4, "2901": 14, "2902": 15 } }, "7500v1.34alpha"],
    [false, {}, "G"], [false, {}, "A-7"], [false, {}, "14400石墨烯"], [false, {}, "铁供应"],
  ];
  for (const [expect, stack, name] of cases) {
    assert.equal(isXianshuByStack(stack as never), expect, name);
  }
  // 已知漏判：「四合一堆叠」一之哥判是仙术（传送带角度），但堆叠数据里只有集装机叠 3，
  // 而集装机叠 3 在正常蓝图里也常见，去掉这个特征后这张抓不到。等找到传送带「角度」的可靠特征再补。
  assert.equal(isXianshuByStack({ per_item: { "2040": 3 } }), false);
});

test("仙术：关键词 ∪ 堆叠，老数据没有 stack 只看关键词", () => {
  assert.deepEqual(detectSystemTags({ title: "钛晶石", description: "", buildings: [], stack: { per_item: {"2201": 3, "2305": 6, "2313": 3} } }), ["xianshu"]);
  assert.deepEqual(detectSystemTags({ title: "钛晶石", description: "", buildings: [] }), []);
  assert.deepEqual(detectSystemTags({ title: "仙术矿机", description: "", buildings: [], stack: null }), ["xianshu"]);
});
