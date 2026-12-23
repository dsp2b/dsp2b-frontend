import { lazy, Suspense, useContext, useState } from "react";
import {
  Link,
  useLocation,
  useNavigate,
  useNavigation,
  useRevalidator,
} from "react-router";
import { useTranslation } from "react-i18next";
import {
  AlertCircle,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  LayoutGrid,
  List,
  X,
} from "lucide-react";

import { BlueprintCard } from "~/components/BlueprintCard";
import { isSystemTag } from "~/utils/blueprint-tag";
import { TraitIcon } from "~/components/BlueprintCard/TraitIcon";
import { ItemIcon } from "~/components/ItemIcon";
import { PublishButton } from "~/components/layout/account";
import { Button } from "~/components/ui/button";
import { UserContext } from "~/context-manager";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "~/components/ui/empty";
import {
  Pagination,
  PaginationContent,
  PaginationEllipsis,
  PaginationItem,
} from "~/components/ui/pagination";
import { Skeleton } from "~/components/ui/skeleton";
import { Spinner } from "~/components/ui/spinner";
import { ToggleGroup, ToggleGroupItem } from "~/components/ui/toggle-group";

const LazySortSelectMenu = lazy(() =>
  import("./SortSelect").then((m) => ({ default: m.SortSelectMenu }))
);

function preloadSortSelect() {
  void import("./SortSelect");
}
import { formatCount } from "~/utils/card-summary";
import { useLocale } from "~/utils/i18n";
import { itemName } from "~/utils/item-name";
import { pagingTarget } from "~/utils/paging-target";
import {
  defaultSortForScope,
  toSearch,
  type ListQuery,
  type ListScope,
  type ListSort,
} from "~/utils/list-query";
import type { BlueprintListResult } from "~/services/blueprint.server";
import { BlueprintCompareTable } from "./BlueprintCompareTable";

export interface BlueprintResultsProps {
  data: BlueprintListResult;
  scope: ListScope;
  sorts?: readonly ListSort[];
  filterButton?: React.ReactNode;
  error?: string | null;
  onRetry?: () => void;
}

function defaultSortsForScope(
  scope: ListScope,
  hasItems: boolean
): ListSort[] {
  const list: ListSort[] = [];
  if (hasItems) list.push("product_sort");
  if (scope === "collection") list.push("title");
  list.push("latest", "latest_update", "copy", "like", "collection");
  return list;
}

function buildPageNumbers(
  current: number,
  totalPages: number
): Array<number | "ellipsis"> {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }
  const clamped = Math.min(Math.max(1, current), totalPages);
  const pages = new Set<number>([
    1,
    totalPages,
    clamped,
    clamped - 1,
    clamped + 1,
  ]);
  if (clamped <= 3) {
    pages.add(2);
    pages.add(3);
    pages.add(4);
  }
  if (clamped >= totalPages - 2) {
    pages.add(totalPages - 1);
    pages.add(totalPages - 2);
    pages.add(totalPages - 3);
  }
  const sorted = Array.from(pages)
    .filter((p) => p >= 1 && p <= totalPages)
    .sort((a, b) => a - b);

  const result: Array<number | "ellipsis"> = [];
  for (let i = 0; i < sorted.length; i++) {
    if (i > 0 && sorted[i] - sorted[i - 1] > 1) {
      result.push("ellipsis");
    }
    result.push(sorted[i]);
  }
  return result;
}

// 按容器宽度排列：首页左侧有筛选面板，按屏幕宽度定列数会把卡片挤得放不下产物名
const CARD_GRID =
  "grid grid-cols-[repeat(auto-fill,minmax(min(100%,17rem),1fr))] gap-x-5 gap-y-6";

