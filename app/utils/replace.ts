import { getGrid, type RecipeGridCell } from "./recipe-grid.ts";

export type ReplaceGroup = "building" | "recipe";

export interface ReplaceItem {
  id: number; // 配方 id：Go 用 source.id / target.id 匹配配方
  item_id: number; // 物品/建筑 id：Go 用 item_id 匹配建筑
  name: string;
  icon_path: string;
  upgrades?: number[];
}

export interface ReplaceRow {
  source?: ReplaceItem;
  target?: ReplaceItem;
}

export interface ReplaceState {
  building: ReplaceRow[];
  recipe: ReplaceRow[];
}

export interface CompletePair {
  group: ReplaceGroup;
  index: number;
  source: ReplaceItem;
  target: ReplaceItem;
}

export const MAX_REPLACE_ROWS = 50;
export const REPLACE_STORAGE_KEYS = {
  building: "replace_building",
  recipe: "replace_recipe",
} as const;

export function emptyReplaceState(): ReplaceState {
  return { building: [], recipe: [] };
}

function isPositiveInt(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value > 0;
}

// 建筑本身也有制造配方，配方要在两页里找
function gridFor(group: ReplaceGroup) {
  return group === "building"
    ? getGrid("building")
    : [...getGrid("thing"), ...getGrid("building")];
}

function findCellByRecipeId(
  grid: (RecipeGridCell | null)[][],
  recipeId: number
): RecipeGridCell | undefined {
  for (const row of grid) {
    for (const cell of row) {
      if (cell?.recipe_id === recipeId) return cell;
    }
  }
  return undefined;
}

function cellsByItemId(
  grid: (RecipeGridCell | null)[][],
  itemId: number
): RecipeGridCell[] {
  const result: RecipeGridCell[] = [];
  for (const row of grid) {
    for (const cell of row) {
      if (cell?.item_id === itemId) result.push(cell);
    }
  }
  return result;
}

export function itemFromGridCell(cell: RecipeGridCell): ReplaceItem {
  const item: ReplaceItem = {
    id: cell.recipe_id,
    item_id: cell.item_id,
    name: cell.name_zh,
    icon_path: cell.icon_path,
  };
  if (cell.upgrades && cell.upgrades.length > 0) {
    item.upgrades = cell.upgrades;
  }
  return item;
}

export function itemFromSelection(selection: {
  recipe_id: number;
  item_id: number;
  name?: string;
  icon_path: string;
  upgrades?: number[];
}): ReplaceItem {
  const item: ReplaceItem = {
    id: selection.recipe_id,
    item_id: selection.item_id,
    name: selection.name ?? "",
    icon_path: selection.icon_path,
  };
  if (selection.upgrades && selection.upgrades.length > 0) {
    item.upgrades = selection.upgrades;
  }
  return item;
}

function sourceKey(group: ReplaceGroup, item: ReplaceItem): number {
  return group === "building" ? item.item_id : item.id;
}

export function allowedTargets(
  group: ReplaceGroup,
  source: ReplaceItem
): ReplaceItem[] {
  if (group === "building") {
    // 以合成面板格子的 upgrades 为准；localStorage 里的旧对象可能缺这一项
    const grid = gridFor("building");
    const cell =
      findCellByRecipeId(grid, source.id) ??
      cellsByItemId(grid, source.item_id)[0];
    const upgrades = cell ? cell.upgrades ?? [] : source.upgrades ?? [];
    if (upgrades.length === 0) return [];
    const seen = new Set<number>();
    const result: ReplaceItem[] = [];
    for (const row of gridFor("building")) {
      for (const cell of row) {
        if (!cell) continue;
        if (cell.item_id === source.item_id) continue;
        if (!upgrades.includes(cell.item_id)) continue;
        if (seen.has(cell.item_id)) continue;
        seen.add(cell.item_id);
        result.push(itemFromGridCell(cell));
      }
    }
    return result;
  }
  const result: ReplaceItem[] = [];
  for (const row of gridFor("recipe")) {
    for (const cell of row) {
      if (!cell) continue;
      if (cell.recipe_id === source.id) continue;
      result.push(itemFromGridCell(cell));
    }
  }
  return result;
}

