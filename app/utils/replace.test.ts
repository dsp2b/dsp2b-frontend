import test from "node:test";
import assert from "node:assert/strict";
import {
  addRow,
  allowedTargets,
  canSubmit,
  completePairs,
  emptyReplaceState,
  loadStoredReplace,
  parseStoredRows,
  removeRow,
  setSource,
  setTarget,
  validateReplaceBody,
  type ReplaceItem,
  type ReplaceState,
} from "./replace.ts";

function item(overrides: Partial<ReplaceItem>): ReplaceItem {
  return {
    id: 84,
    item_id: 2001,
    name: "低速传送带",
    icon_path: "icons/item_recipe/belt-1",
    ...overrides,
  };
}

test("行状态：添加、改原来的、改替换成、删除", () => {
  let state = emptyReplaceState();
  assert.equal(canSubmit(state), false);
  assert.equal(completePairs(state).length, 0);

  state = addRow(state, "building");
  assert.equal(state.building.length, 1);
  assert.equal(state.building[0].source, undefined);

  const source = item({});
  state = setSource(state, "building", 0, source);
  assert.equal(state.building[0].source?.item_id, 2001);
  assert.equal(canSubmit(state), false, "只有原来没有替换成时不能提交");

  const target = item({ id: 89, item_id: 2002, name: "高速传送带", icon_path: "icons/item_recipe/belt-2" });
  state = setTarget(state, "building", 0, target);
  assert.equal(state.building[0].target?.item_id, 2002);
  assert.equal(canSubmit(state), true);
  assert.equal(completePairs(state).length, 1);

  const recipeSource = item({ id: 1, item_id: 1101, name: "铁块", icon_path: "icons/item_recipe/iron-plate" });
  const recipeTarget = item({ id: 3, item_id: 1104, name: "铜块", icon_path: "icons/item_recipe/copper-plate" });
  state = addRow(state, "recipe");
  state = setSource(state, "recipe", 0, recipeSource);
  state = setTarget(state, "recipe", 0, recipeTarget);
  assert.equal(completePairs(state).length, 2);

  state = removeRow(state, "building", 0);
  assert.equal(state.building.length, 0);
  assert.equal(completePairs(state).length, 1);
  assert.equal(state.recipe.length, 1);
});

test("替换成必须与原来不同", () => {
  let state = emptyReplaceState();
  state = addRow(state, "building");
  state = setSource(state, "building", 0, item({}));
  const same = setTarget(state, "building", 0, item({ name: "改个名字但同建筑" }));
  assert.equal(same, state, "同 item_id 的建筑不能替换成自己");
  assert.equal(same.building[0].target, undefined);

  state = addRow(state, "recipe");
  const recipeSource = item({ id: 1, item_id: 1101 });
  state = setSource(state, "recipe", 0, recipeSource);
  const sameRecipe = setTarget(state, "recipe", 0, item({ id: 1, item_id: 1104 }));
  assert.equal(sameRecipe, state, "同一配方 id 不能替换成自己");
});

test("建筑的可选替换目标只来自格子的 upgrades，并排除自己", () => {
  const belt = item({});
  assert.deepEqual(
    allowedTargets("building", belt).map((x) => x.item_id).sort(),
    [2002, 2003]
  );
  const tower = item({ id: 8, item_id: 2201, name: "电力感应塔", icon_path: "icons/item_recipe/tesla-coil" });
  assert.deepEqual(allowedTargets("building", tower), []);

  let state = emptyReplaceState();
  state = addRow(state, "building");
  state = setSource(state, "building", 0, belt);
  const bad = setTarget(
    state,
    "building",
    0,
    item({ id: 8, item_id: 2201, name: "电力感应塔", icon_path: "icons/item_recipe/tesla-coil" })
  );
  assert.equal(bad, state, "不在 upgrades 里的建筑不能作为替换目标");
});

