import type { collection } from "@prisma/client";
import type { TreeSelectProps } from "antd";

export type TreeNode = NonNullable<TreeSelectProps["treeData"]>[number];

export type CollectionTree = collection & {
  children?: CollectionTree[];
};

export const buildCollectionTree = (all: collection[]) => {
  const tree: CollectionTree[] = [];
  const map = new Map<string, CollectionTree[]>();
  all.forEach((val) => {
    if (val.parent_id) {
      const nodes = map.get(val.parent_id);
      if (!nodes) {
        map.set(val.parent_id, [val]);
      } else {
        nodes.push(val);
      }
    } else {
      tree.push(val);
    }
  });

  const dfs = (node: CollectionTree) => {
    if (!node.children) {
      node.children = [];
    }
    node.children = map.get(node.id);
    node.children?.forEach((val) => {
      dfs(val);
    });
  };
  tree.forEach((val) => {
    dfs(val);
  });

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
