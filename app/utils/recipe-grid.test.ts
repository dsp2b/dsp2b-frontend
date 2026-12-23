import assert from "node:assert/strict";
import test from "node:test";
import {
  RECIPE_GRID_COLS,
  cellsOf,
  firstCell,
  getGrid,
  moveInGrid,
  recipeCellName,
} from "./recipe-grid.ts";

const sampleGrid = [
  [null, "A", null, null, "B", null],
  ["C", null, null, "D", null, null],
  [null, "E", null, null, null, "F"],
];

test("getGrid returns 14-column grids for thing and building tabs", () => {
  const thing = getGrid("thing");
  const building = getGrid("building");
  assert.ok(thing.length > 0);
  assert.ok(building.length > 0);
  for (const row of [...thing, ...building]) {
    assert.equal(row.length, RECIPE_GRID_COLS);
  }
});

test("firstCell returns first non-null position in row-major order", () => {
  assert.deepEqual(firstCell(sampleGrid), { row: 0, col: 1 });
  assert.equal(firstCell([[null, null]]), null);
});

test("moveInGrid skips empty cells and stays inside boundaries", () => {
  // 向右跳过空格：A(0,1) -> B(0,4)
  assert.deepEqual(moveInGrid(sampleGrid, { row: 0, col: 1 }, "ArrowRight"), {
    row: 0,
    col: 4,
  });
  // 右侧无格子时停在原地：B(0,4) -> B(0,4)
  assert.deepEqual(moveInGrid(sampleGrid, { row: 0, col: 4 }, "ArrowRight"), {
    row: 0,
    col: 4,
  });
  // 向左跳过空格：B(0,4) -> A(0,1)
  assert.deepEqual(moveInGrid(sampleGrid, { row: 0, col: 4 }, "ArrowLeft"), {
    row: 0,
    col: 1,
  });
  // 左侧无格子时停在原地：A(0,1) -> A(0,1)
  assert.deepEqual(moveInGrid(sampleGrid, { row: 0, col: 1 }, "ArrowLeft"), {
    row: 0,
    col: 1,
  });
  // 向下跳过空格：A(0,1) -> E(2,1)
  assert.deepEqual(moveInGrid(sampleGrid, { row: 0, col: 1 }, "ArrowDown"), {
    row: 2,
    col: 1,
  });
  // 向上跳过空格：E(2,1) -> A(0,1)
  assert.deepEqual(moveInGrid(sampleGrid, { row: 2, col: 1 }, "ArrowUp"), {
    row: 0,
    col: 1,
  });
  // 向上/向下没有非空格子时停在原地：D(1,3)
  assert.deepEqual(moveInGrid(sampleGrid, { row: 1, col: 3 }, "ArrowUp"), {
    row: 1,
    col: 3,
  });
  assert.deepEqual(moveInGrid(sampleGrid, { row: 1, col: 3 }, "ArrowDown"), {
    row: 1,
    col: 3,
  });
});

test("moveInGrid supports Home and End within the current row", () => {
  assert.deepEqual(moveInGrid(sampleGrid, { row: 0, col: 4 }, "Home"), {
    row: 0,
    col: 1,
  });
  assert.deepEqual(moveInGrid(sampleGrid, { row: 0, col: 1 }, "End"), {
    row: 0,
    col: 4,
  });
  assert.deepEqual(moveInGrid(sampleGrid, { row: 2, col: 5 }, "Home"), {
    row: 2,
    col: 1,
  });
  assert.deepEqual(moveInGrid(sampleGrid, { row: 2, col: 1 }, "End"), {
    row: 2,
    col: 5,
  });
});

test("cellsOf returns all cells for multi-recipe items and filters by tab", () => {
  // 碳纳米管 (1124) 和 石墨烯 (1123) 在物品面板都有 2 个配方格
  const cnt = cellsOf(1124);
  assert.equal(cnt.length, 2);
  assert.ok(cnt.every((c) => c.tab === "thing"));
  assert.notEqual(cnt[0].recipe_id, cnt[1].recipe_id);

  // 按页签过滤
  assert.equal(cellsOf(1124, "thing").length, 2);
  assert.equal(cellsOf(1124, "building").length, 0);

  // 单配方物品（铁块 1101）
  assert.equal(cellsOf(1101).length, 1);

  // 不在面板中的物品
  assert.deepEqual(cellsOf(999999), []);
});

test("recipeCellName respects locale", () => {
  const thing = getGrid("thing");
  const ironCell = thing[0][0];
  assert.ok(ironCell);
  assert.equal(recipeCellName(ironCell, "zh-CN"), "铁块");
  assert.equal(recipeCellName(ironCell, "en"), "Iron Ingot");

  // 配方 20（推进器）在 en.json 中原为 " - Thruster"，应修正为 "Thruster"
  const thrusterLoc = cellsOf(1405, "thing")[0];
  assert.ok(thrusterLoc);
  const thrusterCell = thing[thrusterLoc.row][thrusterLoc.col];
  assert.ok(thrusterCell);
  assert.equal(recipeCellName(thrusterCell, "zh-CN"), "推进器");
  assert.equal(recipeCellName(thrusterCell, "en"), "Thruster");
});
