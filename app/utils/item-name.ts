// @ts-expect-error -- node 原生跑 TS 需要 with { type: "json" }，vite 构建不需要；两边兼容用断言
import itemsRaw from "../data/items.json" with { type: "json" };

type ItemTuple = readonly [zhName: string, enName: string, iconPath: string];

const ITEMS: Record<string, ItemTuple> = itemsRaw as unknown as Record<string, ItemTuple>;

interface SearchEntry {
  id: number;
  zh: string;
  zhLower: string;
  en: string;
  enLower: string;
}

const SEARCH_ENTRIES: SearchEntry[] = Object.entries(ITEMS).map(([idStr, [zh, en]]) => ({
  id: Number(idStr),
  zh,
  zhLower: zh.toLowerCase(),
  en,
  enLower: en.toLowerCase(),
}));

export function isZhLocale(locale: string): boolean {
  return locale.toLowerCase().startsWith("zh");
}

/** 按语言返回物品名；未知 ID 返回本地化的“未知物品 / Unknown item” */
export function itemName(id: number, locale: string): string {
  const entry = ITEMS[String(id)];
  if (!entry) {
    return isZhLocale(locale) ? "未知物品" : "Unknown item";
  }
  return isZhLocale(locale) ? entry[0] : entry[1];
}

/** 返回归一化后的物品图标相对路径（不含 /images/ 前缀与 .png 后缀） */
export function itemIconPath(id: number): string | undefined {
  const entry = ITEMS[String(id)];
  return entry && entry[2] ? entry[2] : undefined;
}

function matchRank(textLower: string, queryLower: string): number {
  if (textLower === queryLower) return 0;
  if (textLower.startsWith(queryLower)) return 1;
  if (textLower.includes(queryLower)) return 2;
  return 3;
}

/**
 * 在任一语言下同时匹配中英文物品名（大小写不敏感）。
 * 排序：精确匹配 > 前缀匹配 > 包含匹配；同级优先当前语言命中，其次按名称长度与 ID 排序。
 * 返回去重后的物品 ID，最多 8 项。
 */
export function searchItems(q: string, locale: string): number[] {
  const trimmed = q.trim();
  if (!trimmed) return [];
  const queryLower = trimmed.toLowerCase();
  const zhFirst = isZhLocale(locale);

  const hits: { id: number; rank: number; primaryHit: number; len: number }[] = [];

  for (const entry of SEARCH_ENTRIES) {
    const zhRank = matchRank(entry.zhLower, queryLower);
    const enRank = matchRank(entry.enLower, queryLower);
    const bestRank = Math.min(zhRank, enRank);
    if (bestRank === 3) continue;

    const primaryRank = zhFirst ? zhRank : enRank;
    const primaryHit = primaryRank === bestRank ? 0 : 1;
    const len = zhFirst ? entry.zh.length : entry.en.length;
    hits.push({ id: entry.id, rank: bestRank, primaryHit, len });
  }

  hits.sort(
    (a, b) =>
      a.rank - b.rank ||
      a.primaryHit - b.primaryHit ||
      a.len - b.len ||
      a.id - b.id
  );

  return hits.slice(0, 8).map((h) => h.id);
}