test("同一组里重复的原来项被拒绝", () => {
  let state = emptyReplaceState();
  state = addRow(state, "building");
  state = addRow(state, "building");
  state = setSource(state, "building", 0, item({}));
  const dup = setSource(state, "building", 1, item({ name: "另一个对象但同建筑" }));
  assert.equal(dup, state);
  assert.equal(dup.building[1].source, undefined);

  // 配方按配方 id 去重；同一物品的不同配方不算重复
  state = addRow(state, "recipe");
  state = addRow(state, "recipe");
  state = setSource(state, "recipe", 0, item({ id: 31, item_id: 1123 }));
  const dupRecipe = setSource(state, "recipe", 1, item({ id: 31, item_id: 1123 }));
  assert.equal(dupRecipe, state);
  const otherRecipe = setSource(state, "recipe", 1, item({ id: 32, item_id: 1123 }));
  assert.notEqual(otherRecipe, state);
  assert.equal(otherRecipe.recipe[1].source?.id, 32);
});

test("建筑改原来的时清掉不再合法的替换目标", () => {
  let state = emptyReplaceState();
  state = addRow(state, "building");
  state = setSource(state, "building", 0, item({}));
  state = setTarget(state, "building", 0, item({ id: 89, item_id: 2002 }));
  const tower = item({ id: 8, item_id: 2201, name: "电力感应塔", icon_path: "icons/item_recipe/tesla-coil" });
  state = setSource(state, "building", 0, tower);
  assert.equal(state.building[0].source?.item_id, 2201);
  assert.equal(state.building[0].target, undefined);
});

test("安全读取 localStorage：旧格式、损坏 JSON、重复项", () => {
  assert.deepEqual(parseStoredRows(null, "building"), []);
  assert.deepEqual(parseStoredRows("{broken", "building"), []);
  assert.deepEqual(parseStoredRows('{"a":1}', "recipe"), []);
  assert.deepEqual(parseStoredRows("[1,2,3]", "recipe"), []);

  const old = JSON.stringify([
    {
      source: { item_id: 2001, name: "低速传送带", icon_path: "icons/item_recipe/belt-1", upgrades: [2001, 2002, 2003] },
      target: { id: 89, item_id: 2002, name: "高速传送带", icon_path: "icons/item_recipe/belt-2", upgrades: [2001, 2002, 2003] },
    },
    {
      source: { item_id: 2001, name: "重复的低速传送带", icon_path: "icons/item_recipe/belt-1" },
    },
  ]);
  const rows = parseStoredRows(old, "building");
  assert.equal(rows.length, 1, "重复的原来项只保留第一行");
  assert.equal(rows[0].source?.item_id, 2001);
  assert.ok(rows[0].source?.id, "缺少 id 的旧数据也要能补出配方 id");
  assert.deepEqual(rows[0].source?.upgrades, [2001, 2002, 2003]);
  assert.equal(rows[0].target?.item_id, 2002);

  const oldRecipe = JSON.stringify([
    {
      source: { id: 31, item_id: 1123, name: "石墨烯", icon_path: "icons/item_recipe/graphene" },
      target: { id: 32, item_id: 1123, name: "石墨烯（高效）", icon_path: "icons/item_recipe/graphene-lv2" },
    },
  ]);
  const recipeRows = parseStoredRows(oldRecipe, "recipe");
  assert.equal(recipeRows.length, 1);
  assert.equal(recipeRows[0].source?.id, 31);
  assert.equal(recipeRows[0].target?.id, 32);

  const store = new Map<string, string>([
    ["replace_building", old],
    ["replace_recipe", "{bad"],
  ]);
  const storage = {
    getItem: (key: string) => store.get(key) ?? null,
  };
  const loaded = loadStoredReplace(storage as unknown as Storage);
  assert.equal(loaded.building.length, 1);
  assert.deepEqual(loaded.recipe, []);

  const throwing = {
    getItem: () => {
      throw new Error("blocked");
    },
  };
  assert.deepEqual(loadStoredReplace(throwing as unknown as Storage), emptyReplaceState());
});

function row(source: unknown, target?: unknown) {
  return target === undefined ? { source } : { source, target };
}

