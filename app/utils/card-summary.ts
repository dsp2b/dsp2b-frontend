import { IGNORED_MAIN_BUILDING_IDS } from "./cover.ts";
import { itemName } from "./item-name.ts";

export interface CardSummaryProduct {
  item_id: number;
  count?: number | null;
  role?: string | null;
  rate?: number | null;
}

export interface CardSummaryBuilding {
  item_id: number;
  count: number;
}

export interface CardSummaryInput {
  products?: readonly CardSummaryProduct[] | null;
  buildings?: string | readonly CardSummaryBuilding[] | null;
  icons?: unknown;
  purpose?: string | null;
  selectedItem?: number | null;
  locale: string;
}

export interface SummaryItemRate {
  itemId: number;
  name: string;
  rate: number | null;
  formattedRate: string | null;
}

export interface SummaryItemIcon {
  itemId: number;
  name: string;
}

export type CardOutputSummary =
  | {
      kind: "product";
      item: SummaryItemRate;
      totalCount: number;
      isSelected: boolean;
    }
  | {
      kind: "mall";
      items: SummaryItemIcon[];
      totalCount: number;
    }
  | {
      kind: "building";
      itemId: number;
      name: string;
      count: number;
      formattedCount: string;
    }
  | {
      kind: "legacy";
      items: SummaryItemIcon[];
      totalCount: number;
    }
  | {
      kind: "empty";
    };

export type CardInputSummary =
  | {
      kind: "materials";
      inputs: SummaryItemRate[];
      extraInputCount: number;
      byproduct: SummaryItemRate | null;
      extraByproductCount: number;
    }
  | {
      kind: "no_product";
      purpose: string | null;
    }
  | {
      kind: "none";
    };

export interface CardSummaryResult {
  output: CardOutputSummary;
  input: CardInputSummary;
}

const KNOWN_ROLES = new Set(["main", "byproduct", "surplus", "input"]);

const intFormatters = new Map<string, Intl.NumberFormat>();
const dec1Formatters = new Map<string, Intl.NumberFormat>();

function getIntFormatter(locale: string): Intl.NumberFormat {
  let fmt = intFormatters.get(locale);
  if (!fmt) {
    fmt = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 });
    intFormatters.set(locale, fmt);
  }
  return fmt;
}

function getDec1Formatter(locale: string): Intl.NumberFormat {
  let fmt = dec1Formatters.get(locale);
  if (!fmt) {
    fmt = new Intl.NumberFormat(locale, {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    });
    dec1Formatters.set(locale, fmt);
  }
  return fmt;
}

export function formatCount(value: number, locale: string): string {
  return getIntFormatter(locale).format(Math.round(value));
}

/**
 * 格式化每分钟数量：
 * - 空或非有限数 → null（无法计算，不显示数字）
 * - < 0.1 → "<0.1"
 * - < 10 → 保留一位小数
 * - >= 10 → 取整并按语言加千分位
 */
export function formatRate(
  value: number | null | undefined,
  locale: string
): string | null {
  if (value == null || !Number.isFinite(value)) {
    return null;
  }
  const abs = Math.abs(value);
  if (abs < 0.1) {
    return "<0.1";
  }
  if (abs < 10) {
    return getDec1Formatter(locale).format(abs);
  }
  return formatCount(abs, locale);
}

function extractIconOrder(raw: unknown): Map<number, number> {
  const order = new Map<number, number>();
  if (!raw) return order;

  if (Array.isArray(raw)) {
    raw.forEach((v, idx) => {
      if (typeof v === "number" && Number.isInteger(v) && v > 0 && !order.has(v)) {
        order.set(v, idx);
      }
    });
    return order;
  }

  let parsed: unknown = raw;
  if (typeof raw === "string") {
    try {
      parsed = JSON.parse(raw);
    } catch {
      return order;
    }
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return order;
  }
  const obj = parsed as Record<string, unknown>;
  const slots = ["Icon0", "Icon1", "Icon2", "Icon3", "Icon4", "Icon5"];
  slots.forEach((slot, idx) => {
    const val = obj[slot];
    let itemId: number | null = null;
    if (typeof val === "number" && Number.isInteger(val) && val > 0) {
      itemId = val;
    } else if (val && typeof val === "object") {
      const id = (val as Record<string, unknown>).ItemID;
      if (typeof id === "number" && Number.isInteger(id) && id > 0) {
        itemId = id;
      }
    }
    if (itemId !== null && !order.has(itemId)) {
      order.set(itemId, idx);
    }
  });
  return order;
}

