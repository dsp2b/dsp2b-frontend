export type ListScope = "home" | "collection" | "user";

export type ListSort =
  | "latest"
  | "latest_update"
  | "copy"
  | "like"
  | "collection"
  | "title"
  | "product_sort";

export type ListView = "cards" | "compare";

export type ListPurpose =
  | "production"
  | "mall"
  | "power"
  | "mining"
  | "dyson"
  | "defense"
  | "logistics";

export interface ListQuery {
  items: number[];
  purpose: ListPurpose | null;
  traits: string[];
  keyword: string;
  sort: ListSort;
  view: ListView;
  page: number;
  root: boolean;
}

export interface ListWhereOptions {
  userId?: string;
  collectionId?: string;
  extraWhere?: Record<string, unknown>;
}

export const VALID_PURPOSES: readonly ListPurpose[] = [
  "production",
  "mall",
  "power",
  "mining",
  "dyson",
  "defense",
  "logistics",
];

export const VALID_SORTS: readonly ListSort[] = [
  "latest",
  "latest_update",
  "copy",
  "like",
  "collection",
  "title",
  "product_sort",
];

const PURPOSE_SET = new Set<string>(VALID_PURPOSES);
const SORT_SET = new Set<string>(VALID_SORTS);
const POSITIVE_INT_RE = /^[1-9]\d*$/;
const MAX_ITEMS = 20;
const MAX_KEYWORD_LENGTH = 100;

/**
 * MongoDB + Prisma 下 { field: null } 匹配不到缺失字段的旧文档，
 * 需要显式用 OR [{ field: null }, { field: { isSet: false } }]。
 */
export function isNullOrUnset(field: string): Record<string, unknown> {
  return {
    OR: [{ [field]: null }, { [field]: { isSet: false } }],
  };
}

/**
 * 有效产出筛选条件：新数据为 main / byproduct；旧数据无 role 字段且 count > 0。
 * 原料（input）和中间余量（surplus）不计入产出。
 */
export const OUTPUT_PRODUCT_WHERE = {
  OR: [
    { role: { in: ["main", "byproduct"] } },
    {
      AND: [
        { OR: [{ role: null }, { role: { isSet: false } }] },
        { count: { gt: 0 } },
      ],
    },
  ],
};

export function defaultSortForScope(scope: ListScope = "home"): ListSort {
  return scope === "collection" ? "title" : "latest";
}

function parsePositiveInt(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!POSITIVE_INT_RE.test(trimmed)) return null;
  const n = Number(trimmed);
  if (!Number.isSafeInteger(n) || n <= 0) return null;
  return n;
}

function parseItems(raw: string | null): number[] {
  if (!raw) return [];
  const seen = new Set<number>();
  const result: number[] = [];
  for (const part of raw.split(",")) {
    const id = parsePositiveInt(part);
    if (id === null || seen.has(id)) continue;
    seen.add(id);
    result.push(id);
    if (result.length >= MAX_ITEMS) break;
  }
  return result;
}

function parseTraits(raw: string | null): string[] {
  if (!raw) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const part of raw.split(",")) {
    const v = part.trim();
    if (!v || seen.has(v)) continue;
    seen.add(v);
    result.push(v);
  }
  return result;
}

function normalizeKeyword(raw: string | null | undefined): string {
  if (!raw) return "";
  const trimmed = raw.trim();
  if (!trimmed) return "";
  return Array.from(trimmed).slice(0, MAX_KEYWORD_LENGTH).join("");
}

