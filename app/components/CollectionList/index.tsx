import { lazy, Suspense, useEffect, useId, useRef, useState } from "react";
import {
  Link,
  useLocation,
  useNavigate,
  useNavigation,
  useRevalidator,
} from "react-router";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import {
  AlertCircle,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FolderOpen,
  Lock,
  Plus,
  Search,
  ThumbsUp,
  X,
} from "lucide-react";
import { cn } from "cn";

import { Cover } from "~/components/Cover";
import { UserAvatar } from "~/components/UserAvatar";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "~/components/ui/empty";
import { Label } from "~/components/ui/label";
import {
  Pagination,
  PaginationContent,
  PaginationEllipsis,
  PaginationItem,
} from "~/components/ui/pagination";
import { Skeleton } from "~/components/ui/skeleton";
import { Spinner } from "~/components/ui/spinner";
import { Switch } from "~/components/ui/switch";
import type {
  CollectionCoverPreview,
  CollectionListItem,
  CollectionListResult,
  CollectionListSort,
} from "~/services/collection.server";
import { formatCount } from "~/utils/card-summary";
import { useLocale } from "~/utils/i18n";
import { pagingTarget } from "~/utils/paging-target";

const LazyCollectionSortSelectMenu = lazy(() =>
  import("./CollectionSortSelect").then((m) => ({
    default: m.CollectionSortSelectMenu,
  }))
);

function preloadCollectionSortSelect() {
  void import("./CollectionSortSelect");
}

const dateFormatters = new Map<string, Intl.DateTimeFormat>();

function getDateFormatter(locale: string): Intl.DateTimeFormat {
  let fmt = dateFormatters.get(locale);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat(locale, { dateStyle: "medium" });
    dateFormatters.set(locale, fmt);
  }
  return fmt;
}

export type { CollectionListItem, CollectionListResult };

export interface CollectionListProps {
  data: CollectionListResult;
  showHeader?: boolean;
  showCreateButton?: boolean;
  error?: string | null;
  onRetry?: () => void;
}

function formatDate(iso: string, locale: string): string {
  try {
    return getDateFormatter(locale).format(new Date(iso));
  } catch {
    return iso.slice(0, 10);
  }
}

