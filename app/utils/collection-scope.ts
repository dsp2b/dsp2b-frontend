import { SYSTEM_TAG_KEYS } from "./blueprint-tag.ts";
import {
  defaultSortForScope,
  VALID_PURPOSES,
  type ListPurpose,
  type ListQuery,
} from "./list-query.ts";
import { getGrid } from "./recipe-grid.ts";

export interface RawCollectionNode {
  id: string;
  title: string;
  parent_id: string | null;
  public: number;
}

export interface ScopeTreeNode {
  id: string;
  title: string;
  parentId: string | null;
  isPublic: boolean;
  children: ScopeTreeNode[];
}

export interface AncestorItem {
  id: string;
  title: string;
}

export interface ScopeBlueprintInput {
  id: string;
  title: string;
  purpose: ListPurpose | null;
  tagsId: number[];
  tag: string[];
  collectionIds: string[];
}

export interface FacetItemCount {
  itemId: number;
  count: number;
}

export interface FacetPurposeCount {
  purpose: ListPurpose;
  count: number;
}

export interface FacetTraitCount {
  trait: string;
  count: number;
}

export interface FacetNodeRetention {
  items: number[];
  purpose: ListPurpose | null;
  traits: string[];
  keyword: string;
}

export interface FacetTreeNode {
  id: string;
  title: string;
  isPublic: boolean;
  /** 保留其他筛选条件时，切换到该目录会得到的蓝图数 */
  count: number;
  /** 该目录（含可见下级）未筛选时的总蓝图数 */
  total: number;
  /** 切换到该目录时，逐项检查后仍在新目录里有对应内容的已选条件 */
  retained: FacetNodeRetention;
  children: FacetTreeNode[];
}

export interface ScopedFacets {
  showPanel: boolean;
  scopeTotal: number;
  matchedTotal: number;
  tree: FacetTreeNode[];
  ancestors: AncestorItem[];
  currentCollectionId: string | null;
  items: FacetItemCount[];
  purposes: FacetPurposeCount[];
  traits: FacetTraitCount[];
}

const VALID_PURPOSE_SET = new Set<string>(VALID_PURPOSES);
const SYSTEM_TRAIT_SET = new Set<string>(SYSTEM_TAG_KEYS);

// 游戏合成面板顺序索引：物品页逐行在前，建筑页逐行在后
const ITEM_PANEL_ORDER = new Map<number, number>();
{
  let order = 0;
  for (const tab of ["thing", "building"] as const) {
    const grid = getGrid(tab);
    for (const row of grid) {
      for (const cell of row) {
        if (cell && !ITEM_PANEL_ORDER.has(cell.item_id)) {
          ITEM_PANEL_ORDER.set(cell.item_id, order++);
        }
      }
    }
  }
}

export function itemPanelRank(itemId: number): number {
  return ITEM_PANEL_ORDER.get(itemId) ?? Number.MAX_SAFE_INTEGER;
}

