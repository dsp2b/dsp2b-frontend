import { useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import { ChevronRight, Lock } from "lucide-react";
import { cn } from "cn";

import { formatCount } from "~/utils/card-summary";
import type { AncestorItem, FacetTreeNode } from "~/utils/collection-scope";
import { useLocale } from "~/utils/i18n";
import {
  defaultSortForScope,
  toSearch,
  type ListQuery,
} from "~/utils/list-query";

const MAX_VISIBLE_SIBLINGS = 10;

export function collectionLinkTarget(
  nodeId: string,
  nodeCount: number,
  query: ListQuery,
  locale: string
): string {
  const base = `/${locale}/collection/${nodeId}`;
  if (nodeCount > 0) {
    const search = toSearch({ ...query, page: 1, root: true }, "collection");
    return `${base}${search}`;
  }
  // 目标目录在当前条件下没有匹配时去掉筛选条件，保留视图与非产量排序，避免空白页闪烁
  const search = toSearch(
    {
      items: [],
      purpose: null,
      traits: [],
      keyword: "",
      sort:
        query.sort === "product_sort"
          ? defaultSortForScope("collection")
          : query.sort,
      view: query.view,
      page: 1,
      root: true,
    },
    "collection"
  );
  return `${base}${search}`;
}

export interface CollectionTreeProps {
  tree: readonly FacetTreeNode[];
  currentId: string | null;
  ancestors: readonly AncestorItem[];
  query: ListQuery;
  className?: string;
  onNavigate?: () => void;
}

export function CollectionTree({
  tree,
  currentId,
  ancestors,
  query,
  className,
  onNavigate,
}: CollectionTreeProps) {
  const { t } = useTranslation("collection");
  const locale = useLocale();
  const treeRef = useRef<HTMLUListElement>(null);

  const ancestorIds = useMemo(
    () => new Set(ancestors.map((a) => a.id)),
    [ancestors]
  );

  // 自动展开当前项、它的所有上级以及有下级的根节点
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => {
    const init = new Set<string>(ancestorIds);
    if (currentId) {
      init.add(currentId);
    }
    if (tree.length === 1 && tree[0].children.length > 0) {
      init.add(tree[0].id);
    }
    return init;
  });

  const [prevFocusKey, setPrevFocusKey] = useState(
    `${currentId ?? ""}:${ancestors.map((a) => a.id).join(",")}`
  );
  const focusKey = `${currentId ?? ""}:${ancestors.map((a) => a.id).join(",")}`;
  if (prevFocusKey !== focusKey) {
    setPrevFocusKey(focusKey);
    const next = new Set(expandedIds);
    let changed = false;
    for (const id of currentId ? [...ancestorIds, currentId] : ancestorIds) {
      if (!next.has(id)) {
        next.add(id);
        changed = true;
      }
    }
    if (tree.length === 1 && tree[0].children.length > 0 && !next.has(tree[0].id)) {
      next.add(tree[0].id);
      changed = true;
    }
    if (changed) {
      setExpandedIds(next);
    }
  }

  const [expandedSiblingGroups, setExpandedSiblingGroups] = useState<Set<string>>(
    () => new Set()
  );

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const toggleSiblingGroup = (groupKey: string) => {
    setExpandedSiblingGroups((prev) => {
      const next = new Set(prev);
      if (next.has(groupKey)) {
        next.delete(groupKey);
      } else {
        next.add(groupKey);
      }
      return next;
    });
  };

  const focusNodeLink = (nodeId: string) => {
    const el = treeRef.current?.querySelector<HTMLAnchorElement>(
      `a[data-tree-id="${CSS.escape(nodeId)}"]`
    );
    el?.focus();
  };

  const handleKeyDown = (
    e: React.KeyboardEvent<HTMLAnchorElement>,
    node: FacetTreeNode,
    parentId: string | null
  ) => {
    const container = treeRef.current;
    if (!container) return;

    const links = Array.from(
      container.querySelectorAll<HTMLAnchorElement>("a[data-tree-id]")
    );
    const idx = links.indexOf(e.currentTarget);
    if (idx === -1) return;

    switch (e.key) {
      case "ArrowDown": {
        e.preventDefault();
        links[Math.min(links.length - 1, idx + 1)]?.focus();
        break;
      }
      case "ArrowUp": {
        e.preventDefault();
        links[Math.max(0, idx - 1)]?.focus();
        break;
      }
      case "ArrowRight": {
        if (node.children.length > 0) {
          e.preventDefault();
          if (!expandedIds.has(node.id)) {
            toggleExpand(node.id);
          } else {
            focusNodeLink(node.children[0].id);
          }
        }
        break;
      }
      case "ArrowLeft": {
        if (node.children.length > 0 && expandedIds.has(node.id)) {
          e.preventDefault();
          toggleExpand(node.id);
        } else if (parentId) {
          e.preventDefault();
          focusNodeLink(parentId);
        }
        break;
      }
      case "Home": {
        e.preventDefault();
        links[0]?.focus();
        break;
      }
      case "End": {
        e.preventDefault();
        links[links.length - 1]?.focus();
        break;
      }
    }
  };

  const renderSiblingList = (
    nodes: readonly FacetTreeNode[],
    parentId: string | null,
    depth: number
  ) => {
    const groupKey = parentId ?? "__root__";
    const isTruncated =
      nodes.length > MAX_VISIBLE_SIBLINGS && !expandedSiblingGroups.has(groupKey);

    let visibleNodes: readonly FacetTreeNode[] = nodes;
    if (isTruncated) {
      const activeIdx = nodes.findIndex(
        (n) => n.id === currentId || ancestorIds.has(n.id)
      );
      if (activeIdx >= MAX_VISIBLE_SIBLINGS) {
        visibleNodes = [
          ...nodes.slice(0, MAX_VISIBLE_SIBLINGS - 1),
          nodes[activeIdx],
        ];
      } else {
        visibleNodes = nodes.slice(0, MAX_VISIBLE_SIBLINGS);
      }
    }

    const remaining = nodes.length - MAX_VISIBLE_SIBLINGS;

    return (
      <>
        {visibleNodes.map((node) => {
          const hasChildren = node.children.length > 0;
          const isExpanded = hasChildren && expandedIds.has(node.id);
          const isCurrent = node.id === currentId;
          const href = collectionLinkTarget(node.id, node.count, query, locale);

          return (
            <li
              key={node.id}
              role="treeitem"
              aria-expanded={hasChildren ? isExpanded : undefined}
              aria-selected={isCurrent}
              className="list-none"
            >
              <div
                className={cn(
                  "flex items-center rounded-md transition-colors",
                  isCurrent
                    ? "bg-secondary text-secondary-foreground"
                    : "hover:bg-muted/70"
                )}
                style={{ paddingLeft: `${depth * 14}px` }}
              >
                {hasChildren ? (
                  <button
                    type="button"
                    tabIndex={-1}
                    onClick={() => toggleExpand(node.id)}
                    aria-expanded={isExpanded}
                    aria-label={
                      isExpanded
                        ? t("folder_collapse", { title: node.title })
                        : t("folder_expand", { title: node.title })
                    }
                    className="inline-flex size-7 shrink-0 items-center justify-center rounded text-muted-foreground hover:text-foreground max-md:size-11"
                  >
                    <ChevronRight
                      className={cn(
                        "size-3.5 transition-transform",
                        isExpanded && "rotate-90"
                      )}
                      aria-hidden="true"
                    />
                  </button>
                ) : (
                  <span
                    className="inline-block w-7 shrink-0 max-md:w-4"
                    aria-hidden="true"
                  />
                )}

                <Link
                  to={href}
                  data-tree-id={node.id}
                  aria-current={isCurrent ? "page" : undefined}
                  onClick={onNavigate}
                  onKeyDown={(e) => handleKeyDown(e, node, parentId)}
                  className={cn(
                    "flex min-h-9 min-w-0 flex-1 items-center gap-1.5 rounded-md py-1.5 pr-2.5 pl-0.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring max-md:min-h-11",
                    isCurrent
                      ? "font-semibold text-foreground"
                      : node.count === 0
                        ? "text-muted-foreground"
                        : "text-foreground"
                  )}
                >
                  <span className="truncate">{node.title}</span>
                  {!node.isPublic && (
                    <Lock
                      className="size-3.5 shrink-0 text-muted-foreground"
                      aria-label={t("private_badge")}
                    />
                  )}
                  <span
                    className={cn(
                      "ml-auto shrink-0 font-[family-name:var(--font-num)] text-xs tabular-nums",
                      isCurrent ? "text-foreground" : "text-muted-foreground"
                    )}
                  >
                    {formatCount(node.count, locale)}
                  </span>
                </Link>
              </div>

              {hasChildren && isExpanded && (
                <ul role="group" className="m-0 p-0">
                  {renderSiblingList(node.children, node.id, depth + 1)}
                </ul>
              )}
            </li>
          );
        })}

        {nodes.length > MAX_VISIBLE_SIBLINGS && (
          <li role="none" className="list-none">
            <button
              type="button"
              onClick={() => toggleSiblingGroup(groupKey)}
              style={{ paddingLeft: `${depth * 14 + 28}px` }}
              className="inline-flex min-h-8 items-center py-1 pr-2 text-xs font-medium text-primary hover:underline focus-visible:outline-2 focus-visible:outline-ring max-md:min-h-11"
            >
              {isTruncated
                ? t("folder_show_more", { count: remaining })
                : t("folder_show_less")}
            </button>
          </li>
        )}
      </>
    );
  };

  if (tree.length === 0) return null;

  return (
    <ul
      ref={treeRef}
      role="tree"
      aria-label={t("folders_aria")}
      data-slot="collection-tree"
      className={cn("m-0 flex flex-col gap-0.5 p-0", className)}
    >
      {renderSiblingList(tree, null, 0)}
    </ul>
  );
}
