import { useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { SlidersHorizontal } from "lucide-react";
import { cn } from "cn";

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
import type { TagDef } from "~/utils/blueprint-tag";
import { formatCount } from "~/utils/card-summary";
import { clearAll, countActiveFilters } from "~/utils/filter-actions";
import { useLocale } from "~/utils/i18n";
import { toSearch, type ListQuery, type ListSort } from "~/utils/list-query";
import { Filters } from "./Filters";

export interface FilterSheetProps {
  query: ListQuery;
  total: number;
  selectedTags?: readonly TagDef[];
  onApply: (next: ListQuery) => void;
  prevSort?: ListSort | null;
  countUrl?: (draft: ListQuery) => string;
  triggerClassName?: string;
  children?: ReactNode;
}

type FetchedCount = {
  search: string;
  status: "ready" | "error";
  total: number;
};

function defaultCountUrl(draft: ListQuery): string {
  const search = toSearch(draft, "home");
  return search
    ? `/web-api/blueprint?action=count&${search.slice(1)}`
    : "/web-api/blueprint?action=count";
}

/**
 * 筛选抽屉（821–1199px 从右侧滑出，820px 及以下从底部滑出）。
 * 抽屉内先维护草稿并实时请求数量，点底部“查看 N 张蓝图”时再由调用方通过 replace 写入地址：
 * 这样连续点选多个条件不会反复刷新列表，且按浏览器后退可以一步离开列表页。
 */
export function FilterSheet({
  query,
  total,
  selectedTags,
  onApply,
  prevSort = null,
  countUrl = defaultCountUrl,
  triggerClassName,
  children,
}: FilterSheetProps) {
  const { t } = useTranslation("filter");
  const locale = useLocale();

  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<ListQuery>(query);
  const [fetched, setFetched] = useState<FetchedCount | null>(null);

  const activeCount = countActiveFilters(query);
  const draftActiveCount = countActiveFilters(draft);

  const handleOpenChange = (nextOpen: boolean) => {
    if (nextOpen) {
      setDraft(query);
      setFetched(null);
    }
    setOpen(nextOpen);
  };

  // 打开状态下草稿每次变动都请求实时数量，新请求发出时取消旧请求
  const querySearch = toSearch(query, "home");
  const draftSearch = toSearch(draft, "home");

  useEffect(() => {
    if (!open || draftSearch === querySearch) return;

    const controller = new AbortController();

    fetch(countUrl(draft), {
      method: "GET",
      signal: controller.signal,
      headers: { Accept: "application/json" },
    })
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const body = (await res.json()) as {
          code?: number;
          data?: { total?: number };
        };
        if (
          body?.code === 0 &&
          typeof body.data?.total === "number" &&
          Number.isFinite(body.data.total)
        ) {
          setFetched({
            search: draftSearch,
            status: "ready",
            total: body.data.total,
          });
        } else {
          setFetched({ search: draftSearch, status: "error", total });
        }
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setFetched({ search: draftSearch, status: "error", total });
      });

    return () => {
      controller.abort();
    };
  }, [open, draft, draftSearch, querySearch, total, countUrl]);

  const countStatus: "ready" | "loading" | "error" =
    draftSearch === querySearch
      ? "ready"
      : fetched && fetched.search === draftSearch
        ? fetched.status
        : "loading";
  const displayTotal =
    draftSearch === querySearch
      ? total
      : fetched && fetched.search === draftSearch
        ? fetched.total
        : total;

  const handleApply = () => {
    setOpen(false);
    onApply(draft);
  };

  const handleClear = () => {
    setDraft((prev) => clearAll(prev, prevSort));
  };

  const applyLabel =
    countStatus === "loading"
      ? t("counting")
      : countStatus === "error"
        ? t("show_results_fallback")
        : displayTotal === 1
          ? t("show_results_one")
          : t("show_results", {
              count: formatCount(displayTotal, locale),
            });

  return (
    <Sheet open={open} onOpenChange={handleOpenChange}>
      <SheetTrigger
        render={
          <Button
            type="button"
            variant="outline"
            className={cn("gap-1.5", triggerClassName)}
            aria-label={
              activeCount > 0
                ? t("filter_button_active", { count: activeCount })
                : t("filter_button")
            }
          />
        }
      >
        <SlidersHorizontal className="size-4" aria-hidden="true" />
        <span>{t("filter_button")}</span>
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
          <SheetTitle>{t("sheet_title")}</SheetTitle>
        </SheetHeader>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 md:px-5">
          {children ?? (
            <Filters
              query={draft}
              selectedTags={selectedTags}
              prevSort={prevSort}
              onChange={setDraft}
            />
          )}
        </div>

        <SheetFooter className="shrink-0 flex-row items-center gap-2.5">
          <Button
            type="button"
            variant="outline"
            disabled={draftActiveCount === 0}
            onClick={handleClear}
            className="min-h-11 px-4 md:min-h-9"
          >
            {t("clear")}
          </Button>
          <Button
            type="button"
            onClick={handleApply}
            aria-busy={countStatus === "loading"}
            className="min-h-11 flex-1 gap-2 md:min-h-9"
          >
            {countStatus === "loading" && (
              <Spinner className="size-4" aria-hidden="true" />
            )}
            <span>{applyLabel}</span>
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
