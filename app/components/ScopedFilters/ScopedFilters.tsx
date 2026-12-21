import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useNavigation } from "react-router";
import { useTranslation } from "react-i18next";
import { Folder, Search, SlidersHorizontal, X } from "lucide-react";
import { cn } from "cn";

import { TraitIcon } from "~/components/BlueprintCard/TraitIcon";
import {
  CollectionTree,
  collectionLinkTarget,
} from "~/components/CollectionTree";
import { ItemIcon } from "~/components/ItemIcon";
import { Button } from "~/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "~/components/ui/sheet";
import { Spinner } from "~/components/ui/spinner";
import { formatCount } from "~/utils/card-summary";
import type { FacetTreeNode, ScopedFacets } from "~/utils/collection-scope";
import {
  clearAll,
  countActiveFilters,
  pickItem,
  setPurpose,
  toggleTrait,
} from "~/utils/filter-actions";
import { useLocale } from "~/utils/i18n";
import { itemName } from "~/utils/item-name";
import type { ListQuery, ListSort } from "~/utils/list-query";

const MAX_VISIBLE_ITEMS = 24;

function flattenTreeNodes(
  nodes: readonly FacetTreeNode[]
): Map<string, FacetTreeNode> {
  const map = new Map<string, FacetTreeNode>();
  const walk = (list: readonly FacetTreeNode[]) => {
    for (const n of list) {
      map.set(n.id, n);
      walk(n.children);
    }
  };
  walk(nodes);
  return map;
}

function ScopeSearchInput({
  scope,
  value,
  onCommit,
  className,
}: {
  scope: "collection" | "user";
  value: string;
  onCommit: (nextKeyword: string) => void;
  className?: string;
}) {
  const { t } = useTranslation("collection");
  const [draft, setDraft] = useState(value);
  const [prevValue, setPrevValue] = useState(value);
  // 自己提交的关键词加载回来时不覆盖输入框，否则加载期间继续输入的字会丢
  const [committed, setCommitted] = useState(value);
  if (prevValue !== value) {
    setPrevValue(value);
    if (value !== committed) {
      setCommitted(value);
      setDraft(value);
    }
  }
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // 延时提交时要用最新的筛选条件，不能用输入那一刻的
  const commitRef = useRef(onCommit);
  useEffect(() => {
    commitRef.current = onCommit;
  });
  const commit = (next: string) => {
    if (next !== committed) {
      setCommitted(next);
      commitRef.current(next);
    }
  };

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const scheduleCommit = (next: string) => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      commit(next.trim());
    }, 250);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    commit(draft.trim());
  };

  const handleClear = () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setDraft("");
    commit("");
  };

  const placeholder =
    scope === "user"
      ? t("search_user_placeholder")
      : t("search_collection_placeholder");

  return (
    <form
      role="search"
      onSubmit={handleSubmit}
      className={cn("relative flex items-center", className)}
    >
      <Search
        className="pointer-events-none absolute left-3 size-4 text-muted-foreground"
        aria-hidden="true"
      />
      <input
        type="search"
        value={draft}
        onChange={(e) => {
          const next = e.target.value;
          setDraft(next);
          scheduleCommit(next);
        }}
        placeholder={placeholder}
        aria-label={t("search_scope_aria")}
        autoComplete="off"
        className="h-9 w-full rounded-md border border-input bg-background pr-8 pl-9 text-sm text-foreground placeholder:text-muted-foreground focus-visible:border-ring focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50 max-md:h-11 max-md:text-base"
      />
      {draft && (
        <button
          type="button"
          onClick={handleClear}
          aria-label={t("search_clear")}
          className="absolute right-1.5 inline-flex size-7 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground max-md:size-9"
        >
          <X className="size-3.5" aria-hidden="true" />
        </button>
      )}
    </form>
  );
}

