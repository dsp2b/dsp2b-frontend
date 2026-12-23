import {
  defaultSortForScope,
  VALID_SORTS,
  type ListPurpose,
  type ListQuery,
  type ListScope,
  type ListSort,
} from "./list-query.ts";

export type ConditionKind = "item" | "purpose" | "trait" | "keyword";

const VALID_SORT_SET = new Set<string>(VALID_SORTS);

function restoreSort(
  currentSort: ListSort,
  prevSort: ListSort | null | undefined,
  scope: ListScope = "home"
): ListSort {
  if (currentSort !== "product_sort") {
    return currentSort;
  }
  if (prevSort && prevSort !== "product_sort" && VALID_SORT_SET.has(prevSort)) {
    return prevSort;
  }
  return defaultSortForScope(scope);
}

/**
 * 选中一个产物并切到产量排序；再点同一产物（或传入 null）取消并恢复之前的排序。
 * 改选另一物品或旧链接带多个物品时，都会替换为单选该物品。
 */
export function pickItem(
  query: ListQuery,
  id: number | null,
  prevSort?: ListSort | null,
  scope: ListScope = "home"
): ListQuery {
  if (id === null || (query.items.length === 1 && query.items[0] === id)) {
    return {
      ...query,
      items: [],
      sort: restoreSort(query.sort, prevSort, scope),
      page: 1,
    };
  }
  if (!Number.isSafeInteger(id) || id <= 0) {
    return { ...query, page: 1 };
  }
  return {
    ...query,
    items: [id],
    sort: "product_sort",
    page: 1,
  };
}

/** 单选用途：再次点击当前用途则取消。 */
export function setPurpose(
  query: ListQuery,
  purpose: ListPurpose | null
): ListQuery {
  const nextPurpose =
    purpose === null || query.purpose === purpose ? null : purpose;
  return {
    ...query,
    purpose: nextPurpose,
    page: 1,
  };
}

/** 多选特点：已选则取消，未选则追加。 */
export function toggleTrait(query: ListQuery, trait: string): ListQuery {
  const key = trait.trim();
  if (!key) {
    return { ...query, page: 1 };
  }
  const exists = query.traits.includes(key);
  const nextTraits = exists
    ? query.traits.filter((t) => t !== key)
    : [...query.traits, key];
  return {
    ...query,
    traits: nextTraits,
    page: 1,
  };
}

/** 只去掉某一项条件，其他条件保持不变；去掉最后一个物品且当前是产量排序时恢复排序。 */
export function removeCondition(
  query: ListQuery,
  kind: ConditionKind,
  value?: number | string,
  prevSort?: ListSort | null,
  scope: ListScope = "home"
): ListQuery {
  switch (kind) {
    case "item": {
      const nextItems =
        value === undefined
          ? []
          : query.items.filter((id) => id !== Number(value));
      return {
        ...query,
        items: nextItems,
        sort:
          nextItems.length === 0
            ? restoreSort(query.sort, prevSort, scope)
            : query.sort,
        page: 1,
      };
    }
    case "purpose":
      return {
        ...query,
        purpose: null,
        page: 1,
      };
    case "trait": {
      const target = value === undefined ? "" : String(value);
      return {
        ...query,
        traits: target
          ? query.traits.filter((t) => t !== target)
          : [],
        page: 1,
      };
    }
    case "keyword":
      return {
        ...query,
        keyword: "",
        page: 1,
      };
  }
}

/** 清空所有筛选条件，保留视图和非产量排序。 */
export function clearAll(
  query: ListQuery,
  prevSort?: ListSort | null,
  scope: ListScope = "home"
): ListQuery {
  return {
    ...query,
    items: [],
    purpose: null,
    traits: [],
    keyword: "",
    sort: restoreSort(query.sort, prevSort, scope),
    page: 1,
  };
}

/** 统计筛选面板内激活的条件数（产物、用途、特点），用于筛选按钮徽章。 */
export function countActiveFilters(query: ListQuery): number {
  return (
    query.items.length +
    (query.purpose ? 1 : 0) +
    query.traits.length
  );
}
