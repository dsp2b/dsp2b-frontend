#!/usr/bin/env node
// 从仓库内的 itemProtoSet.json / recipeProtoSet.json 与 3D 预览工具的英文词典生成精简前端数据，
// 避免浏览器下载 243 KB 的完整原型表。
//
// 运行方式（在仓库根目录执行）：
//   node app/data/generate.mjs <dsp_blueprint_editor 仓库>/src/locales/en.json

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "../..");

const itemProtoPath = path.join(repoRoot, "app/services/itemProtoSet.json");
const recipeProtoPath = path.join(repoRoot, "app/services/recipeProtoSet.json");
if (!process.argv[2]) {
  console.error("缺少参数：预览工具的 src/locales/en.json 路径");
  process.exit(1);
}
const enPath = path.resolve(process.argv[2]);

// 预览工具词典中的已知缺陷修正
const EN_OVERRIDES = {
  推进器: "Thruster",
};

const COLS = 14;

/** 与 Go 侧 utils.NormalizeIconPath 保持一致 */
function normalizeIconPath(raw) {
  if (!raw) return "";
  return raw
    .replace(/^Icons\/ItemRecipe\//i, "icons/item_recipe/")
    .replace(/^Icons\/Signal\//i, "icons/signal/")
    .replace(/^Icons\/Tech\//i, "icons/tech/")
    .replace(/^Icons\//i, "icons/");
}

function translateEn(zhName, enDict) {
  if (Object.hasOwn(EN_OVERRIDES, zhName)) {
    return EN_OVERRIDES[zhName];
  }
  const hit = enDict[zhName];
  if (typeof hit === "string" && hit.trim() !== "") {
    return hit.trim();
  }
  return zhName;
}

const itemProtoSet = JSON.parse(fs.readFileSync(itemProtoPath, "utf8"));
const recipeProtoSet = JSON.parse(fs.readFileSync(recipeProtoPath, "utf8"));
const enDict = JSON.parse(fs.readFileSync(enPath, "utf8"));

// 1. 生成 items.json: { [id]: [zhName, enName, iconPath] }
const itemMap = new Map();
const itemsOut = {};
for (const entry of itemProtoSet.DataArray) {
  const id = Number(entry.ID);
  const zhName = String(entry.Name);
  const enName = translateEn(zhName, enDict);
  const iconPath = normalizeIconPath(String(entry.Proto?.IconPath || ""));
  itemMap.set(id, {
    id,
    zhName,
    enName,
    iconPath,
    upgrades: Array.isArray(entry.Proto?.Upgrades) ? entry.Proto.Upgrades : [],
  });
  itemsOut[String(id)] = [zhName, enName, iconPath];
}

// 2. 生成 recipe-grid.json: { thing: Cell[][], building: Cell[][] }
// 规则与 Go 侧 GetRecipePanel 一致：
// GridIndex != 0 时，row = floor(g % 1000 / 100)（1 起始），col = g % 100 - 1（0..13），
// g > 2000 进建筑页，否则进物品页。
const rawThing = new Map();
const rawBuilding = new Map();

for (const entry of recipeProtoSet.DataArray) {
  const g = Number(entry.Proto?.GridIndex || 0);
  if (g === 0) continue;

  const num = g % 1000;
  const row = Math.floor(num / 100);
  const col = (num % 100) - 1;
  if (row < 1 || col < 0 || col >= COLS) {
    throw new Error(`Invalid GridIndex ${g} for recipe ${entry.ID}`);
  }

  const results = entry.Proto?.Results;
  if (!Array.isArray(results) || results.length === 0) {
    throw new Error(`Recipe ${entry.ID} has no Results`);
  }
  const itemId = Number(results[0]);
  const item = itemMap.get(itemId);
  if (!item) {
    throw new Error(`Recipe ${entry.ID} references unknown item ${itemId}`);
  }

  const recipeIcon = normalizeIconPath(String(entry.Proto?.IconPath || ""));
  const iconPath = recipeIcon || item.iconPath;
  const zhName = String(entry.Name);
  const enName = translateEn(zhName, enDict);

  const cell = {
    recipe_id: Number(entry.ID),
    item_id: itemId,
    name_zh: zhName,
    name_en: enName,
    icon_path: iconPath,
  };
  if (item.upgrades.length > 0) {
    cell.upgrades = item.upgrades;
  }

  const target = g > 2000 ? rawBuilding : rawThing;
  if (!target.has(row)) {
    target.set(row, Array(COLS).fill(null));
  }
  target.get(row)[col] = cell;
}

function buildGrid(rowMap) {
  const maxRow = Math.max(...rowMap.keys());
  const rows = [];
  for (let r = 1; r <= maxRow; r++) {
    rows.push(rowMap.get(r) || Array(COLS).fill(null));
  }
  return rows;
}

const recipeGridOut = {
  thing: buildGrid(rawThing),
  building: buildGrid(rawBuilding),
};

const itemsOutPath = path.join(__dirname, "items.json");
const gridOutPath = path.join(__dirname, "recipe-grid.json");

fs.writeFileSync(itemsOutPath, JSON.stringify(itemsOut) + "\n", "utf8");
fs.writeFileSync(gridOutPath, JSON.stringify(recipeGridOut) + "\n", "utf8");

console.log(
  `Generated items.json (${Object.keys(itemsOut).length} items, ${fs.statSync(itemsOutPath).size} bytes)`
);
console.log(
  `Generated recipe-grid.json (thing: ${recipeGridOut.thing.length}x${COLS}, building: ${recipeGridOut.building.length}x${COLS}, ${fs.statSync(gridOutPath).size} bytes)`
);