export function pickMainBuildingFromList(
  raw: CardSummaryInput["buildings"]
): CardSummaryBuilding | null {
  if (!raw) return null;
  let list: unknown = raw;
  if (typeof raw === "string") {
    try {
      list = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!Array.isArray(list)) return null;

  const aggregated = new Map<number, number>();
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const b = item as Record<string, unknown>;
    if (
      typeof b.item_id === "number" &&
      Number.isFinite(b.item_id) &&
      typeof b.count === "number" &&
      Number.isFinite(b.count) &&
      b.count > 0
    ) {
      aggregated.set(b.item_id, (aggregated.get(b.item_id) ?? 0) + b.count);
    }
  }
  if (aggregated.size === 0) return null;

  const primary: CardSummaryBuilding[] = [];
  const all: CardSummaryBuilding[] = [];
  for (const [item_id, count] of aggregated.entries()) {
    const entry = { item_id, count };
    all.push(entry);
    if (!IGNORED_MAIN_BUILDING_IDS.has(item_id)) {
      primary.push(entry);
    }
  }
  const pool = primary.length > 0 ? primary : all;
  let best = pool[0];
  for (const item of pool) {
    if (item.count > best.count) {
      best = item;
    }
  }
  return best;
}

interface NormalizedRow {
  itemId: number;
  rate: number | null;
}

function dedupeByMaxRate(rows: NormalizedRow[]): NormalizedRow[] {
  const map = new Map<number, number | null>();
  for (const row of rows) {
    if (!map.has(row.itemId)) {
      map.set(row.itemId, row.rate);
    } else {
      const prev = map.get(row.itemId);
      if (row.rate !== null && (prev === null || prev === undefined || row.rate > prev)) {
        map.set(row.itemId, row.rate);
      }
    }
  }
  return Array.from(map.entries()).map(([itemId, rate]) => ({ itemId, rate }));
}

function compareByRateDesc(a: NormalizedRow, b: NormalizedRow): number {
  const aHas = a.rate !== null;
  const bHas = b.rate !== null;
  if (aHas && bHas) {
    if (b.rate! !== a.rate!) return b.rate! - a.rate!;
  } else if (aHas !== bHas) {
    return aHas ? -1 : 1;
  }
  return a.itemId - b.itemId;
}

function toSummaryRate(row: NormalizedRow, locale: string): SummaryItemRate {
  return {
    itemId: row.itemId,
    name: itemName(row.itemId, locale),
    rate: row.rate,
    formattedRate: formatRate(row.rate, locale),
  };
}