function compareNodes(a: RawCollectionNode, b: RawCollectionNode): number {
  const cmp = a.title.localeCompare(b.title);
  if (cmp !== 0) return cmp;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

function buildLookup(all: readonly RawCollectionNode[]) {
  const byId = new Map<string, RawCollectionNode>();
  for (const item of all) {
    byId.set(item.id, item);
  }
  const childrenOf = new Map<string, RawCollectionNode[]>();
  for (const item of all) {
    if (
      item.parent_id &&
      item.parent_id !== item.id &&
      byId.has(item.parent_id)
    ) {
      let list = childrenOf.get(item.parent_id);
      if (!list) {
        list = [];
        childrenOf.set(item.parent_id, list);
      }
      list.push(item);
    }
  }
  for (const list of childrenOf.values()) {
    list.sort(compareNodes);
  }
  return { byId, childrenOf };
}

/**
 * 从同一所有者的扁平蓝图集列表构建当前访客可见的目录树。
 * - 非所有者看不到私有蓝图集及其下的所有下级（包括私有下级里的公开蓝图集）。
 * - 指定 focusId 时，从 focusId 向上走到最高的连续可见祖先作为树根；
 *   若上级不可见，则忽略不可见上级，树从其下方的可见节点开始。
 * - 旧数据中的循环引用与缺失父级不会死循环。
 */
export function buildVisibleTree(
  all: readonly RawCollectionNode[],
  options: { isOwner: boolean; focusId?: string }
): ScopeTreeNode[] {
  const { isOwner, focusId } = options;
  const { byId, childrenOf } = buildLookup(all);
  const isVisible = (node: RawCollectionNode) => isOwner || node.public === 1;

  const buildSubtree = (
    raw: RawCollectionNode,
    parentId: string | null,
    visited: Set<string>
  ): ScopeTreeNode => {
    visited.add(raw.id);
    const kids = childrenOf.get(raw.id) ?? [];
    const children: ScopeTreeNode[] = [];
    for (const child of kids) {
      if (visited.has(child.id) || !isVisible(child)) continue;
      children.push(buildSubtree(child, raw.id, visited));
    }
    return {
      id: raw.id,
      title: raw.title,
      parentId,
      isPublic: raw.public === 1,
      children,
    };
  };

  if (focusId !== undefined) {
    const focus = byId.get(focusId);
    if (!focus || !isVisible(focus)) {
      return [];
    }
    let root = focus;
    const upVisited = new Set<string>([root.id]);
    while (root.parent_id) {
      const parent = byId.get(root.parent_id);
      if (!parent || upVisited.has(parent.id) || !isVisible(parent)) {
        break;
      }
      upVisited.add(parent.id);
      root = parent;
    }
    return [buildSubtree(root, null, new Set<string>())];
  }

  // 未指定 focusId 时构建整片可见森林；有私有祖先的节点不会被抬到顶层
  const hasValidParent = new Set<string>();
  for (const item of all) {
    if (
      item.parent_id &&
      item.parent_id !== item.id &&
      byId.has(item.parent_id)
    ) {
      hasValidParent.add(item.id);
    }
  }

  const roots = all
    .filter((item) => !hasValidParent.has(item.id))
    .sort(compareNodes);
  const visited = new Set<string>();
  const result: ScopeTreeNode[] = [];

  for (const root of roots) {
    if (visited.has(root.id) || !isVisible(root)) continue;
    result.push(buildSubtree(root, null, visited));
  }

  // 处理旧数据里没有顶层入口的纯环
  const remaining = all
    .filter((item) => !visited.has(item.id) && isVisible(item))
    .sort(compareNodes);
  for (const item of remaining) {
    if (visited.has(item.id)) continue;
    // 确认该节点不是挂在某个不可见祖先下方
    let cur: RawCollectionNode | undefined = item;
    const seenUp = new Set<string>();
    let blockedByPrivate = false;
    while (cur?.parent_id) {
      if (seenUp.has(cur.id)) break;
      seenUp.add(cur.id);
      const p = byId.get(cur.parent_id);
      if (!p) break;
      if (!isVisible(p)) {
        blockedByPrivate = true;
        break;
      }
      cur = p;
    }
    if (!blockedByPrivate) {
      result.push(buildSubtree(item, null, visited));
    }
  }

  return result;
}

/** 返回指定蓝图集及其所有可见下级的 ID（去重、防环） */
export function scopeIds(
  tree: readonly ScopeTreeNode[],
  id: string
): string[] {
  const result: string[] = [];
  const collected = new Set<string>();

  const collect = (node: ScopeTreeNode) => {
    if (collected.has(node.id)) return;
    collected.add(node.id);
    result.push(node.id);
    for (const child of node.children) {
      collect(child);
    }
  };

  const walked = new Set<string>();
  const find = (nodes: readonly ScopeTreeNode[]): boolean => {
    for (const node of nodes) {
      if (walked.has(node.id)) continue;
      walked.add(node.id);
      if (node.id === id) {
        collect(node);
        return true;
      }
      if (find(node.children)) return true;
    }
    return false;
  };

  find(tree);
  return result;
}

/** 返回指定蓝图集的上级路径（从可见树根到父级，不含自身） */
export function ancestors(
  tree: readonly ScopeTreeNode[],
  id: string
): AncestorItem[] {
  const walked = new Set<string>();
  const dfs = (
    nodes: readonly ScopeTreeNode[],
    path: AncestorItem[]
  ): AncestorItem[] | null => {
    for (const node of nodes) {
      if (walked.has(node.id)) continue;
      walked.add(node.id);
      if (node.id === id) {
        return path;
      }
      const next = dfs(node.children, [
        ...path,
        { id: node.id, title: node.title },
      ]);
      if (next) return next;
    }
    return null;
  };
  return dfs(tree, []) ?? [];
}

/**
 * 计算公开下载包覆盖的蓝图集 ID：包含自身及整条路径均为公开的下级。
 * 私有下级以及私有下级里面的公开下级都不计入。
 */
export function publicDownloadScopeIds(
  all: readonly RawCollectionNode[],
  id: string
): string[] {
  const { byId, childrenOf } = buildLookup(all);
  if (!byId.has(id)) return [];

  const result: string[] = [];
  const visited = new Set<string>();

  const walk = (currentId: string) => {
    if (visited.has(currentId)) return;
    visited.add(currentId);
    result.push(currentId);
    const kids = childrenOf.get(currentId) ?? [];
    for (const child of kids) {
      if (child.public === 1 && !visited.has(child.id)) {
        walk(child.id);
      }
    }
  };

  walk(id);
  return result;
}

/**
 * 计算所有者视图比公开下载包多出的蓝图数量（去重）。
 * 若同一张蓝图既在私有下级又在公开下级，它已在下载包内，不计入排除数。
 */
export function computePrivateExcludedCount(
  all: readonly RawCollectionNode[],
  ownerTree: readonly ScopeTreeNode[],
  collectionId: string,
  blueprints: readonly ScopeBlueprintInput[]
): number {
  const ownerSet = new Set(scopeIds(ownerTree, collectionId));
  const publicSet = new Set(publicDownloadScopeIds(all, collectionId));
  let ownerCount = 0;
  let publicCount = 0;
  const seen = new Set<string>();

  for (const bp of blueprints) {
    if (seen.has(bp.id)) continue;
    seen.add(bp.id);
    let inOwner = false;
    let inPublic = false;
    for (const cid of bp.collectionIds) {
      if (ownerSet.has(cid)) inOwner = true;
      if (publicSet.has(cid)) inPublic = true;
    }
    if (inOwner) ownerCount++;
    if (inPublic) publicCount++;
  }

  return Math.max(0, ownerCount - publicCount);
}

interface PreparedBlueprint {
  id: string;
  titleLower: string;
  purpose: ListPurpose | null;
  tagsIdSet: Set<number>;
  tagSet: Set<string>;
  collectionIds: string[];
}

/**
 * 在内存中一次性计算所有维度的计数（目录、产物、用途、特点），
 * 保证每个数字等于在其余条件不变时点选该项得到的结果数。
 */
export function computeScopedFacets(params: {
  tree: readonly ScopeTreeNode[];
  currentCollectionId: string | null;
  rootOnly: boolean;
  blueprints: readonly ScopeBlueprintInput[];
  query: ListQuery;
}): ScopedFacets {
  const { tree, currentCollectionId, rootOnly, blueprints, query } = params;

  // 去重并预处理蓝图集合
  const prepared: PreparedBlueprint[] = [];
  const seenBp = new Set<string>();
  for (const bp of blueprints) {
    if (seenBp.has(bp.id)) continue;
    seenBp.add(bp.id);
    prepared.push({
      id: bp.id,
      titleLower: bp.title.toLowerCase(),
      purpose:
        bp.purpose && VALID_PURPOSE_SET.has(bp.purpose) ? bp.purpose : null,
      tagsIdSet: new Set(bp.tagsId),
      tagSet: new Set(bp.tag),
      collectionIds: bp.collectionIds,
    });
  }

  // 当前范围的蓝图列表
  let currentScopeBps: PreparedBlueprint[];
  if (currentCollectionId === null) {
    currentScopeBps = prepared;
  } else {
    const scopeIdSet = new Set(
      rootOnly ? [currentCollectionId] : scopeIds(tree, currentCollectionId)
    );
    currentScopeBps = prepared.filter((bp) =>
      bp.collectionIds.some((cid) => scopeIdSet.has(cid))
    );
  }

  const scopeTotal = currentScopeBps.length;
  const hasChildren =
    tree.length > 1 || (tree.length === 1 && tree[0].children.length > 0);
  const showPanel = scopeTotal >= 20 || hasChildren;

  const kw = query.keyword.trim().toLowerCase();
  const hasItems = query.items.length > 0;
  const hasPurpose = query.purpose !== null;
  const hasTraits = query.traits.length > 0;

  const matchesKeyword = (bp: PreparedBlueprint) =>
    !kw || bp.titleLower.includes(kw);
  const matchesItems = (bp: PreparedBlueprint) =>
    !hasItems || query.items.some((id) => bp.tagsIdSet.has(id));
  const matchesPurpose = (bp: PreparedBlueprint) =>
    !hasPurpose || bp.purpose === query.purpose;
  const matchesTraits = (bp: PreparedBlueprint) =>
    !hasTraits || query.traits.every((t) => bp.tagSet.has(t));

  // 收集当前范围内实际存在的产物、用途、特点
  const itemCounts = new Map<number, number>();
  const purposeCounts = new Map<ListPurpose, number>();
  const traitCounts = new Map<string, number>();

  for (const bp of currentScopeBps) {
    for (const itemId of bp.tagsIdSet) {
      if (!itemCounts.has(itemId)) itemCounts.set(itemId, 0);
    }
    if (bp.purpose && !purposeCounts.has(bp.purpose)) {
      purposeCounts.set(bp.purpose, 0);
    }
    for (const t of bp.tagSet) {
      if (SYSTEM_TRAIT_SET.has(t) && !traitCounts.has(t)) {
        traitCounts.set(t, 0);
      }
    }
  }

  let matchedTotal = 0;

  for (const bp of currentScopeBps) {
    if (!matchesKeyword(bp) || !matchesTraits(bp)) continue;

    const okItems = matchesItems(bp);
    const okPurpose = matchesPurpose(bp);

    // 产物：去掉产物条件，保留用途、特点、关键词
    if (okPurpose) {
      for (const itemId of bp.tagsIdSet) {
        itemCounts.set(itemId, (itemCounts.get(itemId) ?? 0) + 1);
      }
    }

    // 用途：去掉用途条件，保留产物、特点、关键词
    if (okItems && bp.purpose) {
      purposeCounts.set(
        bp.purpose,
        (purposeCounts.get(bp.purpose) ?? 0) + 1
      );
    }

    // 特点（AND 组合）与当前总匹配数：保留全部条件
    if (okItems && okPurpose) {
      matchedTotal++;
      for (const t of bp.tagSet) {
        if (traitCounts.has(t)) {
          traitCounts.set(t, (traitCounts.get(t) ?? 0) + 1);
        }
      }
    }
  }

  // 目录树计数：每个节点按“替换目录为该节点、保留其他条件”计算，同一蓝图只计一次
  const parentOf = new Map<string, string | null>();
  const knownTreeNodes = new Set<string>();
  const indexTree = (nodes: readonly ScopeTreeNode[], parent: string | null) => {
    for (const node of nodes) {
      if (knownTreeNodes.has(node.id)) continue;
      knownTreeNodes.add(node.id);
      parentOf.set(node.id, parent);
      indexTree(node.children, node.id);
    }
  };
  indexTree(tree, null);

  const nodeTotal = new Map<string, number>();
  const nodeCount = new Map<string, number>();
  const nodeHasItems = new Map<string, Set<number>>();
  const nodeHasPurpose = new Set<string>();
  const nodeHasTraits = new Map<string, Set<string>>();
  const nodeHasKeyword = new Set<string>();

  if (knownTreeNodes.size > 0) {
    for (const bp of prepared) {
      const covered = new Set<string>();
      for (const cid of bp.collectionIds) {
        let cur: string | null | undefined = cid;
        while (cur && knownTreeNodes.has(cur) && !covered.has(cur)) {
          covered.add(cur);
          cur = parentOf.get(cur);
        }
      }
      if (covered.size === 0) continue;

      const okKw = matchesKeyword(bp);
      const okItems = matchesItems(bp);
      const okPurpose = matchesPurpose(bp);
      const okTraits = matchesTraits(bp);
      const matched = okKw && okItems && okPurpose && okTraits;

      const matchedItems = hasItems
        ? query.items.filter((id) => bp.tagsIdSet.has(id))
        : [];
      const matchedTraits = hasTraits
        ? query.traits.filter((t) => bp.tagSet.has(t))
        : [];

      for (const nid of covered) {
        nodeTotal.set(nid, (nodeTotal.get(nid) ?? 0) + 1);
        if (matched) {
          nodeCount.set(nid, (nodeCount.get(nid) ?? 0) + 1);
        }
        if (matchedItems.length > 0) {
          let set = nodeHasItems.get(nid);
          if (!set) {
            set = new Set<number>();
            nodeHasItems.set(nid, set);
          }
          for (const id of matchedItems) set.add(id);
        }
        if (hasPurpose && bp.purpose === query.purpose) {
          nodeHasPurpose.add(nid);
        }
        if (matchedTraits.length > 0) {
          let set = nodeHasTraits.get(nid);
          if (!set) {
            set = new Set<string>();
            nodeHasTraits.set(nid, set);
          }
          for (const t of matchedTraits) set.add(t);
        }
        if (kw && okKw) {
          nodeHasKeyword.add(nid);
        }
      }
    }
  }

  const mapFacetTree = (nodes: readonly ScopeTreeNode[]): FacetTreeNode[] =>
    nodes.map((node) => ({
      id: node.id,
      title: node.title,
      isPublic: node.isPublic,
      count: nodeCount.get(node.id) ?? 0,
      total: nodeTotal.get(node.id) ?? 0,
      retained: {
        items: query.items.filter((id) => nodeHasItems.get(node.id)?.has(id)),
        purpose:
          query.purpose !== null && nodeHasPurpose.has(node.id)
            ? query.purpose
            : null,
        traits: query.traits.filter((t) => nodeHasTraits.get(node.id)?.has(t)),
        keyword: kw && nodeHasKeyword.has(node.id) ? query.keyword : "",
      },
      children: mapFacetTree(node.children),
    }));

  const items: FacetItemCount[] = Array.from(itemCounts.entries())
    .sort(([a], [b]) => {
      const ra = itemPanelRank(a);
      const rb = itemPanelRank(b);
      if (ra !== rb) return ra - rb;
      return a - b;
    })
    .map(([itemId, count]) => ({ itemId, count }));

  const purposes: FacetPurposeCount[] = VALID_PURPOSES.filter((p) =>
    purposeCounts.has(p)
  ).map((purpose) => ({
    purpose,
    count: purposeCounts.get(purpose) ?? 0,
  }));

  const traits: FacetTraitCount[] = SYSTEM_TAG_KEYS.filter((t) =>
    traitCounts.has(t)
  ).map((trait) => ({
    trait,
    count: traitCounts.get(trait) ?? 0,
  }));

  return {
    showPanel,
    scopeTotal,
    matchedTotal,
    tree: mapFacetTree(tree),
    ancestors:
      currentCollectionId !== null ? ancestors(tree, currentCollectionId) : [],
    currentCollectionId,
    items,
    purposes,
    traits,
  };
}

/**
 * 切换目录时逐项保留新目录里还有对应内容的条件，去掉没有对应内容的条件；
 * 产物条件被清空且当前为产量排序时，恢复蓝图集默认排序。
 */
export function retainedQueryForNode(
  node: Pick<FacetTreeNode, "count" | "retained">,
  query: ListQuery
): ListQuery {
  if (node.count > 0) {
    return { ...query, page: 1, root: true };
  }
  const nextItems = node.retained.items;
  const nextSort =
    nextItems.length === 0 && query.sort === "product_sort"
      ? defaultSortForScope("collection")
      : query.sort;
  return {
    items: nextItems,
    purpose: node.retained.purpose,
    traits: node.retained.traits,
    keyword: node.retained.keyword,
    sort: nextSort,
    view: query.view,
    page: 1,
    root: true,
  };
}
