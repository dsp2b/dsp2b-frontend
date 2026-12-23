import test from "node:test";
import assert from "node:assert/strict";
import {
  buildSavePayload,
  createInitialPublishState,
  hasUnsavedChanges,
  isChanged,
  publishReducer,
  type DetectedSnapshot,
  type StoredBlueprint,
} from "./publish-state.ts";

const DETECTED_A: DetectedSnapshot = {
  purpose: "production",
  traits: ["heihe"],
  items: [
    { item_id: 1101, role: "main", rate: 120 },
    { item_id: 1120, role: "byproduct", rate: 30 },
    { item_id: 1001, role: "input", rate: -120 },
    { item_id: 1121, role: "main", rate: null },
  ],
  area: { width: 20, height: 30, count: 1 },
};

const DETECTED_B: DetectedSnapshot = {
  purpose: "mall",
  traits: ["xianshu", "yita_yiwu"],
  items: [
    { item_id: 2303, role: "main", rate: 15 },
    { item_id: 1101, role: "input", rate: -60 },
  ],
  area: { width: 40, height: 50, count: 2 },
};

const HASH_A = "a".repeat(64);
const HASH_B = "b".repeat(64);

const STORED_BP: StoredBlueprint = {
  id: "507f1f77bcf86cd799439011",
  code: "BLUEPRINT:STORED",
  title: "已存标题",
  description: "已存说明",
  purpose: "power",
  traits: ["yita_yiwu"],
  items: [
    { key: "1101:main", item_id: 1101, role: "main", rate: 60 },
    { key: "1001:input", item_id: 1001, role: "input", rate: 60 },
  ],
  pics: ["images/blueprint/11111111-1111-1111-1111-111111111111.png"],
  noLayout: false,
  layoutUrl: "/dsp2b/layout/11/507f1f77bcf86cd799439011.webp?v=1",
  collections: ["507f1f77bcf86cd799439022"],
  original: true,
  buildings: [{ item_id: 2303, count: 10 }],
  icons: { Layout: 10, Icon0: { ItemID: 1101, IconPath: "icons/iron-ingot" } },
  area: { width: 12, height: 14, count: 1 },
  updatetime: "2026-12-20T00:00:00.000Z",
};

test("新建流程：paste -> parseStarted -> parsed 自动填入且不覆盖已输入标题与说明", () => {
  let state = createInitialPublishState();
  assert.equal(state.phase, "empty");
  assert.equal(state.codeEditing, true);

  state = publishReducer(state, { type: "paste", code: "BLUEPRINT:AAA" });
  state = publishReducer(state, { type: "parseStarted", seq: 1 });
  assert.equal(state.phase, "parsing");

  // 解析期间用户先手写了标题
  state = publishReducer(state, { type: "editTitle", value: "我的自定义标题" });

  state = publishReducer(state, {
    type: "parsed",
    seq: 1,
    detected: DETECTED_A,
    codeHash: HASH_A,
    meta: { shortDesc: "蓝图自带标题", desc: "蓝图自带说明" },
  });

  assert.equal(state.phase, "ready");
  assert.equal(state.codeEditing, false);
  // 手写标题不被覆盖，未手写的说明被自动填入
  assert.equal(state.title, "我的自定义标题");
  assert.equal(state.description, "蓝图自带说明");
  assert.equal(state.purpose, "production");
  assert.deepEqual(state.traits, ["heihe"]);
  // 原料数量在表单里规整为非负数，null 保持 null（无法计算）
  assert.equal(state.items.find((i) => i.item_id === 1001)?.rate, 120);
  assert.equal(state.items.find((i) => i.item_id === 1121)?.rate, null);
  assert.equal(state.detectedFor, HASH_A);
  assert.equal(isChanged(state.detected, state), false);
});

test("过期识别结果（seq 不匹配）必须被忽略", () => {
  let state = createInitialPublishState();
  state = publishReducer(state, { type: "paste", code: "BLUEPRINT:1" });
  state = publishReducer(state, { type: "parseStarted", seq: 1 });
  state = publishReducer(state, { type: "paste", code: "BLUEPRINT:2" });
  state = publishReducer(state, { type: "parseStarted", seq: 2 });

  // 第一次的解析晚到，应忽略
  const afterStale = publishReducer(state, {
    type: "parsed",
    seq: 1,
    detected: DETECTED_A,
    codeHash: HASH_A,
  });
  assert.equal(afterStale, state);
  assert.equal(afterStale.phase, "parsing");

  // 第一次的失败晚到，也应忽略
  const afterStaleFail = publishReducer(state, {
    type: "parseFailed",
    seq: 1,
    error: "旧错误",
  });
  assert.equal(afterStaleFail, state);

  // 第二次成功到达才生效
  const afterLatest = publishReducer(state, {
    type: "parsed",
    seq: 2,
    detected: DETECTED_B,
    codeHash: HASH_B,
  });
  assert.equal(afterLatest.phase, "ready");
  assert.equal(afterLatest.purpose, "mall");
  assert.equal(afterLatest.detectedFor, HASH_B);
});