export function cardSummary(input: CardSummaryInput): CardSummaryResult {
  const { locale, purpose = null, selectedItem = null } = input;
  const products = input.products ?? [];

  const hasAnyRole = products.some((p) => p.role != null && KNOWN_ROLES.has(p.role));

  // 旧数据回填前：没有 role 字段，按中性标签显示，绝不称作主产物
  if (!hasAnyRole && products.length > 0) {
    const positiveIds: number[] = [];
    const seen = new Set<number>();
    for (const p of products) {
      if ((p.count ?? 0) > 0 && !seen.has(p.item_id)) {
        seen.add(p.item_id);
        positiveIds.push(p.item_id);
      }
    }
    if (positiveIds.length > 0) {
      // 如果选中了某个产物且在旧标签里，把它排到最前面方便辨认
      if (selectedItem != null) {
        const idx = positiveIds.indexOf(selectedItem);
        if (idx > 0) {
          positiveIds.splice(idx, 1);
          positiveIds.unshift(selectedItem);
        }
      }
      return {
        output: {
          kind: "legacy",
          items: positiveIds.slice(0, 6).map((itemId) => ({
            itemId,
            name: itemName(itemId, locale),
          })),
          totalCount: positiveIds.length,
        },
        input: { kind: "none" },
      };
    }
  }

  const rawMains: NormalizedRow[] = [];
  const rawByproducts: NormalizedRow[] = [];
  const rawInputs: NormalizedRow[] = [];

  for (const p of products) {
    const rate =
      typeof p.rate === "number" && Number.isFinite(p.rate)
        ? Math.abs(p.rate)
        : null;
    if (p.role === "main") {
      rawMains.push({ itemId: p.item_id, rate });
    } else if (p.role === "byproduct") {
      rawByproducts.push({ itemId: p.item_id, rate });
    } else if (p.role === "input") {
      rawInputs.push({ itemId: p.item_id, rate });
    }
  }

  const iconOrder = extractIconOrder(input.icons);

  const mains = dedupeByMaxRate(rawMains).sort((a, b) => {
    const aIcon = iconOrder.get(a.itemId);
    const bIcon = iconOrder.get(b.itemId);
    if (aIcon !== undefined && bIcon !== undefined && aIcon !== bIcon) {
      return aIcon - bIcon;
    }
    if (aIcon !== undefined || bIcon !== undefined) {
      return aIcon !== undefined ? -1 : 1;
    }
    return compareByRateDesc(a, b);
  });

  const byproducts = dedupeByMaxRate(rawByproducts).sort(compareByRateDesc);
  const inputs = dedupeByMaxRate(rawInputs).sort(compareByRateDesc);

  // 没有主产物也没有副产：显示主要建筑与用途说明
  if (mains.length === 0 && byproducts.length === 0) {
    const mainBld = pickMainBuildingFromList(input.buildings);
    return {
      output: mainBld
        ? {
            kind: "building",
            itemId: mainBld.item_id,
            name: itemName(mainBld.item_id, locale),
            count: mainBld.count,
            formattedCount: formatCount(mainBld.count, locale),
          }
        : { kind: "empty" },
      input: {
        kind: "no_product",
        purpose,
      },
    };
  }

  const inputSummary: CardInputSummary = {
    kind: "materials",
    inputs: inputs.slice(0, 3).map((row) => toSummaryRate(row, locale)),
    extraInputCount: Math.max(0, inputs.length - 3),
    byproduct: byproducts[0] ? toSummaryRate(byproducts[0], locale) : null,
    extraByproductCount: Math.max(0, byproducts.length - 1),
  };

  // 选中了某个产物时，无论是否超市或多种主产物，始终优先显示该产物及其产量
  if (selectedItem != null) {
    const matchedMain = mains.find((m) => m.itemId === selectedItem);
    const matchedBy = !matchedMain
      ? byproducts.find((b) => b.itemId === selectedItem)
      : undefined;
    const matched = matchedMain ?? matchedBy;
    if (matched) {
      return {
        output: {
          kind: "product",
          item: toSummaryRate(matched, locale),
          totalCount: matchedMain ? mains.length : 1,
          isSelected: true,
        },
        input: inputSummary,
      };
    }
  }

  // 超市：最多 6 个图标 + 共 N 种
  if (purpose === "mall") {
    const list = mains.length > 0 ? mains : byproducts;
    return {
      output: {
        kind: "mall",
        items: list.slice(0, 6).map((row) => ({
          itemId: row.itemId,
          name: itemName(row.itemId, locale),
        })),
        totalCount: list.length,
      },
      input: inputSummary,
    };
  }

  const primary = mains[0] ?? byproducts[0];
  const totalCount = mains.length > 0 ? mains.length : byproducts.length;
  return {
    output: {
      kind: "product",
      item: toSummaryRate(primary, locale),
      totalCount,
      isSelected: false,
    },
    input: inputSummary,
  };
}