function ScopedFacetControls({
  scope,
  query,
  facets,
  prevSort,
  onChange,
}: {
  scope: "collection" | "user";
  query: ListQuery;
  facets: ScopedFacets;
  prevSort?: ListSort | null;
  onChange: (next: ListQuery) => void;
}) {
  const { t } = useTranslation("collection");
  const { t: tFilter } = useTranslation("filter");
  const locale = useLocale();

  const [showAllItems, setShowAllItems] = useState(false);
  const [hoveredItemId, setHoveredItemId] = useState<number | null>(null);

  const visibleItems = useMemo(() => {
    if (showAllItems || facets.items.length <= MAX_VISIBLE_ITEMS) {
      return facets.items;
    }
    const base = facets.items.slice(0, MAX_VISIBLE_ITEMS);
    const baseIds = new Set(base.map((i) => i.itemId));
    // 确保已选产物在折叠状态下仍然可见并可取消
    const extras = facets.items.filter(
      (i) => query.items.includes(i.itemId) && !baseIds.has(i.itemId)
    );
    if (extras.length === 0) return base;
    return [
      ...base.slice(0, Math.max(0, MAX_VISIBLE_ITEMS - extras.length)),
      ...extras,
    ];
  }, [facets.items, showAllItems, query.items]);

  const captionItemId = hoveredItemId ?? query.items[0] ?? null;
  const showPurposes = facets.purposes.length > 1;
  const showTraits = facets.traits.length > 0;

  return (
    <div className="flex flex-col gap-6">
      {facets.items.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
            <span>{tFilter("section_product")}</span>
            <span className="font-[family-name:var(--font-num)] text-xs font-normal tabular-nums text-muted-foreground">
              {formatCount(facets.items.length, locale)}
            </span>
          </h2>

          <div
            role="group"
            aria-label={tFilter("grid_aria")}
            className="grid grid-cols-[repeat(auto-fill,minmax(42px,1fr))] gap-1 max-md:grid-cols-[repeat(auto-fill,minmax(50px,1fr))]"
          >
            {visibleItems.map((item) => {
              const active = query.items.includes(item.itemId);
              const disabled = item.count === 0 && !active;
              const name = itemName(item.itemId, locale);

              return (
                <button
                  key={item.itemId}
                  type="button"
                  data-facet-item={item.itemId}
                  aria-pressed={active}
                  aria-label={`${name} (${item.count})`}
                  title={name}
                  disabled={disabled}
                  onMouseEnter={() => setHoveredItemId(item.itemId)}
                  onMouseLeave={() => setHoveredItemId(null)}
                  onFocus={() => setHoveredItemId(item.itemId)}
                  onBlur={() => setHoveredItemId(null)}
                  onClick={() =>
                    onChange(pickItem(query, item.itemId, prevSort, scope))
                  }
                  className={cn(
                    "grid justify-items-center gap-0.5 rounded-md border px-0.5 pt-1.5 pb-1 transition-colors outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50 max-md:min-h-[56px]",
                    active
                      ? "border-primary bg-secondary text-secondary-foreground"
                      : "border-transparent bg-transparent text-foreground hover:bg-muted/80",
                    disabled &&
                      "cursor-default opacity-35 hover:bg-transparent"
                  )}
                >
                  <ItemIcon id={item.itemId} size={32} />
                  <span
                    className={cn(
                      "font-[family-name:var(--font-num)] text-xs leading-tight tabular-nums",
                      active ? "font-semibold text-foreground" : "text-muted-foreground"
                    )}
                  >
                    {formatCount(item.count, locale)}
                  </span>
                </button>
              );
            })}
          </div>

          <p className="min-h-4 text-xs text-muted-foreground">
            {captionItemId !== null
              ? itemName(captionItemId, locale)
              : t("items_hint")}
          </p>

          {facets.items.length > MAX_VISIBLE_ITEMS && (
            <button
              type="button"
              onClick={() => setShowAllItems((v) => !v)}
              className="self-start text-xs font-medium text-primary hover:underline focus-visible:outline-2 focus-visible:outline-ring max-md:min-h-11"
            >
              {showAllItems
                ? t("items_show_less")
                : t("items_show_all", { count: facets.items.length })}
            </button>
          )}
        </section>
      )}

      {showPurposes && (
        <section className="flex flex-col gap-2">
          <h2 className="text-sm font-semibold text-foreground">
            {tFilter("section_purpose")}
          </h2>
          <div
            role="group"
            aria-label={tFilter("section_purpose")}
            className="flex flex-wrap gap-2"
          >
            {facets.purposes.map((p) => {
              const active = query.purpose === p.purpose;
              const disabled = p.count === 0 && !active;
              return (
                <Button
                  key={p.purpose}
                  type="button"
                  variant="outline"
                  size="sm"
                  data-facet-purpose={p.purpose}
                  aria-pressed={active}
                  disabled={disabled}
                  onClick={() => onChange(setPurpose(query, p.purpose))}
                  className={cn(
                    "h-9 gap-1.5 px-3 font-normal max-md:h-11",
                    active &&
                      "border-primary bg-secondary font-medium text-secondary-foreground hover:bg-secondary/80",
                    disabled && "opacity-40"
                  )}
                >
                  <span>{tFilter(`purpose_${p.purpose}`)}</span>
                  <span
                    className={cn(
                      "font-[family-name:var(--font-num)] text-xs tabular-nums",
                      active ? "text-foreground" : "text-muted-foreground"
                    )}
                  >
                    {formatCount(p.count, locale)}
                  </span>
                </Button>
              );
            })}
          </div>
        </section>
      )}

      {showTraits && (
        <section className="flex flex-col gap-2">
          <h2 className="text-sm font-semibold text-foreground">
            {tFilter("section_traits")}
          </h2>
          <div
            role="group"
            aria-label={tFilter("section_traits")}
            className="flex flex-wrap gap-2"
          >
            {facets.traits.map((tr) => {
              const active = query.traits.includes(tr.trait);
              const disabled = tr.count === 0 && !active;
              return (
                <Button
                  key={tr.trait}
                  type="button"
                  variant="outline"
                  size="sm"
                  data-facet-trait={tr.trait}
                  aria-pressed={active}
                  disabled={disabled}
                  onClick={() => onChange(toggleTrait(query, tr.trait))}
                  className={cn(
                    "h-9 gap-1.5 px-3 font-normal max-md:h-11",
                    active &&
                      "border-primary bg-secondary font-medium text-secondary-foreground hover:bg-secondary/80",
                    disabled && "opacity-40"
                  )}
                >
                  <TraitIcon
                    trait={tr.trait}
                    className={cn(
                      "size-4",
                      active ? "text-primary" : "text-muted-foreground"
                    )}
                  />
                  <span>{tFilter(`trait_${tr.trait}`)}</span>
                  <span
                    className={cn(
                      "font-[family-name:var(--font-num)] text-xs tabular-nums",
                      active ? "text-foreground" : "text-muted-foreground"
                    )}
                  >
                    {formatCount(tr.count, locale)}
                  </span>
                </Button>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}

export interface ScopedFiltersProps {
  scope: "collection" | "user";
  query: ListQuery;
  facets: ScopedFacets;
  currentTitle?: string;
  prevSort?: ListSort | null;
  onChange: (next: ListQuery, options?: { replace?: boolean }) => void;
  renderResults: (slots: { filterButton: ReactNode }) => ReactNode;
}

export function ScopedFilters({
  scope,
  query,
  facets,
  currentTitle = "",
  prevSort = null,
  onChange,
  renderResults,
}: ScopedFiltersProps) {
  const { t } = useTranslation("collection");
  const { t: tFilter } = useTranslation("filter");
  const locale = useLocale();
  const navigation = useNavigation();

  const [dirSheetOpen, setDirSheetOpen] = useState(false);
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);

  const isLoading = navigation.state === "loading";
  const activeCount = countActiveFilters(query);
  const hasTree = facets.tree.length > 0;
  const hasFacetControls =
    facets.items.length > 0 ||
    facets.purposes.length > 1 ||
    facets.traits.length > 0;

  const treeNodeMap = useMemo(
    () => flattenTreeNodes(facets.tree),
    [facets.tree]
  );

  const currentFolderCount =
    (facets.currentCollectionId
      ? treeNodeMap.get(facets.currentCollectionId)?.count
      : undefined) ?? facets.matchedTotal;

  const liveCountLabel = isLoading
    ? tFilter("counting")
    : facets.matchedTotal === 1
      ? tFilter("show_results_one")
      : tFilter("show_results", {
          count: formatCount(facets.matchedTotal, locale),
        });

  const handleKeywordCommit = (keyword: string) => {
    onChange({ ...query, keyword, page: 1 }, { replace: true });
  };

  const breadcrumb =
    facets.ancestors.length > 0 ? (
      <nav
        aria-label={t("breadcrumb_aria")}
        data-slot="collection-breadcrumb"
        className="mb-3 flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground"
      >
        {facets.ancestors.map((anc) => {
          const ancNode = treeNodeMap.get(anc.id);
          const href = ancNode
            ? collectionLinkTarget(ancNode, query, locale)
            : `/${locale}/collection/${anc.id}`;
          return (
            <span key={anc.id} className="inline-flex items-center gap-1.5">
              <Link
                to={href}
                className="inline-flex items-center text-muted-foreground hover:text-foreground hover:underline focus-visible:outline-2 focus-visible:outline-ring max-md:min-h-11"
              >
                {anc.title}
              </Link>
              <span aria-hidden="true">/</span>
            </span>
          );
        })}
        <span
          aria-current="page"
          className="inline-flex items-center font-semibold text-foreground max-md:min-h-11"
        >
          {currentTitle}
        </span>
      </nav>
    ) : null;

  // 小范围（不足 20 张且无下级目录）：仅保留搜索、排序与视图切换
  if (!facets.showPanel) {
    return (
      <div data-slot="scoped-filters-small" className="flex flex-col gap-4">
        <ScopeSearchInput
          scope={scope}
          value={query.keyword}
          onCommit={handleKeywordCommit}
          className="w-full max-w-sm"
        />
        {breadcrumb}
        {renderResults({ filterButton: null })}
      </div>
    );
  }

  // 移动端筛选底部面板（复用 Sheet 结构与实时数量）
  const mobileFilterButton = hasFacetControls ? (
    <Sheet open={filterSheetOpen} onOpenChange={setFilterSheetOpen}>
      <SheetTrigger
        render={
          <Button
            type="button"
            variant="outline"
            className="gap-1.5 min-[75rem]:hidden"
            aria-label={
              activeCount > 0
                ? tFilter("filter_button_active", { count: activeCount })
                : tFilter("filter_button")
            }
          />
        }
      >
        <SlidersHorizontal className="size-4" aria-hidden="true" />
        <span>{tFilter("filter_button")}</span>
        {activeCount > 0 && (
          <span
            data-slot="filter-badge"
            className="inline-flex min-w-5 items-center justify-center rounded-full bg-primary px-1.5 font-[family-name:var(--font-num)] text-xs font-bold tabular-nums text-primary-foreground"
          >
            {activeCount}
          </span>
        )}
      </SheetTrigger>

      <SheetContent className="overflow-hidden p-0">
        <SheetHeader className="shrink-0 border-b">
          <SheetTitle>{tFilter("sheet_title")}</SheetTitle>
        </SheetHeader>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 md:px-5">
          <ScopedFacetControls
            scope={scope}
            query={query}
            facets={facets}
            prevSort={prevSort}
            onChange={(next) => onChange(next, { replace: true })}
          />
        </div>

        <SheetFooter className="shrink-0 flex-row items-center gap-2.5">
          <Button
            type="button"
            variant="outline"
            disabled={activeCount === 0}
            onClick={() =>
              onChange(clearAll(query, prevSort, scope), { replace: true })
            }
            className="min-h-11 px-4 md:min-h-9"
          >
            {tFilter("clear")}
          </Button>
          <Button
            type="button"
            onClick={() => setFilterSheetOpen(false)}
            aria-busy={isLoading}
            className="min-h-11 flex-1 gap-2 md:min-h-9"
          >
            {isLoading && <Spinner className="size-4" aria-hidden="true" />}
            <span>{liveCountLabel}</span>
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  ) : null;

  return (
    <div data-slot="scoped-filters" className="flex items-start gap-7">
      {/* 桌面端（>= 1200px）左侧固定筛选栏 */}
      <aside
        aria-label={tFilter("panel_aria")}
        className="hidden w-[296px] shrink-0 min-[75rem]:block"
      >
        <div className="sticky top-20 flex max-h-[calc(100dvh-6rem)] flex-col gap-6 overflow-y-auto pr-2">
          <ScopeSearchInput
            scope={scope}
            value={query.keyword}
            onCommit={handleKeywordCommit}
          />

          {hasTree && (
            <section className="flex flex-col gap-2">
              <h2 className="text-sm font-semibold text-foreground">
                {t("section_folders")}
              </h2>
              <CollectionTree
                tree={facets.tree}
                currentId={facets.currentCollectionId}
                ancestors={facets.ancestors}
                query={query}
              />
            </section>
          )}

          {hasFacetControls && (
            <ScopedFacetControls
              scope={scope}
              query={query}
              facets={facets}
              prevSort={prevSort}
              onChange={(next) => onChange(next)}
            />
          )}
        </div>
      </aside>

      {/* 右侧主结果区 */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* 小于 1200px：结果上方显示范围搜索框与目录按钮 */}
        <div className="mb-4 flex flex-col gap-2.5 sm:flex-row sm:items-center min-[75rem]:hidden">
          <ScopeSearchInput
            scope={scope}
            value={query.keyword}
            onCommit={handleKeywordCommit}
            className="flex-1"
          />

          {hasTree && (
            <Sheet open={dirSheetOpen} onOpenChange={setDirSheetOpen}>
              <SheetTrigger
                render={
                  <Button
                    type="button"
                    variant="outline"
                    aria-label={t("folder_button_aria", {
                      title: currentTitle,
                    })}
                    className="h-11 w-full justify-start gap-2 sm:w-auto sm:max-w-[240px] md:h-9"
                  />
                }
              >
                <Folder className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                <span className="truncate">
                  {currentTitle || t("section_folders")}
                </span>
                <span className="ml-auto shrink-0 font-[family-name:var(--font-num)] text-xs tabular-nums text-muted-foreground">
                  {formatCount(currentFolderCount, locale)}
                </span>
              </SheetTrigger>

              <SheetContent className="overflow-hidden p-0">
                <SheetHeader className="shrink-0 border-b">
                  <SheetTitle>{t("folder_sheet_title")}</SheetTitle>
                </SheetHeader>

                <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 md:px-5">
                  <CollectionTree
                    tree={facets.tree}
                    currentId={facets.currentCollectionId}
                    ancestors={facets.ancestors}
                    query={query}
                  />
                </div>

                <SheetFooter className="shrink-0">
                  <Button
                    type="button"
                    onClick={() => setDirSheetOpen(false)}
                    aria-busy={isLoading}
                    className="min-h-11 w-full gap-2 md:min-h-9"
                  >
                    {isLoading && (
                      <Spinner className="size-4" aria-hidden="true" />
                    )}
                    <span>{liveCountLabel}</span>
                  </Button>
                </SheetFooter>
              </SheetContent>
            </Sheet>
          )}
        </div>

        {breadcrumb}

        {renderResults({ filterButton: mobileFilterButton })}
      </div>
    </div>
  );
}
