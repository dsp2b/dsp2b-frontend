export type CoverIconInfo = {
  ItemID?: number;
  Name?: string;
  IconPath?: string;
};

export type CoverIcons = {
  Layout: number;
  Icon0?: CoverIconInfo;
  Icon1?: CoverIconInfo;
  Icon2?: CoverIconInfo;
  Icon3?: CoverIconInfo;
  Icon4?: CoverIconInfo;
  Icon5?: CoverIconInfo;
};

export type CoverBuilding = {
  item_id: number;
  count: number;
  icon_path?: string | null;
};

export type CoverSource =
  | { kind: "image"; url: string; source: "upload" | "layout" }
  | { kind: "icons"; icons: CoverIcons }
  | { kind: "building"; item_id: number; icon_path?: string }
  | { kind: "empty" };

export type CoverSourcesInput = {
  pics?: readonly (string | null | undefined)[] | null;
  layoutUrl?: string | null;
  noLayout?: boolean | null;
  icons?: string | CoverIcons | null;
  buildings?: string | readonly CoverBuilding[] | null;
};

// 建筑在布局图画面中的最小面积占比（1%），低于此值视为过于稀疏、不生成布局图
export const LAYOUT_MIN_COVERAGE = 0.01;

// 选主要建筑时优先排除的辅助设施：传送带、分拣器、地基、电线杆、喷涂机、四向/流速器/集装机
export const IGNORED_MAIN_BUILDING_IDS = new Set<number>([
  2001, 2002, 2003,
  2011, 2012, 2013, 2014,
  1131,
  2201, 2202, 2212,
  2313,
  2020, 2030, 2040,
]);

export function isLayoutTooSparse(ratio: number): boolean {
  return !Number.isFinite(ratio) || ratio < LAYOUT_MIN_COVERAGE;
}

function parseIcons(raw: CoverSourcesInput["icons"]): CoverIcons | null {
  if (!raw) {
    return null;
  }
  let parsed: unknown = raw;
  if (typeof raw === "string") {
    try {
      parsed = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return null;
  }
  const obj = parsed as Record<string, unknown>;
  if (typeof obj.Layout !== "number" || !Number.isFinite(obj.Layout) || obj.Layout === 0) {
    return null;
  }
  return parsed as CoverIcons;
}

function parseBuildings(raw: CoverSourcesInput["buildings"]): CoverBuilding[] {
  if (!raw) {
    return [];
  }
  let list: unknown = raw;
  if (typeof raw === "string") {
    try {
      list = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(list)) {
    return [];
  }
  const result: CoverBuilding[] = [];
  for (const item of list) {
    if (!item || typeof item !== "object") {
      continue;
    }
    const b = item as Record<string, unknown>;
    if (
      typeof b.item_id === "number" &&
      Number.isFinite(b.item_id) &&
      typeof b.count === "number" &&
      Number.isFinite(b.count) &&
      b.count > 0
    ) {
      result.push({
        item_id: b.item_id,
        count: b.count,
        icon_path: typeof b.icon_path === "string" && b.icon_path ? b.icon_path : undefined,
      });
    }
  }
  return result;
}

function pickMainBuilding(
  raw: CoverSourcesInput["buildings"]
): { item_id: number; icon_path?: string } | null {
  const list = parseBuildings(raw);
  if (list.length === 0) {
    return null;
  }
  const aggregated = new Map<number, { item_id: number; count: number; icon_path?: string }>();
  for (const b of list) {
    const existing = aggregated.get(b.item_id);
    if (existing) {
      existing.count += b.count;
      if (!existing.icon_path && b.icon_path) {
        existing.icon_path = b.icon_path;
      }
    } else {
      aggregated.set(b.item_id, {
        item_id: b.item_id,
        count: b.count,
        icon_path: b.icon_path ?? undefined,
      });
    }
  }

  const pickMax = (
    items: Iterable<{ item_id: number; count: number; icon_path?: string }>
  ) => {
    let best: { item_id: number; count: number; icon_path?: string } | null = null;
    for (const item of items) {
      if (!best || item.count > best.count) {
        best = item;
      }
    }
    return best;
  };

  const primary: { item_id: number; count: number; icon_path?: string }[] = [];
  for (const item of aggregated.values()) {
    if (!IGNORED_MAIN_BUILDING_IDS.has(item.item_id)) {
      primary.push(item);
    }
  }
  const chosen = pickMax(primary.length > 0 ? primary : aggregated.values());
  if (!chosen) {
    return null;
  }
  return chosen.icon_path
    ? { item_id: chosen.item_id, icon_path: chosen.icon_path }
    : { item_id: chosen.item_id };
}

export function coverSources(input: CoverSourcesInput): CoverSource[] {
  const sources: CoverSource[] = [];

  if (Array.isArray(input.pics)) {
    const firstPic = input.pics.find(
      (p): p is string => typeof p === "string" && p.trim().length > 0
    );
    if (firstPic) {
      sources.push({ kind: "image", url: firstPic.trim(), source: "upload" });
    }
  }

  if (!input.noLayout && typeof input.layoutUrl === "string" && input.layoutUrl.trim().length > 0) {
    sources.push({ kind: "image", url: input.layoutUrl.trim(), source: "layout" });
  }

  const icons = parseIcons(input.icons);
  if (icons) {
    sources.push({ kind: "icons", icons });
  }

  const mainBuilding = pickMainBuilding(input.buildings);
  if (mainBuilding) {
    sources.push({ kind: "building", ...mainBuilding });
  }

  sources.push({ kind: "empty" });
  return sources;
}
