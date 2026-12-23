import type { BlueprintPurpose } from "./blueprint-purpose.ts";
import { detectBlueprint, type ItemRole, type ParsedBlueprintInput } from "./detect.ts";

export type BackfillStoredProduct = {
  item_id: number;
  count: number;
  role?: string | null;
  rate?: number | null;
};

export type BackfillBlueprintRow = {
  id: string;
  title: string;
  description?: string | null;
  tags_id: number[];
  tag: string[];
  buildings: string;
  stack?: string | null;
  purpose?: string | null;
  area_width?: number | null;
  area_height?: number | null;
  area_count?: number | null;
  edited?: boolean | null;
  products: BackfillStoredProduct[];
};

export type BackfillParsedBuilding = {
  item_id: number;
  name?: string;
  icon_path?: string;
  count: number;
  recipe_ids?: number[];
};

export type BackfillParsedOldProduct = {
  item_id: number;
  count: number;
  name?: string;
  icon_path?: string;
  can_build?: boolean;
};

export type BackfillParsedPayload = Omit<ParsedBlueprintInput, "buildings"> & {
  buildings?: readonly BackfillParsedBuilding[] | null;
  products?: readonly BackfillParsedOldProduct[] | null;
};

export type BackfillParsedEntry = {
  id?: string;
  parsed?: BackfillParsedPayload | null;
  error?: string | null;
};

export type BackfillNextProduct = {
  item_id: number;
  role: ItemRole;
  rate: number | null;
  count: number;
};

export type BackfillNextState = {
  purpose: BlueprintPurpose | null;
  area_width: number | null;
  area_height: number | null;
  area_count: number | null;
  tag: string[];
  tags_id: number[];
  products: BackfillNextProduct[];
  buildings: string;
  stack: string | null;
  edited: boolean;
};

export type BackfillAction = "replace" | "keep_author" | "skip";

export type BackfillReason =
  | "missing_parsed"
  | "parse_error"
  | "unknown_buildings"
  | "already_edited"
  | "matched_old_auto"
  | "matched_new_auto"
  | "author_modified_tags"
  | "author_emptied_tags";

export type BackfillDecision = {
  action: BackfillAction;
  reason: BackfillReason;
  next: BackfillNextState | null;
  changed: boolean;
};

function roundRate(rate: number | null): number {
  if (rate === null) return 0;
  const rounded = Math.round(rate);
  // 避免出现 -0
  return rounded === 0 ? 0 : rounded;
}

function sameIntSet(a: ReadonlySet<number>, b: ReadonlySet<number>): boolean {
  if (a.size !== b.size) return false;
  for (const v of a) {
    if (!b.has(v)) return false;
  }
  return true;
}