export function parseListQuery(
  input: URLSearchParams | string,
  scope: ListScope = "home"
): ListQuery {
  const params =
    typeof input === "string"
      ? new URLSearchParams(input.startsWith("?") ? input.slice(1) : input)
      : input;

  const items = parseItems(params.get("tags"));
  const rawPurpose = (params.get("purpose") || "").trim();
  const purpose = PURPOSE_SET.has(rawPurpose)
    ? (rawPurpose as ListPurpose)
    : null;
  const traits = parseTraits(params.get("tag"));
  const keyword = normalizeKeyword(params.get("keyword"));

  const fallbackSort = defaultSortForScope(scope);
  const rawSort = (params.get("sort") || "").trim();
  let sort: ListSort = SORT_SET.has(rawSort)
    ? (rawSort as ListSort)
    : fallbackSort;
  if (sort === "product_sort" && items.length === 0) {
    sort = fallbackSort;
  }

  const rawView = (params.get("view") || "").trim();
  const view: ListView = rawView === "compare" ? "compare" : "cards";

  const parsedPage = parsePositiveInt(params.get("page"));
  const page = parsedPage ?? 1;

  const root = params.get("root") !== "false";

  return {
    items,
    purpose,
    traits,
    keyword,
    sort,
    view,
    page,
    root,
  };
}

export function toSearch(
  query: Partial<ListQuery>,
  scope: ListScope = "home"
): string {
  const params = new URLSearchParams();
  const items = (query.items ?? []).filter(
    (id) => Number.isSafeInteger(id) && id > 0
  );
  const uniqueItems = Array.from(new Set(items)).slice(0, MAX_ITEMS);
  if (uniqueItems.length > 0) {
    params.set("tags", uniqueItems.join(","));
  }

  if (query.purpose && PURPOSE_SET.has(query.purpose)) {
    params.set("purpose", query.purpose);
  }

  const traits = Array.from(
    new Set((query.traits ?? []).map((t) => t.trim()).filter(Boolean))
  );
  if (traits.length > 0) {
    params.set("tag", traits.join(","));
  }

  const keyword = normalizeKeyword(query.keyword);
  if (keyword) {
    params.set("keyword", keyword);
  }

  const fallbackSort = defaultSortForScope(scope);
  let sort =
    query.sort && SORT_SET.has(query.sort) ? query.sort : fallbackSort;
  if (sort === "product_sort" && uniqueItems.length === 0) {
    sort = fallbackSort;
  }
  if (sort !== fallbackSort) {
    params.set("sort", sort);
  }

  if (query.view === "compare") {
    params.set("view", "compare");
  }

  if (
    typeof query.page === "number" &&
    Number.isSafeInteger(query.page) &&
    query.page > 1
  ) {
    params.set("page", String(query.page));
  }

  if (query.root === false) {
    params.set("root", "false");
  }

  const str = params.toString();
  return str ? `?${str}` : "";
}

export function listWhere(
  query: ListQuery,
  scope?: ListScope | ListWhereOptions
): Record<string, unknown> {
  const and: Record<string, unknown>[] = [];

  if (scope && typeof scope === "object") {
    if (scope.userId) {
      and.push({ user_id: scope.userId });
    }
    if (scope.collectionId) {
      if (query.root === false) {
        and.push({
          blueprint_collection: {
            some: { collection_id: scope.collectionId },
          },
        });
      } else {
        and.push({
          blueprint_collection: {
            some: {
              OR: [
                { collection_id: scope.collectionId },
                { root_collection_id: scope.collectionId },
              ],
            },
          },
        });
      }
    }
    if (scope.extraWhere && Object.keys(scope.extraWhere).length > 0) {
      and.push(scope.extraWhere);
    }
  }

  if (query.items.length > 0) {
    and.push({ tags_id: { hasSome: query.items } });
  }
  if (query.purpose) {
    and.push({ purpose: query.purpose });
  }
  if (query.traits.length > 0) {
    and.push({ tag: { hasEvery: query.traits } });
  }
  const keyword = normalizeKeyword(query.keyword);
  if (keyword) {
    // MongoDB 下不区分大小写的 contains 会被当成正则执行，先转义成普通文字
    const literal = keyword.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&");
    and.push({ title: { contains: literal, mode: "insensitive" } });
  }

  if (and.length === 0) return {};
  if (and.length === 1) return and[0];
  return { AND: and };
}