test("识别失败保留已输入代码并记录原因", () => {
  let state = createInitialPublishState();
  state = publishReducer(state, { type: "paste", code: "BAD_CODE" });
  state = publishReducer(state, { type: "parseStarted", seq: 1 });
  state = publishReducer(state, {
    type: "parseFailed",
    seq: 1,
    error: "这段代码不完整",
  });

  assert.equal(state.phase, "error");
  assert.equal(state.code, "BAD_CODE");
  assert.equal(state.parseError, "这段代码不完整");
  assert.equal(state.codeEditing, true);
});

test("isChanged 与 restoreDetected：只还原用途、特点和物品，绝不影响封面、标题和说明", () => {
  let state = createInitialPublishState();
  state = publishReducer(state, { type: "paste", code: "BLUEPRINT:AAA" });
  state = publishReducer(state, { type: "parseStarted", seq: 1 });
  state = publishReducer(state, {
    type: "parsed",
    seq: 1,
    detected: DETECTED_A,
    codeHash: HASH_A,
    meta: { shortDesc: "原标题", desc: "原说明" },
  });
  assert.equal(isChanged(state.detected, state), false);

  // 修改用途、特点、物品、标题、封面
  state = publishReducer(state, { type: "editPurpose", value: "defense" });
  state = publishReducer(state, { type: "toggleTrait", trait: "xianshu" });
  state = publishReducer(state, { type: "editTitle", value: "改过的标题" });
  state = publishReducer(state, { type: "removeLayout" });
  state = publishReducer(state, {
    type: "editPics",
    pics: ["images/blueprint/22222222-2222-2222-2222-222222222222.png"],
  });
  assert.equal(isChanged(state.detected, state), true);

  // 恢复识别结果
  state = publishReducer(state, { type: "restoreDetected" });
  assert.equal(isChanged(state.detected, state), false);
  assert.equal(state.purpose, "production");
  assert.deepEqual(state.traits, ["heihe"]);
  assert.equal(state.items.length, DETECTED_A.items.length);

  // 封面、上传图和标题不受影响
  assert.equal(state.noLayout, true);
  assert.deepEqual(state.pics, [
    "images/blueprint/22222222-2222-2222-2222-222222222222.png",
  ]);
  assert.equal(state.title, "改过的标题");
});

test("封面开关：删除封面 -> 改用布局图，删完上传图后保持作者对布局图的选择", () => {
  let state = createInitialPublishState(STORED_BP);
  assert.equal(state.noLayout, false);

  state = publishReducer(state, { type: "removeLayout" });
  assert.equal(state.noLayout, true);

  // 删掉全部上传图后，仍然保持 noLayout = true（显示图标）
  state = publishReducer(state, { type: "editPics", pics: [] });
  assert.equal(state.noLayout, true);
  assert.deepEqual(state.pics, []);

  // 点击“改用布局图”恢复
  state = publishReducer(state, { type: "useLayout" });
  assert.equal(state.noLayout, false);
});

test("编辑已有蓝图：先显示已存内容；换代码重新识别并提示；换回原代码恢复已存内容", () => {
  let state = createInitialPublishState(STORED_BP);
  assert.equal(state.isEdit, true);
  assert.equal(state.phase, "ready");
  assert.equal(state.purpose, "power");
  assert.deepEqual(state.traits, ["yita_yiwu"]);
  assert.equal(state.redetectedNotice, false);
  assert.equal(hasUnsavedChanges(state), false);

  // 换新代码并解析
  state = publishReducer(state, { type: "paste", code: "BLUEPRINT:NEW" });
  state = publishReducer(state, { type: "parseStarted", seq: 10 });
  state = publishReducer(state, {
    type: "parsed",
    seq: 10,
    detected: DETECTED_B,
    codeHash: HASH_B,
    meta: { shortDesc: "新代码自带标题", desc: "新代码自带说明" },
  });

  // 覆盖用途、特点、物品，设置提示；标题、说明、上传图、noLayout、蓝图集不变
  assert.equal(state.redetectedNotice, true);
  assert.equal(state.purpose, "mall");
  assert.deepEqual(state.traits, ["xianshu", "yita_yiwu"]);
  assert.equal(state.items.length, 2);
  assert.equal(state.title, "已存标题");
  assert.equal(state.description, "已存说明");
  assert.deepEqual(state.pics, STORED_BP.pics);
  assert.deepEqual(state.collections, STORED_BP.collections);
  assert.equal(state.noLayout, false);
  assert.equal(state.detectedFor, HASH_B);
  assert.equal(hasUnsavedChanges(state), true);

  // 换回原代码：立刻恢复已存的用途、特点、物品与布局图，并清掉提示
  state = publishReducer(state, { type: "paste", code: STORED_BP.code });
  assert.equal(state.redetectedNotice, false);
  assert.equal(state.purpose, "power");
  assert.deepEqual(state.traits, ["yita_yiwu"]);
  assert.deepEqual(state.items, STORED_BP.items);
  assert.equal(state.layoutUrl, STORED_BP.layoutUrl);
  assert.equal(state.detected, null);
  assert.equal(state.detectedFor, null);
  assert.equal(hasUnsavedChanges(state), false);
});

