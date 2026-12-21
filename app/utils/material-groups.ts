import { detectPurpose } from "./blueprint-purpose.ts";

export interface MaterialInput {
  item_id: number;
  count?: number | null;
  role?: string | null;
  rate?: number | null;
}

export interface MaterialEntry {
  item_id: number;
  rate: number | null;
}

export interface MaterialGroups {
  need: MaterialEntry[];
  output: MaterialEntry[];
  byproduct: MaterialEntry[];
  surplus: MaterialEntry[];
  legacy: MaterialEntry[];
}

export type NoProductReason =
  | "mining"
  | "power"
  | "defense"
  | "dyson"
  | "logistics"
  | "generic";

export type SprayNoteKind = "proliferated" | "no_proliferator";

export interface AreaInput {
  width?: number | null;
  height?: number | null;
  count?: number | null;
}

export interface MaterialBuilding {
  item_id: number;
  count: number;
  recipe_ids?: readonly number[] | null;
}

const KNOWN_ROLES = new Set(["input", "main", "byproduct", "surplus"]);
const NO_PRODUCT_PURPOSES = new Set<NoProductReason>([
  "mining",
  "power",
  "defense",
  "dyson",
  "logistics",
]);
// 喷涂机物品 ID
const SPRAY_COATER_ID = 2313;

function parseBuildings(
  raw?: readonly MaterialBuilding[] | string | null
): MaterialBuilding[] {
  if (!raw) return [];
  let list: unknown = raw;
  if (typeof raw === "string") {
    try {
      list = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(list)) return [];
  const result: MaterialBuilding[] = [];
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const b = item as Record<string, unknown>;
    if (
      typeof b.item_id === "number" &&
      Number.isFinite(b.item_id) &&
      typeof b.count === "number" &&
      Number.isFinite(b.count)
    ) {
      result.push({
        item_id: b.item_id,
        count: b.count,
        recipe_ids: Array.isArray(b.recipe_ids)
          ? (b.recipe_ids as number[])
          : undefined,
      });
    }
  }
  return result;
}

function dedupeAndSort(entries: MaterialEntry[]): MaterialEntry[] {
  const byId = new Map<number, number | null>();
  for (const entry of entries) {
    if (!byId.has(entry.item_id)) {
      byId.set(entry.item_id, entry.rate);
    } else {
      const prev = byId.get(entry.item_id);
      if (
        entry.rate !== null &&
        (prev === null || prev === undefined || entry.rate > prev)
      ) {
        byId.set(entry.item_id, entry.rate);
      }
    }
  }
  return Array.from(byId.entries())
    .map(([item_id, rate]) => ({ item_id, rate }))
    .sort((a, b) => {
      const aHas = a.rate !== null;
      const bHas = b.rate !== null;
      if (aHas && bHas) {
        if (b.rate! !== a.rate!) return b.rate! - a.rate!;
      } else if (aHas !== bHas) {
        return aHas ? -1 : 1;
      }
      return a.item_id - b.item_id;
    });
}

/**
 * 将蓝图物料按角色分组：需要（正数显示）、产出、副产、余量；
 * 无法计算数量的排同组最后；无 role 的旧数据正数归入中性 legacy 组，负数归入需要，绝不归入主产物。
 */
export function groupMaterials(
  products?: readonly MaterialInput[] | null
): MaterialGroups {
  const need: MaterialEntry[] = [];
  const output: MaterialEntry[] = [];
  const byproduct: MaterialEntry[] = [];
  const surplus: MaterialEntry[] = [];
  const legacy: MaterialEntry[] = [];

  for (const p of products ?? []) {
    if (typeof p.item_id !== "number" || !Number.isFinite(p.item_id)) {
      continue;
    }
    const role = p.role ?? null;
    if (role !== null && KNOWN_ROLES.has(role)) {
      const rate =
        typeof p.rate === "number" && Number.isFinite(p.rate)
          ? Math.abs(p.rate)
          : null;
      const entry: MaterialEntry = { item_id: p.item_id, rate };
      if (role === "input") need.push(entry);
      else if (role === "main") output.push(entry);
      else if (role === "byproduct") byproduct.push(entry);
      else if (role === "surplus") surplus.push(entry);
    } else {
      // 旧数据没有 role：负数作为需要，正数作为中性“物品”，0 为收支平衡的中间品不列出
      const signed =
        typeof p.rate === "number" && Number.isFinite(p.rate)
          ? p.rate
          : typeof p.count === "number" && Number.isFinite(p.count)
            ? p.count
            : 0;
      if (signed < 0) {
        need.push({ item_id: p.item_id, rate: Math.abs(signed) });
      } else if (signed > 0) {
        legacy.push({ item_id: p.item_id, rate: Math.abs(signed) });
      }
    }
  }

  return {
    need: dedupeAndSort(need),
    output: dedupeAndSort(output),
    byproduct: dedupeAndSort(byproduct),
    surplus: dedupeAndSort(surplus),
    legacy: dedupeAndSort(legacy),
  };
}

export function noProductReason(
  purpose?: string | null,
  buildings?: readonly MaterialBuilding[] | string | null
): NoProductReason {
  if (purpose && NO_PRODUCT_PURPOSES.has(purpose as NoProductReason)) {
    return purpose as NoProductReason;
  }
  if (!purpose) {
    const parsed = parseBuildings(buildings);
    if (parsed.length > 0) {
      const detected = detectPurpose({ buildings: parsed });
      if (detected && NO_PRODUCT_PURPOSES.has(detected as NoProductReason)) {
        return detected as NoProductReason;
      }
    }
  }
  return "generic";
}

export type AreaSummary =
  | { kind: "single"; width: number; height: number }
  | { kind: "multi"; count: number };

/** 多区域只给区域数，单区域给宽高；数据缺失时返回 null。文案由页面的语言文件给出 */
export function areaSummary(area?: AreaInput | null): AreaSummary | null {
  if (!area) return null;
  const { width, height, count } = area;
  if (typeof count === "number" && Number.isFinite(count) && count > 1) {
    return { kind: "multi", count: Math.round(count) };
  }
  if (
    typeof width === "number" &&
    Number.isFinite(width) &&
    width > 0 &&
    typeof height === "number" &&
    Number.isFinite(height) &&
    height > 0
  ) {
    return {
      kind: "single",
      width: Math.round(width),
      height: Math.round(height),
    };
  }
  return null;
}

export function sprayNote(
  buildings?: readonly MaterialBuilding[] | string | null
): SprayNoteKind {
  const list = parseBuildings(buildings);
  const hasSpray = list.some(
    (b) => b.item_id === SPRAY_COATER_ID && b.count > 0
  );
  return hasSpray ? "proliferated" : "no_proliferator";
}

/** 去除常见 Markdown 语法，生成适合 meta description 的纯文本摘要 */
export function stripMarkdown(
  md?: string | null,
  maxLen: number = 160
): string {
  if (!md) return "";
  const plain = md
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/^[ \t]*#{1,6}[ \t]+/gm, "")
    .replace(/^[ \t]*>[ \t]?/gm, "")
    .replace(/^[ \t]*[-*+][ \t]+/gm, "")
    .replace(/^[ \t]*\d+\.[ \t]+/gm, "")
    .replace(/[*_~]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (maxLen > 0 && plain.length > maxLen) {
    return plain.slice(0, maxLen);
  }
  return plain;
}