function validTarget(
  group: ReplaceGroup,
  source: ReplaceItem,
  target: ReplaceItem
): boolean {
  if (!isPositiveInt(target.id) || !isPositiveInt(target.item_id)) return false;
  if (sourceKey(group, source) === sourceKey(group, target)) return false;
  if (group === "building") {
    return allowedTargets("building", source).some(
      (item) => item.item_id === target.item_id
    );
  }
  return true;
}

function updateGroup(
  state: ReplaceState,
  group: ReplaceGroup,
  rows: ReplaceRow[]
): ReplaceState {
  return { ...state, [group]: rows };
}

export function addRow(state: ReplaceState, group: ReplaceGroup): ReplaceState {
  const rows = state[group];
  if (rows.length >= MAX_REPLACE_ROWS) return state;
  return updateGroup(state, group, [...rows, {}]);
}

export function setSource(
  state: ReplaceState,
  group: ReplaceGroup,
  index: number,
  item: ReplaceItem
): ReplaceState {
  const rows = state[group];
  if (index < 0 || index >= rows.length) return state;
  if (!isPositiveInt(item.id) || !isPositiveInt(item.item_id)) return state;
  const key = sourceKey(group, item);
  if (rows.some((row, i) => i !== index && row.source && sourceKey(group, row.source) === key)) {
    return state;
  }
  const current = rows[index];
  const nextTarget =
    current.target && validTarget(group, item, current.target)
      ? current.target
      : undefined;
  const nextRow: ReplaceRow = nextTarget
    ? { source: item, target: nextTarget }
    : { source: item };
  const nextRows = rows.map((row, i) => (i === index ? nextRow : row));
  return updateGroup(state, group, nextRows);
}

export function setTarget(
  state: ReplaceState,
  group: ReplaceGroup,
  index: number,
  item: ReplaceItem
): ReplaceState {
  const rows = state[group];
  if (index < 0 || index >= rows.length) return state;
  const current = rows[index];
  if (!current.source) return state;
  if (!validTarget(group, current.source, item)) return state;
  const nextRows = rows.map((row, i) =>
    i === index ? { source: current.source, target: item } : row
  );
  return updateGroup(state, group, nextRows);
}

export function removeRow(
  state: ReplaceState,
  group: ReplaceGroup,
  index: number
): ReplaceState {
  const rows = state[group];
  if (index < 0 || index >= rows.length) return state;
  return updateGroup(
    state,
    group,
    rows.filter((_, i) => i !== index)
  );
}

export function completePairs(state: ReplaceState): CompletePair[] {
  const result: CompletePair[] = [];
  for (const group of ["building", "recipe"] as const) {
    state[group].forEach((row, index) => {
      if (row.source && row.target) {
        result.push({ group, index, source: row.source, target: row.target });
      }
    });
  }
  return result;
}

export function canSubmit(state: ReplaceState): boolean {
  return completePairs(state).length > 0;
}

function normalizeStoredItem(
  raw: unknown,
  group: ReplaceGroup
): ReplaceItem | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  if (!isPositiveInt(value.item_id)) return null;
  const itemId = value.item_id;
  const rawId = isPositiveInt(value.id) ? value.id : undefined;
  const grid = gridFor(group);

  let cell = rawId ? findCellByRecipeId(grid, rawId) : undefined;
  if (cell && cell.item_id !== itemId) cell = undefined;
  if (!cell) {
    const cells = cellsByItemId(grid, itemId);
    const iconPath = typeof value.icon_path === "string" ? value.icon_path : "";
    const name = typeof value.name === "string" ? value.name : "";
    cell =
      (iconPath ? cells.find((c) => c.icon_path === iconPath) : undefined) ??
      (name
        ? cells.find((c) => c.name_zh === name || c.name_en === name)
        : undefined) ??
      cells[0];
  }

  if (cell) {
    const item = itemFromGridCell(cell);
    if (rawId) item.id = rawId;
    return item;
  }
  if (!rawId) return null;

  const item: ReplaceItem = {
    id: rawId,
    item_id: itemId,
    name: typeof value.name === "string" ? value.name : "",
    icon_path: typeof value.icon_path === "string" ? value.icon_path : "",
  };
  if (
    Array.isArray(value.upgrades) &&
    value.upgrades.every((id) => isPositiveInt(id))
  ) {
    item.upgrades = value.upgrades as number[];
  }
  return item;
}

