// @ts-expect-error -- node 原生跑 TS 需要 with { type: "json" }，vite 构建不需要；两边兼容用断言
import recipeGridRaw from "../data/recipe-grid.json" with { type: "json" };
import { isZhLocale } from "./item-name.ts";

export interface RecipeGridCell {
  recipe_id: number;
  item_id: number;
  name_zh: string;
  name_en: string;
  icon_path: string;
  upgrades?: number[];
}

export type RecipeGridTab = "thing" | "building";
export type GridPos = { row: number; col: number };
export type GridDirection =
  | "ArrowUp"
  | "ArrowDown"
  | "ArrowLeft"
  | "ArrowRight"
  | "Home"
  | "End";

export interface CellLocation {
  tab: RecipeGridTab;
  row: number;
  col: number;
  recipe_id: number;
}

export const RECIPE_GRID_COLS = 14;

type GridData = {
  thing: (RecipeGridCell | null)[][];
  building: (RecipeGridCell | null)[][];
};

const GRIDS = recipeGridRaw as GridData;

// 预建 item_id -> 格子位置索引，方便同一物品多格高亮查询
const ITEM_CELLS = new Map<number, CellLocation[]>();
for (const tab of ["thing", "building"] as const) {
  const grid = GRIDS[tab];
  for (let row = 0; row < grid.length; row++) {
    for (let col = 0; col < grid[row].length; col++) {
      const cell = grid[row][col];
      if (!cell) continue;
      let list = ITEM_CELLS.get(cell.item_id);
      if (!list) {
        list = [];
        ITEM_CELLS.set(cell.item_id, list);
      }
      list.push({ tab, row, col, recipe_id: cell.recipe_id });
    }
  }
}

export function getGrid(tab: RecipeGridTab): (RecipeGridCell | null)[][] {
  return GRIDS[tab];
}

export function recipeCellName(cell: RecipeGridCell, locale: string): string {
  return isZhLocale(locale) ? cell.name_zh : cell.name_en;
}

export function firstCell(
  grid: readonly (readonly (unknown | null)[])[]
): GridPos | null {
  for (let row = 0; row < grid.length; row++) {
    for (let col = 0; col < grid[row].length; col++) {
      if (grid[row][col] != null) {
        return { row, col };
      }
    }
  }
  return null;
}

/**
 * 在含空格子的 14 列网格中做纯函数键盘移动：
 * 方向键跳过空格且不越界；Home/End 跳到当前行首/尾非空格。
 */
export function moveInGrid(
  grid: readonly (readonly (unknown | null)[])[],
  pos: GridPos,
  key: GridDirection
): GridPos {
  const rows = grid.length;
  if (rows === 0 || pos.row < 0 || pos.row >= rows) return pos;
  const currentRow = grid[pos.row];
  const cols = currentRow.length;

  switch (key) {
    case "ArrowRight": {
      for (let c = pos.col + 1; c < cols; c++) {
        if (currentRow[c] != null) return { row: pos.row, col: c };
      }
      return pos;
    }
    case "ArrowLeft": {
      for (let c = pos.col - 1; c >= 0; c--) {
        if (currentRow[c] != null) return { row: pos.row, col: c };
      }
      return pos;
    }
    case "ArrowDown": {
      for (let r = pos.row + 1; r < rows; r++) {
        if (grid[r]?.[pos.col] != null) return { row: r, col: pos.col };
      }
      return pos;
    }
    case "ArrowUp": {
      for (let r = pos.row - 1; r >= 0; r--) {
        if (grid[r]?.[pos.col] != null) return { row: r, col: pos.col };
      }
      return pos;
    }
    case "Home": {
      for (let c = 0; c < cols; c++) {
        if (currentRow[c] != null) return { row: pos.row, col: c };
      }
      return pos;
    }
    case "End": {
      for (let c = cols - 1; c >= 0; c--) {
        if (currentRow[c] != null) return { row: pos.row, col: c };
      }
      return pos;
    }
  }
}

/** 返回指定物品在合成面板中的所有格子位置（同一物品可能有多个配方格） */
export function cellsOf(itemId: number, tab?: RecipeGridTab): CellLocation[] {
  const all = ITEM_CELLS.get(itemId);
  if (!all) return [];
  if (!tab) return all.slice();
  return all.filter((c) => c.tab === tab);
}