test("旧蓝图无物品类型：未修改物品时 buildSavePayload 省略 items，避免改写旧数据", () => {
  const legacyStored: StoredBlueprint = {
    ...STORED_BP,
    purpose: null,
    items: [
      { key: "legacy-0", item_id: 1101, role: null, rate: 60, legacyCount: 60 },
      { key: "legacy-1", item_id: 1001, role: null, rate: 30, legacyCount: -30 },
    ],
  };
  let state = createInitialPublishState(legacyStored);
  const payload = buildSavePayload(state);
  assert.equal("items" in payload, false);
  assert.equal(payload.title, legacyStored.title);
  assert.equal(payload.updatetime, legacyStored.updatetime);

  // 修改一个物品类型后，itemsDirty 为 true，payload 会带上 items
  state = publishReducer(state, {
    type: "editItemRole",
    key: "legacy-0",
    role: "main",
  });
  assert.equal(state.itemsDirty, true);
  assert.equal(hasUnsavedChanges(state), true);
});

test("saveStarted / saveFailed / saved 状态流转，失败保留全部输入", () => {
  let state = createInitialPublishState(STORED_BP);
  state = publishReducer(state, { type: "editTitle", value: "新标题" });
  state = publishReducer(state, { type: "saveStarted" });
  assert.equal(state.saving, true);

  state = publishReducer(state, {
    type: "saveFailed",
    fieldErrors: { title: "标题不合法" },
    formError: null,
  });
  assert.equal(state.saving, false);
  assert.equal(state.title, "新标题");
  assert.equal(state.fieldErrors.title, "标题不合法");
  assert.equal(hasUnsavedChanges(state), true);

  state = publishReducer(state, { type: "saveStarted" });
  state = publishReducer(state, { type: "saved" });
  assert.equal(state.saving, false);
  assert.equal(state.saved, true);
  assert.equal(hasUnsavedChanges(state), false);
});

test("物品增删改与用途取消选中，以及改回原值后 isChanged 变回 false", () => {
  let state = createInitialPublishState();
  state = publishReducer(state, { type: "paste", code: "BLUEPRINT:AAA" });
  state = publishReducer(state, { type: "parseStarted", seq: 1 });
  state = publishReducer(state, {
    type: "parsed",
    seq: 1,
    detected: DETECTED_A,
    codeHash: HASH_A,
  });

  // 取消用途（可不选）
  state = publishReducer(state, { type: "editPurpose", value: null });
  assert.equal(state.purpose, null);
  assert.equal(isChanged(state.detected, state), true);

  // 选回原用途，isChanged 变回 false
  state = publishReducer(state, { type: "editPurpose", value: "production" });
  assert.equal(isChanged(state.detected, state), false);

  // 添加物品：1101 已存在 main，自动选下一个空闲类型（byproduct）
  state = publishReducer(state, { type: "addItem", item_id: 1101, rate: 50 });
  const added = state.items[state.items.length - 1];
  assert.equal(added.item_id, 1101);
  assert.equal(added.role, "byproduct");
  assert.equal(added.rate, 50);
  assert.equal(isChanged(state.detected, state), true);

  // 指定重复 item_id + role 时忽略
  const beforeDup = state.items.length;
  state = publishReducer(state, {
    type: "addItem",
    item_id: 1101,
    role: "main",
    rate: 10,
  });
  assert.equal(state.items.length, beforeDup);

  // 修改数量为 null（无法计算）再删除
  state = publishReducer(state, {
    type: "editItemRate",
    key: added.key,
    rate: null,
  });
  assert.equal(state.items.find((i) => i.key === added.key)?.rate, null);
  state = publishReducer(state, { type: "removeItem", key: added.key });
  assert.equal(isChanged(state.detected, state), false);
});

test("混带特点：识别结果默认勾选 hundai，作者可取消勾选或重新勾选", () => {
  let state = createInitialPublishState();
  state = publishReducer(state, { type: "paste", code: "BLUEPRINT:MIXED" });
  state = publishReducer(state, { type: "parseStarted", seq: 1 });
  state = publishReducer(state, {
    type: "parsed",
    seq: 1,
    detected: {
      ...DETECTED_A,
      traits: ["hundai", "xianshu"],
    },
    codeHash: HASH_A,
  });

  assert.deepEqual(state.traits, ["xianshu", "hundai"]);
  assert.equal(isChanged(state.detected, state), false);

  // 作者取消勾选混带
  state = publishReducer(state, { type: "toggleTrait", trait: "hundai" });
  assert.deepEqual(state.traits, ["xianshu"]);
  assert.equal(isChanged(state.detected, state), true);
  assert.deepEqual(buildSavePayload(state).traits, ["xianshu"]);

  // 作者重新勾选混带
  state = publishReducer(state, { type: "toggleTrait", trait: "hundai" });
  assert.deepEqual(state.traits, ["xianshu", "hundai"]);
  assert.equal(isChanged(state.detected, state), false);
});