export function parseStoredRows(
  raw: string | null | undefined,
  group: ReplaceGroup
): ReplaceRow[] {
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const rows: ReplaceRow[] = [];
  const seen = new Set<number>();
  for (const entry of parsed) {
    if (rows.length >= MAX_REPLACE_ROWS) break;
    if (!entry || typeof entry !== "object") continue;
    const record = entry as Record<string, unknown>;
    const source = normalizeStoredItem(record.source, group);
    if (!source) continue;
    const key = sourceKey(group, source);
    if (seen.has(key)) continue;
    seen.add(key);
    const target = record.target
      ? normalizeStoredItem(record.target, group)
      : null;
    if (target && validTarget(group, source, target)) {
      rows.push({ source, target });
    } else {
      rows.push({ source });
    }
  }
  return rows;
}

function getDefaultStorage(): Storage | null {
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null;
  }
}

export function loadStoredReplace(storage?: Storage | null): ReplaceState {
  const store = storage === undefined ? getDefaultStorage() : storage;
  if (!store) return emptyReplaceState();
  const result = emptyReplaceState();
  for (const group of ["building", "recipe"] as const) {
    try {
      result[group] = parseStoredRows(
        store.getItem(REPLACE_STORAGE_KEYS[group]),
        group
      );
    } catch {
      result[group] = [];
    }
  }
  return result;
}

export function saveStoredReplace(
  state: ReplaceState,
  storage?: Storage | null
): void {
  const store = storage === undefined ? getDefaultStorage() : storage;
  if (!store) return;
  for (const group of ["building", "recipe"] as const) {
    try {
      store.setItem(REPLACE_STORAGE_KEYS[group], JSON.stringify(state[group]));
    } catch {
      // 存储不可用或被占满时忽略，本次会话里的选择仍然有效
    }
  }
}

export type ReplaceValidationError =
  | "invalid_body"
  | "too_many_rows"
  | "invalid_item"
  | "target_same"
  | "no_complete_pair";

export type ReplaceValidationResult =
  | { ok: true; building: ReplaceRow[]; recipe: ReplaceRow[] }
  | { ok: false; error: ReplaceValidationError };

function validBodyItem(raw: unknown): raw is ReplaceItem {
  if (!raw || typeof raw !== "object") return false;
  const value = raw as Record<string, unknown>;
  return isPositiveInt(value.id) && isPositiveInt(value.item_id);
}

export function validateReplaceBody(input: unknown): ReplaceValidationResult {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, error: "invalid_body" };
  }
  const body = input as Record<string, unknown>;
  if (!Array.isArray(body.building) || !Array.isArray(body.recipe)) {
    return { ok: false, error: "invalid_body" };
  }
  if (
    body.building.length > MAX_REPLACE_ROWS ||
    body.recipe.length > MAX_REPLACE_ROWS
  ) {
    return { ok: false, error: "too_many_rows" };
  }
  let complete = 0;
  const result: { building: ReplaceRow[]; recipe: ReplaceRow[] } = {
    building: [],
    recipe: [],
  };
  for (const group of ["building", "recipe"] as const) {
    for (const entry of body[group] as unknown[]) {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
        return { ok: false, error: "invalid_body" };
      }
      const row = entry as Record<string, unknown>;
      if (!validBodyItem(row.source)) {
        return { ok: false, error: "invalid_item" };
      }
      const source = row.source;
      let target: ReplaceItem | undefined;
      if (row.target !== undefined && row.target !== null) {
        if (!validBodyItem(row.target)) {
          return { ok: false, error: "invalid_item" };
        }
        target = row.target;
        if (sourceKey(group, source) === sourceKey(group, target)) {
          return { ok: false, error: "target_same" };
        }
        complete++;
      }
      result[group].push(target ? { source, target } : { source });
    }
  }
  if (complete === 0) {
    return { ok: false, error: "no_complete_pair" };
  }
  return { ok: true, ...result };
}