const validItem = { id: 84, item_id: 2001, name: "低速传送带", icon_path: "icons/item_recipe/belt-1" };
const validTarget = { id: 89, item_id: 2002, name: "高速传送带", icon_path: "icons/item_recipe/belt-2" };

test("请求体校验：数组、正整数、每类最多 50 行、至少一组完整替换", () => {
  assert.equal(validateReplaceBody(null).ok, false);
  assert.equal(validateReplaceBody({ building: [], recipe: [] }).ok, false);
  assert.equal(validateReplaceBody({ building: [row(validItem, validTarget)] }).ok, false);
  assert.equal(validateReplaceBody({ building: {}, recipe: [] }).ok, false);

  const onlySource = validateReplaceBody({
    building: [row(validItem)],
    recipe: [],
  });
  assert.equal(onlySource.ok, false, "没有完整的一组时不能提交");

  const complete = validateReplaceBody({
    building: [row(validItem, validTarget), row({ ...validItem, item_id: 2301, id: 48 })],
    recipe: [],
  });
  assert.equal(complete.ok, true, "允许同时存在未选完的行，只要至少有一组完整替换");

  const tooMany = Array.from({ length: 51 }, (_, i) =>
    row({ ...validItem, id: 1000 + i, item_id: 2000 + i }, { ...validTarget, id: 2000 + i, item_id: 3000 + i })
  );
  assert.equal(validateReplaceBody({ building: tooMany, recipe: [] }).ok, false);

  const fifty = tooMany.slice(0, 50);
  assert.equal(validateReplaceBody({ building: fifty, recipe: [] }).ok, true);

  for (const bad of [
    { ...validItem, id: 0 },
    { ...validItem, id: -1 },
    { ...validItem, id: 1.5 },
    { ...validItem, item_id: "2001" },
    { ...validItem, item_id: Number.NaN },
  ]) {
    assert.equal(
      validateReplaceBody({ building: [row(bad, validTarget)], recipe: [] }).ok,
      false,
      JSON.stringify(bad)
    );
  }
  assert.equal(
    validateReplaceBody({ building: [row(validItem, { ...validTarget, id: -2 })], recipe: [] }).ok,
    false
  );
  assert.equal(
    validateReplaceBody({ building: [row(validItem, { ...validTarget, item_id: 0 })], recipe: [] }).ok,
    false
  );
});

test("请求体校验：原建筑按 item_id、配方按 id 判断替换成不同", () => {
  assert.equal(
    validateReplaceBody({
      building: [row(validItem, { ...validTarget, id: 999, item_id: 2001 })],
      recipe: [],
    }).ok,
    false
  );
  assert.equal(
    validateReplaceBody({
      building: [row(validItem, { ...validTarget, id: 84, item_id: 2002 })],
      recipe: [],
    }).ok,
    true,
    "建筑只看 item_id，其他 id 不同无关",
  );
  assert.equal(
    validateReplaceBody({
      building: [],
      recipe: [
        row(
          { id: 1, item_id: 1101, name: "铁块", icon_path: "a" },
          { id: 1, item_id: 1104, name: "铜块", icon_path: "b" }
        ),
      ],
    }).ok,
    false
  );
  assert.equal(
    validateReplaceBody({
      building: [],
      recipe: [
        row(
          { id: 1, item_id: 1101, name: "铁块", icon_path: "a" },
          { id: 3, item_id: 1101, name: "同物品不同配方", icon_path: "a" }
        ),
      ],
    }).ok,
    true
  );
});

test("请求体校验：接受目标为空的行，拒绝有目标却没有原来的行和非法来源", () => {
  const nullTarget = validateReplaceBody({
    building: [{ source: validItem, target: null }, row(validItem, validTarget)],
    recipe: [],
  });
  assert.equal(nullTarget.ok, true);

  assert.equal(
    validateReplaceBody({
      building: [{ target: validTarget }, row(validItem, validTarget)],
      recipe: [],
    }).ok,
    false
  );
  assert.equal(
    validateReplaceBody({
      building: [{ source: null, target: validTarget }],
      recipe: [],
    }).ok,
    false
  );
});