function buildSearch(
  currentSearch: string,
  updates: Record<string, string | number | null | undefined>
): string {
  const params = new URLSearchParams(currentSearch);
  for (const [key, val] of Object.entries(updates)) {
    if (val === null || val === undefined || val === "") {
      params.delete(key);
    } else {
      params.set(key, String(val));
    }
  }
  const qs = params.toString();
  return qs ? `?${qs}` : "";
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

function CollectionMosaic({ covers }: { covers: CollectionCoverPreview[] }) {
  const count = covers.length;

  if (count === 0) {
    return (
      <div
        data-slot="collection-mosaic"
        data-count={0}
        className="relative flex aspect-[2/1] w-full items-center justify-center overflow-hidden rounded-lg border border-border/70 bg-muted/60"
      >
        <FolderOpen
          className="size-10 text-muted-foreground/35"
          strokeWidth={1.5}
          aria-hidden="true"
        />
      </div>
    );
  }

  if (count === 1) {
    const only = covers[0];
    return (
      <div
        data-slot="collection-mosaic"
        data-count={1}
        className="relative aspect-[2/1] w-full overflow-hidden rounded-lg border border-border/70 bg-muted/40"
      >
        <Cover
          sources={only.sources}
          title={only.title}
          decorative
          className="aspect-auto! h-full w-full"
        />
      </div>
    );
  }

  if (count === 2) {
    return (
      <div
        data-slot="collection-mosaic"
        data-count={2}
        className="relative grid aspect-[2/1] w-full grid-cols-2 gap-[3px] overflow-hidden rounded-lg border border-border/70 bg-border/40"
      >
        {covers.slice(0, 2).map((c) => (
          <div key={c.id} className="relative min-h-0 overflow-hidden">
            <Cover
              sources={c.sources}
              title={c.title}
              decorative
              className="aspect-auto! h-full w-full"
            />
          </div>
        ))}
      </div>
    );
  }

  const [first, second, third] = covers;
  return (
    <div
      data-slot="collection-mosaic"
      data-count={3}
      className="relative grid aspect-[2/1] w-full grid-cols-[2fr_1fr] grid-rows-2 gap-[3px] overflow-hidden rounded-lg border border-border/70 bg-border/40"
    >
      <div className="relative row-span-2 min-h-0 overflow-hidden">
        <Cover
          sources={first.sources}
          title={first.title}
          decorative
          className="aspect-auto! h-full w-full"
        />
      </div>
      <div className="relative min-h-0 overflow-hidden">
        <Cover
          sources={second.sources}
          title={second.title}
          decorative
          className="aspect-auto! h-full w-full"
        />
      </div>
      <div className="relative min-h-0 overflow-hidden">
        <Cover
          sources={third.sources}
          title={third.title}
          decorative
          className="aspect-auto! h-full w-full"
        />
      </div>
    </div>
  );
}

function CollectionCard({
  item,
  t,
  className,
}: {
  item: CollectionListItem;
  t: TFunction<"user">;
  className?: string;
}) {
  const locale = useLocale();
  const countText =
    item.blueprint_count === 1
      ? t("blueprint_count_one")
      : t("blueprint_count", {
          count: formatCount(item.blueprint_count, locale),
        });
  const formattedLikes = formatCount(item.like_count, locale);

  return (
    <article
      data-slot="collection-card"
      data-collection-id={item.id}
      className={cn("group relative flex min-w-0 flex-col", className)}
    >
      <div className="rounded-lg transition-shadow group-hover:ring-2 group-hover:ring-ring">
        <CollectionMosaic covers={item.covers} />
      </div>

      <div className="mt-3 flex items-baseline gap-3">
        <h2 className="flex min-w-0 flex-1 items-center gap-1.5 text-base font-semibold leading-snug text-foreground">
          <Link
            to={`/${locale}/collection/${item.id}`}
            className="truncate after:absolute after:inset-0 focus-visible:outline-none group-focus-within:underline"
          >
            {item.title}
          </Link>
          {!item.isPublic && (
            <Badge variant="secondary" className="relative z-10 shrink-0 gap-1">
              <Lock className="size-3" aria-hidden="true" />
              <span>{t("private_badge")}</span>
            </Badge>
          )}
        </h2>
        <span
          data-slot="collection-count"
          className="shrink-0 whitespace-nowrap font-[family-name:var(--font-num)] text-sm tabular-nums text-muted-foreground"
        >
          {countText}
        </span>
      </div>

      <p
        data-slot="collection-summary"
        className="mt-1 line-clamp-2 min-h-[2.5rem] text-sm leading-5 text-muted-foreground"
      >
        {item.summary || t("no_description")}
      </p>

      <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
        <Link
          to={`/${locale}/user/${item.user.id}`}
          className="relative z-10 inline-flex min-h-7 items-center gap-1.5 text-foreground/90 hover:text-foreground hover:underline focus-visible:outline-2 focus-visible:outline-ring max-md:min-h-11"
        >
          <UserAvatar
            id={item.user.id}
            src={item.user.avatar}
            size={22}
          />
          <span className="max-w-[140px] truncate">{item.user.username}</span>
        </Link>

        <span
          className="inline-flex items-center gap-1 font-[family-name:var(--font-num)] tabular-nums"
          aria-label={t("likes_aria", { count: formattedLikes })}
        >
          <ThumbsUp className="size-3.5" aria-hidden="true" />
          <span>{formattedLikes}</span>
        </span>

        <time
          dateTime={item.createtime}
          className="ml-auto whitespace-nowrap"
        >
          {formatDate(item.createtime, locale)}
        </time>
      </div>
    </article>
  );
}

export default function CollectionList({
  data,
  showHeader = false,
  showCreateButton = false,
  error = null,
  onRetry,
}: CollectionListProps) {
  const { t } = useTranslation("user");
  const { t: tUi } = useTranslation("ui");
  const locale = useLocale();
  const location = useLocation();
  const navigate = useNavigate();
  const navigation = useNavigation();
  const revalidator = useRevalidator();
  const rootSwitchId = useId();
  const [sortActivated, setSortActivated] = useState(false);

  const isNavigating =
    navigation.state === "loading" &&
    navigation.location.pathname === location.pathname;
  // 翻页时保留原来的卡片和页码，换条件才换成占位
  const turningTo = isNavigating
    ? pagingTarget(location.search, navigation.location.search)
    : null;
  const isLoading = isNavigating && turningTo === null;

  // 搜索框草稿，避免正在输入时被自己提交回来的旧值覆盖
  const [draft, setDraft] = useState(data.keyword);
  const [prevKeyword, setPrevKeyword] = useState(data.keyword);
  const [committed, setCommitted] = useState(data.keyword);
  if (prevKeyword !== data.keyword) {
    setPrevKeyword(data.keyword);
    if (data.keyword !== committed) {
      setCommitted(data.keyword);
      setDraft(data.keyword);
    }
  }
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchRef = useRef(location.search);
  useEffect(() => {
    searchRef.current = location.search;
  }, [location.search]);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const commitKeyword = (next: string) => {
    const trimmed = next.trim();
    if (trimmed === committed) return;
    setCommitted(trimmed);
    navigate(
      {
        search: buildSearch(searchRef.current, {
          keyword: trimmed || null,
          page: null,
        }),
      },
      { replace: true }
    );
  };

  const scheduleKeyword = (next: string) => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      commitKeyword(next);
    }, 250);
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    commitKeyword(draft);
  };

  const handleSearchClear = () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setDraft("");
    commitKeyword("");
  };

  const sortItems: Array<{ value: CollectionListSort; label: string }> = [
    { value: "like", label: t("sort_like") },
    { value: "latest", label: t("sort_latest") },
  ];

  const handleSortChange = (value: string | null) => {
    if (!value) return;
    navigate({
      search: buildSearch(location.search, {
        sort: value === "like" ? null : value,
        page: null,
      }),
    });
  };

  const handleRootToggle = (checked: boolean) => {
    navigate({
      search: buildSearch(location.search, {
        view: checked ? "root" : null,
        page: null,
      }),
    });
  };

  const handleClearFilters = () => {
    setDraft("");
    setCommitted("");
    navigate({
      search: buildSearch(location.search, {
        keyword: null,
        view: null,
        page: null,
      }),
    });
  };

  const handleRetry = () => {
    if (onRetry) {
      onRetry();
    } else {
      revalidator.revalidate();
    }
  };

  const hasFilters = Boolean(data.keyword) || data.view === "root";
  const pageBeyondEnd = data.total > 0 && data.currentPage > data.totalPages;
  const showPager =
    !error && !isLoading && (data.totalPages > 1 || pageBeyondEnd);
  const pageNumbers = showPager
    ? buildPageNumbers(data.currentPage, data.totalPages)
    : [];
  const prevPage = Math.min(data.currentPage - 1, data.totalPages);
  const nextPage = data.currentPage + 1;

  return (
    <section
      data-slot="collection-list"
      className="flex min-w-0 flex-1 flex-col gap-6"
    >
      {showHeader && (
        <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold tracking-tight text-foreground">
              {t("collections_title")}
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {t("collections_subtitle")}
            </p>
          </div>
          {showCreateButton && (
            <Button
              nativeButton={false}
              className="gap-1.5 max-md:w-full"
              render={<Link to={`/${locale}/create/collection`} />}
            >
              <Plus className="size-4" aria-hidden="true" />
              <span>{t("create_collection")}</span>
            </Button>
          )}
        </header>
      )}

      {/* 工具栏：搜索、只看顶层开关、排序（以及在用户页时的新建按钮） */}
      <div className="flex flex-wrap items-center gap-3">
        <form
          role="search"
          onSubmit={handleSearchSubmit}
          className="relative flex min-w-0 flex-1 items-center sm:max-w-xs"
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
              scheduleKeyword(next);
            }}
            placeholder={t("search_placeholder")}
            aria-label={t("search_aria")}
            autoComplete="off"
            className="h-9 w-full rounded-md border border-input bg-background pr-8 pl-9 text-sm text-foreground placeholder:text-muted-foreground focus-visible:border-ring focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50 max-md:h-11 max-md:text-base"
          />
          {draft && (
            <button
              type="button"
              onClick={handleSearchClear}
              aria-label={t("search_clear")}
              className="absolute right-1.5 inline-flex size-7 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground max-md:size-9"
            >
              <X className="size-3.5" aria-hidden="true" />
            </button>
          )}
        </form>

        <div className="ml-auto flex flex-wrap items-center gap-3 max-md:ml-0 max-md:w-full">
          <div className="flex min-h-9 items-center gap-2 max-md:min-h-11">
            <Switch
              id={rootSwitchId}
              checked={data.view === "root"}
              onCheckedChange={handleRootToggle}
            />
            <Label
              htmlFor={rootSwitchId}
              className="cursor-pointer text-sm font-normal text-foreground"
            >
              {t("only_root")}
            </Label>
          </div>

          {(() => {
            const currentLabel =
              sortItems.find((item) => item.value === data.sort)?.label ?? "";
            const triggerFallback = (
              <button
                type="button"
                data-slot="select-trigger"
                data-size="default"
                aria-label={t("sort_label")}
                aria-haspopup="listbox"
                aria-expanded={false}
                onMouseEnter={preloadCollectionSortSelect}
                onFocus={preloadCollectionSortSelect}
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
                <LazyCollectionSortSelectMenu
                  items={sortItems}
                  value={data.sort}
                  ariaLabel={t("sort_label")}
                  defaultOpen
                  onValueChange={handleSortChange}
                />
              </Suspense>
            );
          })()}

          {!showHeader && showCreateButton && (
            <Button
              nativeButton={false}
              className="gap-1.5 max-md:w-full"
              render={<Link to={`/${locale}/create/collection`} />}
            >
              <Plus className="size-4" aria-hidden="true" />
              <span>{t("create_collection")}</span>
            </Button>
          )}
        </div>
      </div>

      {/* 内容区：错误态 / 加载占位 / 空态 / 卡片网格 */}
      {error ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <AlertCircle className="size-5 text-destructive" aria-hidden="true" />
            </EmptyMedia>
            <EmptyTitle>{t("load_error_title")}</EmptyTitle>
            <EmptyDescription>{error || t("load_error_desc")}</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button type="button" variant="outline" onClick={handleRetry}>
              {t("retry")}
            </Button>
          </EmptyContent>
        </Empty>
      ) : isLoading ? (
        <div
          aria-busy="true"
          className="grid grid-cols-1 gap-x-6 gap-y-8 md:grid-cols-2 min-[75rem]:grid-cols-3"
        >
          {Array.from({ length: 6 }).map((_, idx) => (
            <div key={idx} className="flex flex-col gap-3">
              <Skeleton className="aspect-[2/1] w-full rounded-lg" />
              <div className="flex items-center justify-between gap-3">
                <Skeleton className="h-5 w-3/5" />
                <Skeleton className="h-4 w-16" />
              </div>
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-2/3" />
            </div>
          ))}
        </div>
      ) : data.list.length === 0 ? (
        <Empty className="border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <FolderOpen className="size-5" aria-hidden="true" />
            </EmptyMedia>
            <EmptyTitle>
              {pageBeyondEnd
                ? t("empty_page_title")
                : hasFilters
                  ? t("empty_filtered_title")
                  : t("empty_title")}
            </EmptyTitle>
            <EmptyDescription>
              {pageBeyondEnd
                ? t("empty_page_desc")
                : hasFilters
                  ? t("empty_filtered_desc")
                  : t("empty_desc")}
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            {pageBeyondEnd ? (
              <Button
                variant="outline"
                nativeButton={false}
                render={
                  <Link
                    to={{ search: buildSearch(location.search, { page: null }) }}
                  />
                }
              >
                {t("back_to_first_page")}
              </Button>
            ) : hasFilters ? (
              <Button
                type="button"
                variant="outline"
                onClick={handleClearFilters}
              >
                {t("clear_filters")}
              </Button>
            ) : null}
          </EmptyContent>
        </Empty>
      ) : (
        <div
          data-slot="collection-grid"
          aria-busy={turningTo !== null}
          className="paging-content grid grid-cols-1 gap-x-6 gap-y-8 md:grid-cols-2 min-[75rem]:grid-cols-3"
        >
          {data.list.map((item, idx) => (
            <CollectionCard
              key={item.id}
              item={item}
              t={t}
              className={
                idx >= 6
                  ? "cv-auto-card"
                  : idx >= 2
                    ? "cv-auto-card-mobile"
                    : undefined
              }
            />
          ))}
        </div>
      )}

      {/* 分页 */}
      {showPager && (
        <Pagination className="pt-2">
          <PaginationContent>
            <PaginationItem>
              {data.currentPage > 1 ? (
                <Button
                  variant="ghost"
                  nativeButton={false}
                  aria-label={tUi("go_to_previous_page")}
                  className="gap-1 pl-2"
                  render={
                    <Link
                      prefetch="intent"
                      to={{
                        search: buildSearch(location.search, {
                          page: prevPage <= 1 ? null : prevPage,
                        }),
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
                  className="gap-1 pl-2"
                >
                  <ChevronLeft className="size-4" aria-hidden="true" />
                  <span className="hidden sm:inline">{tUi("previous")}</span>
                </Button>
              )}
            </PaginationItem>

            {pageNumbers.map((p, idx) =>
              p === "ellipsis" ? (
                <PaginationItem key={`ellipsis-${idx}`}>
                  <PaginationEllipsis />
                </PaginationItem>
              ) : (
                <PaginationItem key={p}>
                  <Button
                    variant={p === data.currentPage ? "outline" : "ghost"}
                    size="icon"
                    nativeButton={false}
                    className={cn(
                      "font-[family-name:var(--font-num)] tabular-nums",
                      p === data.currentPage && "border-primary font-semibold"
                    )}
                    render={
                      <Link
                        prefetch="intent"
                        aria-label={String(p)}
                        aria-current={p === data.currentPage ? "page" : undefined}
                        to={{
                          search: buildSearch(location.search, {
                            page: p === 1 ? null : p,
                          }),
                        }}
                      />
                    }
                  >
                    {p === turningTo ? <Spinner aria-hidden="true" /> : p}
                  </Button>
                </PaginationItem>
              )
            )}

            <PaginationItem>
              {data.currentPage < data.totalPages ? (
                <Button
                  variant="ghost"
                  nativeButton={false}
                  aria-label={tUi("go_to_next_page")}
                  className="gap-1 pr-2"
                  render={
                    <Link
                      prefetch="intent"
                      to={{
                        search: buildSearch(location.search, {
                          page: nextPage,
                        }),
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
                  className="gap-1 pr-2"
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