function CardSkeletonGrid() {
  return (
    <div
      className={CARD_GRID}
      aria-busy="true"
    >
      {Array.from({ length: 8 }, (_, idx) => (
        <div key={idx} className="flex flex-col gap-2">
          <Skeleton className="aspect-[3/2] w-full rounded-lg" />
          <Skeleton className="h-5 w-4/5" />
          <Skeleton className="h-7 w-3/4" />
          <Skeleton className="h-4 w-1/2" />
          <div className="mt-1 flex items-center justify-between gap-2">
            <Skeleton className="h-6 w-24" />
            <Skeleton className="h-8 w-20" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function BlueprintResults({
  data,
  scope,
  sorts,
  filterButton,
  error,
  onRetry,
}: BlueprintResultsProps) {
  const { t } = useTranslation("list");
  const { t: tUi } = useTranslation("ui");
  const locale = useLocale();
  const navigate = useNavigate();
  const navigation = useNavigation();
  const revalidator = useRevalidator();
  const { user } = useContext(UserContext);
  const [sortActivated, setSortActivated] = useState(false);

  const { query, list, total, currentPage, totalPages } = data;
  // 只有列表自己换条件或翻页时显示占位；点进详情等其他页面时保持原样
  const { pathname, search } = useLocation();
  const isNavigating =
    navigation.state === "loading" &&
    navigation.location.pathname === pathname;
  // 翻页时保留原来的卡片和页码，网络慢也看得出点中了哪一页，还能改点别的页
  const turningTo = isNavigating
    ? pagingTarget(search, navigation.location.search)
    : null;
  const isLoading = isNavigating && turningTo === null;
  const selectedItem = query.items[0] ?? null;

  const hasFilters =
    query.items.length > 0 ||
    Boolean(query.purpose) ||
    query.traits.length > 0 ||
    Boolean(query.keyword);

  const sortOptions =
    sorts && sorts.length > 0
      ? Array.from(sorts).filter(
          (s) => s !== "product_sort" || query.items.length > 0
        )
      : defaultSortsForScope(scope, query.items.length > 0);

  const sortSelectItems = sortOptions.map((s) => ({
    value: s,
    label: t(`sort_${s}`),
  }));

  const selectedTagMap = new Map(
    (data.selectedTags ?? []).map((d) => [d.key, d])
  );

  function updateQuery(patch: Partial<ListQuery>) {
    const next: ListQuery = { ...query, ...patch };
    navigate({ search: toSearch(next, scope) });
  }

  function clearAllFilters() {
    updateQuery({
      items: [],
      purpose: null,
      traits: [],
      keyword: "",
      sort:
        query.sort === "product_sort"
          ? defaultSortForScope(scope)
          : query.sort,
      page: 1,
    });
  }

  function removeItem(itemId: number) {
    const nextItems = query.items.filter((id) => id !== itemId);
    updateQuery({
      items: nextItems,
      sort:
        nextItems.length === 0 && query.sort === "product_sort"
          ? defaultSortForScope(scope)
          : query.sort,
      page: 1,
    });
  }

  function removeTrait(trait: string) {
    updateQuery({
      traits: query.traits.filter((tr) => tr !== trait),
      page: 1,
    });
  }

  function handleRetry() {
    if (onRetry) {
      onRetry();
    } else {
      revalidator.revalidate();
    }
  }

  const pageBeyondEnd = total > 0 && currentPage > totalPages;
  const showPager = !error && !isLoading && (totalPages > 1 || pageBeyondEnd);
  const pageNumbers = showPager ? buildPageNumbers(currentPage, totalPages) : [];
  const prevPage = Math.min(currentPage - 1, totalPages);
  const nextPage = currentPage + 1;

  return (
    <section
      data-slot="blueprint-results"
      className="flex min-w-0 flex-1 flex-col gap-5"
    >
      {/* 结果栏：数量 + 已选条件芯片 + 排序 + 视图切换 */}
      <div className="flex flex-wrap items-center gap-2.5 md:gap-3">
        {scope === "home" ? (
          <h1 className="text-lg font-semibold leading-tight text-foreground max-md:w-full">
            {isLoading
              ? t("loading_results")
              : t("result_count", { count: formatCount(total, locale) })}
          </h1>
        ) : (
          <h2 className="text-lg font-semibold leading-tight text-foreground max-md:w-full">
            {isLoading
              ? t("loading_results")
              : t("result_count", { count: formatCount(total, locale) })}
          </h2>
        )}

        {hasFilters && (
          <div className="flex flex-wrap items-center gap-2">
            {query.items.map((itemId) => {
              const name = itemName(itemId, locale);
              return (
                <span
                  key={`item-${itemId}`}
                  className="inline-flex h-9 items-center gap-1.5 rounded-md bg-secondary pl-2 pr-1 text-sm text-secondary-foreground max-md:h-11"
                >
                  <ItemIcon id={itemId} size={18} />
                  <span className="max-w-[140px] truncate">{name}</span>
                  <button
                    type="button"
                    onClick={() => removeItem(itemId)}
                    aria-label={t("remove_filter", { label: name })}
                    className="inline-flex size-7 items-center justify-center rounded hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring max-md:size-9"
                  >
                    <X className="size-3.5" aria-hidden="true" />
                  </button>
                </span>
              );
            })}

            {query.purpose && (
              <span className="inline-flex h-9 items-center gap-1.5 rounded-md bg-secondary pl-2.5 pr-1 text-sm text-secondary-foreground max-md:h-11">
                <span>{t(`purpose_${query.purpose}`)}</span>
                <button
                  type="button"
                  onClick={() => updateQuery({ purpose: null, page: 1 })}
                  aria-label={t("remove_filter", {
                    label: t(`purpose_${query.purpose}`),
                  })}
                  className="inline-flex size-7 items-center justify-center rounded hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring max-md:size-9"
                >
                  <X className="size-3.5" aria-hidden="true" />
                </button>
              </span>
            )}

            {query.traits.map((trait) => {
              const label = isSystemTag(trait)
                ? t(`trait_${trait}`)
                : selectedTagMap.get(trait)?.name ?? trait;
              return (
                <span
                  key={`trait-${trait}`}
                  className="inline-flex h-9 items-center gap-1.5 rounded-md bg-secondary pl-2.5 pr-1 text-sm text-secondary-foreground max-md:h-11"
                >
                  <TraitIcon trait={trait} className="size-3.5" />
                  <span>{label}</span>
                  <button
                    type="button"
                    onClick={() => removeTrait(trait)}
                    aria-label={t("remove_filter", { label })}
                    className="inline-flex size-7 items-center justify-center rounded hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring max-md:size-9"
                  >
                    <X className="size-3.5" aria-hidden="true" />
                  </button>
                </span>
              );
            })}

            {query.keyword && (
              <span className="inline-flex h-9 items-center gap-1.5 rounded-md bg-secondary pl-2.5 pr-1 text-sm text-secondary-foreground max-md:h-11">
                <span className="max-w-[160px] truncate">
                  {t("chip_keyword", { keyword: query.keyword })}
                </span>
                <button
                  type="button"
                  onClick={() => updateQuery({ keyword: "", page: 1 })}
                  aria-label={t("remove_filter", { label: query.keyword })}
                  className="inline-flex size-7 items-center justify-center rounded hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring max-md:size-9"
                >
                  <X className="size-3.5" aria-hidden="true" />
                </button>
              </span>
            )}

            <Button
              type="button"
              variant="link"
              size="sm"
              onClick={clearAllFilters}
              className="px-1.5"
            >
              {t("clear_all")}
            </Button>
          </div>
        )}

        <div className="ml-auto flex flex-wrap items-center gap-2 max-md:ml-0 max-md:w-full">
          {filterButton}

          {(() => {
            const currentLabel =
              sortSelectItems.find((item) => item.value === query.sort)?.label ??
              "";
            const triggerFallback = (
              <button
                type="button"
                data-slot="select-trigger"
                data-size="default"
                aria-label={t("sort_label")}
                aria-haspopup="listbox"
                aria-expanded={false}
                onMouseEnter={preloadSortSelect}
                onFocus={preloadSortSelect}
                onClick={() => setSortActivated(true)}
                className="flex w-fit min-w-[132px] max-md:flex-1 items-center justify-between gap-1.5 rounded-lg border border-input bg-card py-2 pr-2 pl-2.5 text-sm whitespace-nowrap transition-colors outline-none select-none hover:border-ring focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 h-9 max-md:h-11 dark:hover:bg-input/50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4"
              >
                <span
                  data-slot="select-value"
                  className="flex flex-1 text-left line-clamp-1 items-center gap-1.5"
                >
                  {currentLabel}
                </span>
                <ChevronDown
                  className="pointer-events-none size-4 text-muted-foreground"
                  aria-hidden="true"
                />
              </button>
            );
            if (!sortActivated) return triggerFallback;
            return (
              <Suspense fallback={triggerFallback}>
                <LazySortSelectMenu
                  items={sortSelectItems}
                  value={query.sort}
                  ariaLabel={t("sort_label")}
                  defaultOpen
                  onValueChange={(value) => updateQuery({ sort: value, page: 1 })}
                />
              </Suspense>
            );
          })()}

          <ToggleGroup
            variant="outline"
            spacing={0}
            value={[query.view]}
            onValueChange={(vals) => {
              const next = vals[0];
              if (next === "cards" || next === "compare") {
                updateQuery({ view: next });
              }
            }}
            aria-label={t("view_label")}
          >
            <ToggleGroupItem
              value="cards"
              aria-label={t("view_cards")}
              className="gap-1.5 px-3 max-md:px-3"
            >
              <LayoutGrid className="size-4" aria-hidden="true" />
              <span className="max-md:sr-only">{t("view_cards")}</span>
            </ToggleGroupItem>
            <ToggleGroupItem
              value="compare"
              aria-label={t("view_compare")}
              className="gap-1.5 px-3 max-md:px-3"
            >
              <List className="size-4" aria-hidden="true" />
              <span className="max-md:sr-only">{t("view_compare")}</span>
            </ToggleGroupItem>
          </ToggleGroup>
        </div>
      </div>

      {/* 主体：出错 / 加载中 / 超出末页 / 空结果 / 卡片或对比列表 */}
      {error ? (
        <Empty className="py-16">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <AlertCircle className="size-5 text-destructive" aria-hidden="true" />
            </EmptyMedia>
            <EmptyTitle className="text-lg">{t("error_title")}</EmptyTitle>
            <EmptyDescription>{error || t("error_desc")}</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button type="button" onClick={handleRetry}>
              {t("reload")}
            </Button>
          </EmptyContent>
        </Empty>
      ) : isLoading ? (
        <CardSkeletonGrid />
      ) : pageBeyondEnd ? (
        <Empty className="py-16">
          <EmptyHeader>
            <EmptyTitle className="text-lg">{t("empty_page_title")}</EmptyTitle>
            <EmptyDescription>
              {t("empty_page_desc", { totalPages })}
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent className="flex-row justify-center">
            <Button
              nativeButton={false}
              render={
                <Link
                  to={{ search: toSearch({ ...query, page: totalPages }, scope) }}
                />
              }
            >
              {t("back_to_last_page", { page: totalPages })}
            </Button>
          </EmptyContent>
        </Empty>
      ) : list.length === 0 ? (
        <Empty className="py-16">
          <EmptyHeader>
            {selectedItem !== null && (
              <EmptyMedia>
                <ItemIcon id={selectedItem} size={56} />
              </EmptyMedia>
            )}
            <EmptyTitle className="text-lg">
              {selectedItem !== null
                ? t("empty_for_item", {
                    item: itemName(selectedItem, locale),
                  })
                : hasFilters
                  ? t("empty_filtered")
                  : t("empty_all")}
            </EmptyTitle>
            {/* 邀请发布只放在全站列表；别人的主页和蓝图集里没有蓝图时不劝访客发布 */}
            {(hasFilters || scope === "home") && (
              <EmptyDescription>
                {hasFilters ? t("empty_hint_filtered") : t("empty_hint_all")}
              </EmptyDescription>
            )}
          </EmptyHeader>
          <EmptyContent className="flex-row flex-wrap justify-center gap-2.5">
            {hasFilters && (
              <Button type="button" variant="outline" onClick={clearAllFilters}>
                {t("clear_filters")}
              </Button>
            )}
            {scope === "home" && (
              <PublishButton locale={locale} isLoggedIn={Boolean(user)} />
            )}
          </EmptyContent>
        </Empty>
      ) : query.view === "compare" ? (
        <div aria-busy={turningTo !== null} className="paging-content">
          <BlueprintCompareTable list={list} selectedItem={selectedItem} />
        </div>
      ) : (
        <div
          aria-busy={turningTo !== null}
          className={`${CARD_GRID} paging-content`}
        >
          {list.slice(0, 4).map((bp, idx) => (
            <BlueprintCard
              key={bp.id}
              blueprint={bp}
              selectedItem={selectedItem}
              priority={idx === 0}
              t={t}
              className={idx >= 2 ? "cv-auto-card-mobile" : undefined}
            />
          ))}
          {/* 首屏以下卡片按小批次包裹 Suspense，允许 React 19 并发水合在批次间让出主线程；
              手机从第 3 张、桌面从第 7 张起启用 content-visibility: auto 跳过屏外卡片样式与中文排版 */}
          {Array.from(
            { length: Math.ceil(Math.max(0, list.length - 4) / 6) },
            (_, batchIdx) => {
              const start = 4 + batchIdx * 6;
              const slice = list.slice(start, start + 6);
              return (
                <Suspense key={`cards-batch-${start}`} fallback={null}>
                  {slice.map((bp, offset) => {
                    const globalIdx = start + offset;
                    return (
                      <BlueprintCard
                        key={bp.id}
                        blueprint={bp}
                        selectedItem={selectedItem}
                        t={t}
                        className={
                          globalIdx >= 6
                            ? "cv-auto-card"
                            : "cv-auto-card-mobile"
                        }
                      />
                    );
                  })}
                </Suspense>
              );
            }
          )}
        </div>
      )}

      {/* 分页：全部使用真实链接，超出末页时仍展示最后一页页码 */}
      {showPager && (
        <Pagination className="mt-4">
          <PaginationContent>
            <PaginationItem>
              {currentPage > 1 ? (
                <Button
                  variant="ghost"
                  nativeButton={false}
                  aria-label={tUi("go_to_previous_page")}
                  className="gap-1 pl-2 pr-2.5"
                  render={
                    <Link
                      prefetch="intent"
                      to={{
                        search: toSearch({ ...query, page: prevPage }, scope),
                      }}
                    />
                  }
                >
                  <ChevronLeft className="size-4" aria-hidden="true" />
                  <span className="hidden sm:inline">{tUi("previous")}</span>
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="ghost"
                  disabled
                  aria-label={tUi("go_to_previous_page")}
                  className="gap-1 pl-2 pr-2.5"
                >
                  <ChevronLeft className="size-4" aria-hidden="true" />
                  <span className="hidden sm:inline">{tUi("previous")}</span>
                </Button>
              )}
            </PaginationItem>

            {pageNumbers.map((entry, idx) =>
              entry === "ellipsis" ? (
                <PaginationItem key={`el-${idx}`}>
                  <PaginationEllipsis />
                </PaginationItem>
              ) : (
                <PaginationItem key={entry}>
                  <Button
                    variant={entry === currentPage ? "outline" : "ghost"}
                    size="icon"
                    nativeButton={false}
                    className="font-[family-name:var(--font-num)] font-bold tabular-nums"
                    render={
                      <Link
                        prefetch="intent"
                        aria-label={String(entry)}
                        to={{
                          search: toSearch({ ...query, page: entry }, scope),
                        }}
                        aria-current={
                          entry === currentPage ? "page" : undefined
                        }
                      />
                    }
                  >
                    {entry === turningTo ? (
                      <Spinner aria-hidden="true" />
                    ) : (
                      entry
                    )}
                  </Button>
                </PaginationItem>
              )
            )}

            <PaginationItem>
              {currentPage < totalPages ? (
                <Button
                  variant="ghost"
                  nativeButton={false}
                  aria-label={tUi("go_to_next_page")}
                  className="gap-1 pl-2.5 pr-2"
                  render={
                    <Link
                      prefetch="intent"
                      to={{
                        search: toSearch({ ...query, page: nextPage }, scope),
                      }}
                    />
                  }
                >
                  <span className="hidden sm:inline">{tUi("next")}</span>
                  <ChevronRight className="size-4" aria-hidden="true" />
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="ghost"
                  disabled
                  aria-label={tUi("go_to_next_page")}
                  className="gap-1 pl-2.5 pr-2"
                >
                  <span className="hidden sm:inline">{tUi("next")}</span>
                  <ChevronRight className="size-4" aria-hidden="true" />
                </Button>
              )}
            </PaginationItem>
          </PaginationContent>
        </Pagination>
      )}
    </section>
  );
}