function sameArray<T>(a: readonly T[], b: readonly T[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function hasMajorityUnknownBuildings(
  buildings: readonly BackfillParsedBuilding[] | null | undefined
): boolean {
  if (!Array.isArray(buildings)) return false;
  let total = 0;
  let unknown = 0;
  for (const b of buildings) {
    if (!b || typeof b.count !== "number" || b.count <= 0) continue;
    total += b.count;
    if (typeof b.name === "string" && b.name.trim().toLowerCase() === "unknown") {
      unknown += b.count;
    }
  }
  return total > 0 && unknown * 2 > total;
}

/**
 * 旧解析程序读错过的清单：带文字或参数异常的建筑会让后面的数据错位，清单里出现认不出的建筑。
 * 这种清单和由它算出的堆叠都不能留，整份换成新结果。
 */
function wasMisread(
  storedBuildingsJson: string,
  parsedBuildings: readonly BackfillParsedBuilding[] | null | undefined
): boolean {
  const unknown = (list: unknown) =>
    Array.isArray(list) && list.some((b) => (b as { name?: unknown } | null)?.name === "unknown");
  if (!parsedBuildings?.length || unknown(parsedBuildings)) return false;
  try {
    return unknown(JSON.parse(storedBuildingsJson || "[]"));
  } catch {
    return false;
  }
}

function fillMissingRecipeIds(
  storedBuildingsJson: string,
  parsedBuildings: readonly BackfillParsedBuilding[] | null | undefined
): string {
  if (!parsedBuildings || parsedBuildings.length === 0) return storedBuildingsJson;
  if (wasMisread(storedBuildingsJson, parsedBuildings)) {
    return JSON.stringify(parsedBuildings.map((b) => ({ ...b, recipe_ids: b.recipe_ids ?? [] })));
  }
  let stored: unknown;
  try {
    stored = JSON.parse(storedBuildingsJson || "[]");
  } catch {
    return storedBuildingsJson;
  }
  if (!Array.isArray(stored)) return storedBuildingsJson;

  const missingAny = stored.some(
    (b) => b && typeof b === "object" && (b as Record<string, unknown>).recipe_ids === undefined
  );
  if (!missingAny) return storedBuildingsJson;

  const recipeMap = new Map<number, number[]>();
  for (const b of parsedBuildings) {
    if (b && typeof b.item_id === "number") {
      recipeMap.set(b.item_id, Array.isArray(b.recipe_ids) ? [...b.recipe_ids] : []);
    }
  }

  const updated = stored.map((entry) => {
    if (!entry || typeof entry !== "object") return entry;
    const rec = entry as Record<string, unknown>;
    if (rec.recipe_ids !== undefined) return entry;
    const itemId = typeof rec.item_id === "number" ? rec.item_id : -1;
    return {
      ...rec,
      recipe_ids: recipeMap.get(itemId) ?? [],
    };
  });

  return JSON.stringify(updated);
}

function fillMissingStack(
  storedStack: string | null | undefined,
  parsedStack: ParsedBlueprintInput["stack"]
): string | null {
  if (storedStack !== null && storedStack !== undefined) {
    return storedStack;
  }
  if (parsedStack !== null && parsedStack !== undefined) {
    return JSON.stringify(parsedStack);
  }
  return null;
}

function computeNextTags(row: BackfillBlueprintRow, detectedTraits: readonly string[]): string[] {
  const existing = row.tag ?? [];
  // 作者已手动编辑过时，不重算系统特点
  if (row.edited === true) {
    return [...existing];
  }
  const userTags = existing.filter((k) => k.startsWith("u:"));
  const merged = [...detectedTraits, ...userTags];
  return Array.from(new Set(merged));
}

function sortProductsForCompare(
  products: readonly { item_id: number; role?: string | null; rate?: number | null; count: number }[]
) {
  return [...products].sort((a, b) => {
    if (a.item_id !== b.item_id) return a.item_id - b.item_id;
    const ra = a.role ?? "";
    const rb = b.role ?? "";
    return ra < rb ? -1 : ra > rb ? 1 : a.count - b.count;
  });
}

function sameProducts(
  existing: readonly BackfillStoredProduct[],
  next: readonly BackfillNextProduct[]
): boolean {
  if (existing.length !== next.length) return false;
  const a = sortProductsForCompare(existing);
  const b = sortProductsForCompare(next);
  for (let i = 0; i < a.length; i++) {
    const p1 = a[i];
    const p2 = b[i];
    if (p1.item_id !== p2.item_id) return false;
    if ((p1.role ?? null) !== p2.role) return false;
    if ((p1.rate ?? null) !== p2.rate) return false;
    if (p1.count !== p2.count) return false;
  }
  return true;
}

export function hasBackfillChanges(
  row: BackfillBlueprintRow,
  next: BackfillNextState
): boolean {
  if ((row.purpose ?? null) !== next.purpose) return true;
  if ((row.area_width ?? null) !== next.area_width) return true;
  if ((row.area_height ?? null) !== next.area_height) return true;
  if ((row.area_count ?? null) !== next.area_count) return true;
  if (row.edited !== next.edited) return true;
  if ((row.stack ?? null) !== next.stack) return true;
  if (row.buildings !== next.buildings) return true;
  if (!sameArray(row.tag ?? [], next.tag)) return true;
  if (!sameArray(row.tags_id ?? [], next.tags_id)) return true;
  if (!sameProducts(row.products ?? [], next.products)) return true;
  return false;
}

export function decide(
  row: BackfillBlueprintRow,
  entry: BackfillParsedEntry | null | undefined
): BackfillDecision {
  // 1. 解析失败、缺少解析结果，或超半数建筑（按数量）无法识别
  if (!entry) {
    return { action: "skip", reason: "missing_parsed", next: null, changed: false };
  }
  if (entry.error) {
    return { action: "skip", reason: "parse_error", next: null, changed: false };
  }
  const parsed = entry.parsed;
  if (!parsed) {
    return { action: "skip", reason: "missing_parsed", next: null, changed: false };
  }
  if (hasMajorityUnknownBuildings(parsed.buildings)) {
    return { action: "skip", reason: "unknown_buildings", next: null, changed: false };
  }

  // 2. 作者已通过新页面保存（edited === true 且产物已带 role，或无产物）
  const storedProducts = row.products ?? [];
  const storedTags = row.tags_id ?? [];
  const hasAnyRole = storedProducts.some((p) => typeof p.role === "string" && p.role.length > 0);
  if (row.edited === true && (storedProducts.length === 0 || hasAnyRole)) {
    if (!wasMisread(row.buildings, parsed.buildings)) {
      return { action: "skip", reason: "already_edited", next: null, changed: false };
    }
    // 作者选的分类和产物都不动；读错的建筑清单不是作者填的，照样换成新结果
    const next: BackfillNextState = {
      purpose: (row.purpose ?? null) as BlueprintPurpose | null,
      area_width: row.area_width ?? null,
      area_height: row.area_height ?? null,
      area_count: row.area_count ?? null,
      tag: [...(row.tag ?? [])],
      tags_id: [...storedTags],
      products: storedProducts.map((p) => ({
        item_id: p.item_id,
        role: (p.role ?? "main") as ItemRole,
        rate: p.rate ?? null,
        count: p.count,
      })),
      buildings: fillMissingRecipeIds(row.buildings, parsed.buildings),
      stack: fillMissingStack(null, parsed.stack),
      edited: true,
    };
    return { action: "keep_author", reason: "already_edited", next, changed: true };
  }

  const detected = detectBlueprint({
    title: row.title,
    description: row.description,
    parsed,
  });

  const storedTagsSet = new Set<number>(storedTags);

  // 旧规则：parsed.products 中 count > 0 的全部物品集合
  const oldAutoSet = new Set<number>(
    (parsed.products ?? []).filter((p) => p.count > 0).map((p) => p.item_id)
  );

  // 新规则：main 和 byproduct 的物品集合
  const newAutoTags: number[] = [];
  const newAutoSet = new Set<number>();
  for (const item of detected.items) {
    if (item.role === "main" || item.role === "byproduct") {
      if (!newAutoSet.has(item.item_id)) {
        newAutoSet.add(item.item_id);
        newAutoTags.push(item.item_id);
      }
    }
  }

  const nextTag = computeNextTags(row, detected.traits);
  const nextBuildings = fillMissingRecipeIds(row.buildings, parsed.buildings);
  const nextStack = fillMissingStack(
    wasMisread(row.buildings, parsed.buildings) ? null : row.stack,
    parsed.stack
  );
  const areaWidth = detected.area ? detected.area.width : null;
  const areaHeight = detected.area ? detected.area.height : null;
  const areaCount = detected.area ? detected.area.count : null;

  // 3. 未改过（等于旧自动集合）或重复执行（等于新自动集合且已有 role / edited === false）
  const matchedOldAuto = sameIntSet(storedTagsSet, oldAutoSet);
  const rolesAlreadyPresent =
    storedProducts.length > 0
      ? storedProducts.every((p) => typeof p.role === "string" && p.role.length > 0)
      : row.edited === false;
  const matchedNewAuto = rolesAlreadyPresent && sameIntSet(storedTagsSet, newAutoSet);

  if (matchedOldAuto || matchedNewAuto) {
    const next: BackfillNextState = {
      purpose: detected.purpose,
      area_width: areaWidth,
      area_height: areaHeight,
      area_count: areaCount,
      tag: nextTag,
      tags_id: newAutoTags,
      products: detected.items.map((item) => ({
        item_id: item.item_id,
        role: item.role,
        rate: item.rate,
        count: roundRate(item.rate),
      })),
      buildings: nextBuildings,
      stack: nextStack,
      edited: row.edited === true,
    };
    return {
      action: "replace",
      reason: matchedOldAuto ? "matched_old_auto" : "matched_new_auto",
      next,
      changed: hasBackfillChanges(row, next),
    };
  }

  // 4. 作者改过：保留 tags_id 与已存数量；其它物品的 surplus 和 input 取自新识别结果
  const existingProductById = new Map<number, BackfillStoredProduct>();
  for (const p of storedProducts) {
    if (!existingProductById.has(p.item_id)) {
      existingProductById.set(p.item_id, p);
    }
  }
  const detectedById = new Map<number, (typeof detected.items)[number]>();
  for (const item of detected.items) {
    if (!detectedById.has(item.item_id)) {
      detectedById.set(item.item_id, item);
    }
  }

  const nextProducts: BackfillNextProduct[] = [];
  const seenAuthorItems = new Set<number>();
  for (const itemId of storedTags) {
    if (seenAuthorItems.has(itemId)) continue;
    seenAuthorItems.add(itemId);

    const det = detectedById.get(itemId);
    const role: ItemRole = det?.role === "byproduct" ? "byproduct" : "main";
    const existing = existingProductById.get(itemId);
    const positiveDetectedRate =
      det && det.rate !== null && det.rate > 0 ? det.rate : null;

    if (existing) {
      const storedRate =
        existing.rate !== undefined && existing.rate !== null ? existing.rate : existing.count;
      if (storedRate > 0) {
        nextProducts.push({
          item_id: itemId,
          role,
          rate: storedRate,
          count: existing.count > 0 ? existing.count : roundRate(storedRate),
        });
      } else if (positiveDetectedRate !== null) {
        // 作者所列产物旧数量为 0 或负数时，改用新识别的正速率
        nextProducts.push({
          item_id: itemId,
          role,
          rate: positiveDetectedRate,
          count: roundRate(positiveDetectedRate),
        });
      } else {
        // 主产物/副产不允许出现 <= 0 的速率，无法确定时记为 rate=null、count=0
        nextProducts.push({
          item_id: itemId,
          role,
          rate: null,
          count: 0,
        });
      }
    } else if (positiveDetectedRate !== null) {
      nextProducts.push({
        item_id: itemId,
        role,
        rate: positiveDetectedRate,
        count: roundRate(positiveDetectedRate),
      });
    } else {
      nextProducts.push({
        item_id: itemId,
        role,
        rate: null,
        count: 0,
      });
    }
  }

  for (const item of detected.items) {
    if (seenAuthorItems.has(item.item_id)) continue;
    if (item.role === "surplus" || item.role === "input") {
      nextProducts.push({
        item_id: item.item_id,
        role: item.role,
        rate: item.rate,
        count: roundRate(item.rate),
      });
    }
  }

  const next: BackfillNextState = {
    purpose: detected.purpose,
    area_width: areaWidth,
    area_height: areaHeight,
    area_count: areaCount,
    tag: nextTag,
    tags_id: [...storedTags],
    products: nextProducts,
    buildings: nextBuildings,
    stack: nextStack,
    edited: true,
  };

  return {
    action: "keep_author",
    reason: storedTags.length === 0 ? "author_emptied_tags" : "author_modified_tags",
    next,
    changed: hasBackfillChanges(row, next),
  };
}
