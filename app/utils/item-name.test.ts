import assert from "node:assert/strict";
import test from "node:test";
// @ts-expect-error -- node 原生跑 TS 需要 with { type: "json" }
import itemsData from "../data/items.json" with { type: "json" };
// @ts-expect-error -- 同上
import recipeGridData from "../data/recipe-grid.json" with { type: "json" };
import { itemIconPath, itemName, searchItems } from "./item-name.ts";

test("itemName returns localized name and falls back for unknown id", () => {
  assert.equal(itemName(1101, "zh-CN"), "铁块");
  assert.equal(itemName(1101, "zh"), "铁块");
  assert.equal(itemName(1101, "en"), "Iron Ingot");
  assert.equal(itemName(1101, "en-US"), "Iron Ingot");

  // 推进器（物品名 推进器2 / 配方名 推进器）已知缺陷修正：不能是 " - Thruster"
  assert.equal(itemName(1405, "zh-CN"), "推进器2");
  assert.equal(itemName(1405, "en"), "Thruster");

  // 缺失英文译名回退中文（沙土 1099）
  assert.equal(itemName(1099, "en"), "沙土");

  // 未知物品
  assert.equal(itemName(999999, "zh-CN"), "未知物品");
  assert.equal(itemName(999999, "en"), "Unknown item");
});

test("itemIconPath returns normalized path for known items and undefined for unknown", () => {
  assert.equal(itemIconPath(1101), "icons/item_recipe/iron-plate");
  assert.equal(itemIconPath(999999), undefined);
});

test("every item in recipe grids has an English name without leading/trailing spaces or dashes", () => {
  const items = itemsData as unknown as Record<string, [string, string, string]>;
  const grids = recipeGridData as {
    thing: ({ recipe_id: number; item_id: number; name_zh: string; name_en: string; icon_path: string } | null)[][];
    building: ({ recipe_id: number; item_id: number; name_zh: string; name_en: string; icon_path: string } | null)[][];
  };

  const checkedIds = new Set<number>();
  for (const grid of [grids.thing, grids.building]) {
    for (const row of grid) {
      for (const cell of row) {
        if (!cell) continue;
        checkedIds.add(cell.item_id);
        const entry = items[String(cell.item_id)];
        assert.ok(entry, `grid item ${cell.item_id} missing from items.json`);
        const [zh, en] = entry;
        assert.ok(en.length > 0, `item ${cell.item_id} (${zh}) missing English name`);
        assert.ok(
          !/[\u4e00-\u9fff]/.test(en),
          `grid item ${cell.item_id} (${zh}) English name still contains CJK: "${en}"`
        );
        assert.ok(
          !/^[\s-]|[\s-]$/.test(en),
          `item ${cell.item_id} English name has leading/trailing space or dash: "${en}"`
        );
        assert.ok(
          !/^[\s-]|[\s-]$/.test(cell.name_en),
          `recipe ${cell.recipe_id} English name has leading/trailing space or dash: "${cell.name_en}"`
        );
      }
    }
  }
  assert.ok(checkedIds.size > 100, "expected > 100 unique items across grids");

  // 全部 items.json 中的名称也不应有首尾空格或短横线
  for (const [id, [zh, en]] of Object.entries(items)) {
    assert.ok(!/^[\s-]|[\s-]$/.test(zh), `item ${id} zh name invalid: "${zh}"`);
    assert.ok(!/^[\s-]|[\s-]$/.test(en), `item ${id} en name invalid: "${en}"`);
  }
});

test("searchItems matches Chinese and English in either locale, ranks exact > prefix > contains, unique, max 8", () => {
  // 空查询
  assert.deepEqual(searchItems("", "zh-CN"), []);
  assert.deepEqual(searchItems("   ", "en"), []);

  // 英文界面搜中文名
  const zhInEn = searchItems("铁块", "en");
  assert.equal(zhInEn[0], 1101);

  // 中文界面搜英文名（大小写不敏感）
  const enInZh = searchItems("iron ingot", "zh-CN");
  assert.equal(enInZh[0], 1101);
  assert.deepEqual(searchItems("IRON INGOT", "en"), enInZh);

  // 精确 > 前缀 > 包含
  // "氢" 精确匹配 氢(1120)，前缀匹配 氢燃料棒(1801)，包含匹配 重氢(1121) 等
  const hydro = searchItems("氢", "zh-CN");
  assert.equal(hydro[0], 1120);
  const idxFuel = hydro.indexOf(1801);
  const idxDeut = hydro.indexOf(1121);
  assert.ok(idxFuel > 0, "expected 氢燃料棒 in results");
  if (idxDeut !== -1) {
    assert.ok(idxFuel < idxDeut, "prefix match should rank before contains match");
  }

  // 英文精确 > 前缀 > 包含: "Thruster" (1405) vs "Reinforced Thruster" (1406)
  const thruster = searchItems("thruster", "en");
  assert.equal(thruster[0], 1405);
  assert.ok(thruster.includes(1406), "expected Reinforced Thruster in contains results");

  // 去重且最多 8 条
  const many = searchItems("a", "en");
  assert.equal(many.length, 8);
  assert.equal(new Set(many).size, many.length);
});
