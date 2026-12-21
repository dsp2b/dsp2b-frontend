import type { collection } from "@prisma/client";

export interface TreeNode {
  key: string;
  label: string;
  value: string;
  children?: TreeNode[];
}

export type CollectionTree = collection & {
  children?: CollectionTree[];
};

// 摊平后的一行：path 是从最上层到自己的标题，用来显示“上级 / 下级”
export interface FlatCollection {
  id: string;
  title: string;
  path: string[];
  depth: number;
}

export const buildCollectionTree = (all: collection[]) => {
  const byId = new Map<string, collection>();
  all.forEach((val) => {
    byId.set(val.id, val);
  });
  const childrenOf = new Map<string, collection[]>();
  const hasParent = new Set<string>();
  all.forEach((val) => {
    // 上级不存在或指向自己的节点当作顶层，否则在旧数据里会整支消失
    if (val.parent_id && val.parent_id !== val.id && byId.has(val.parent_id)) {
      hasParent.add(val.id);
      const nodes = childrenOf.get(val.parent_id);
      if (!nodes) {
        childrenOf.set(val.parent_id, [val]);
      } else {
        nodes.push(val);
      }
    }
  });

  const tree: CollectionTree[] = [];
  const placed = new Set<string>();
  // 逐层放入并记录已放过的节点：互相成环的旧数据在回到起点时停下，起点留在顶层
  // 叶子不写 children，旧发布页靠它判断是否展开
  const place = (val: collection, children: CollectionTree[]) => {
    if (placed.has(val.id)) {
      return;
    }
    placed.add(val.id);
    const node: CollectionTree = { ...val };
    children.push(node);
    const kids = childrenOf.get(val.id);
    if (kids) {
      node.children = [];
      kids.forEach((child) => place(child, node.children!));
    }
  };
  all.forEach((val) => {
    if (!hasParent.has(val.id)) {
      place(val, tree);
    }
  });
  all.forEach((val) => place(val, tree));

  return tree;
};

export function expandedTreeKey(
  tree: CollectionTree[],
  layer: number
): string[] {
  if (typeof localStorage !== "undefined") {
    const key = localStorage.getItem("expandedTreeKey");
    if (key) {
      return JSON.parse(key);
    }
  }
  const keys: string[] = [];
  tree.forEach((val) => {
    if (val.children) {
      keys.push(val.id);
      if (layer > 1) {
        keys.push(...expandedTreeKey(val.children, layer - 1));
      }
    }
  });
  return keys;
}

export function buildSelectTree(tree: CollectionTree[]) {
  const treeData: TreeNode[] = [];
  const dfs = (node: CollectionTree, parent?: TreeNode) => {
    const data: TreeNode = {
      key: node.id,
      label: node.title,
      value: node.id,
      children: [],
    };
    if (parent) {
      parent.children!.push(data);
    } else {
      treeData.push(data);
    }
    if (node.children) {
      node.children.forEach((val) => {
        dfs(val, data);
      });
    }
  };
  tree.forEach((val) => {
    dfs(val as unknown as CollectionTree);
  });
  return treeData;
}

// 按树的顺序摊平；旧数据可能成环，所以放过一次的节点不再放
export function flattenTree(tree: CollectionTree[]): FlatCollection[] {
  const list: FlatCollection[] = [];
  const seen = new Set<string>();
  const walk = (node: CollectionTree, ancestors: string[]) => {
    if (seen.has(node.id)) {
      return;
    }
    seen.add(node.id);
    const path = [...ancestors, node.title];
    list.push({ id: node.id, title: node.title, path, depth: ancestors.length });
    (node.children ?? []).forEach((child) => walk(child, path));
  };
  tree.forEach((node) => walk(node, []));
  return list;
}

export function descendantIds(tree: CollectionTree[], id: string): string[] {
  const ids: string[] = [];
  const walked = new Set<string>();
  const collected = new Set<string>([id]);
  let found = false;
  const collect = (node: CollectionTree) => {
    (node.children ?? []).forEach((child) => {
      // 成环的旧数据会走回起点，起点不算自己的下级
      if (collected.has(child.id)) {
        return;
      }
      collected.add(child.id);
      ids.push(child.id);
      collect(child);
    });
  };
  const walk = (node: CollectionTree) => {
    if (found || walked.has(node.id)) {
      return;
    }
    walked.add(node.id);
    if (node.id === id) {
      found = true;
      collect(node);
      return;
    }
    (node.children ?? []).forEach(walk);
  };
  tree.forEach(walk);
  return ids;
}

// 能作为 currentId 上级的节点：整棵树去掉它自己（下级随之去掉）
export function selectableParents(
  tree: CollectionTree[],
  currentId: string
): CollectionTree[] {
  const drop = (nodes: CollectionTree[]): CollectionTree[] =>
    nodes
      .filter((node) => node.id !== currentId)
      .map((node) => {
        const copy: CollectionTree = { ...node };
        delete copy.children;
        const kids = drop(node.children ?? []);
        if (kids.length) {
          copy.children = kids;
        }
        return copy;
      });
  return drop(tree);
}

export function searchCollections<T extends { path: string[] }>(
  list: T[],
  q: string
): T[] {
  const needle = q.trim().toLowerCase();
  if (!needle) {
    return list;
  }
  return list.filter((item) =>
    item.path.some((part) => part.toLowerCase().includes(needle))
  );
}
