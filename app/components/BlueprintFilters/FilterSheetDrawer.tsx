import { useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "~/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "~/components/ui/sheet";
import { Spinner } from "~/components/ui/spinner";
import type { TagDef } from "~/utils/blueprint-tag";
import { formatCount } from "~/utils/card-summary";
import { clearAll, countActiveFilters } from "~/utils/filter-actions";
import { useLocale } from "~/utils/i18n";
import { toSearch, type ListQuery, type ListSort } from "~/utils/list-query";
import { Filters } from "./Filters";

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

export function FilterSheetDrawer({
  open,
  onOpenChange,
  query,
  total,
  selectedTags,
  onApply,
  prevSort = null,
  countUrl = defaultCountUrl,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  query: ListQuery;
  total: number;
  selectedTags?: readonly TagDef[];
  onApply: (next: ListQuery) => void;
  prevSort?: ListSort | null;
  countUrl?: (draft: ListQuery) => string;
  children?: ReactNode;
}) {
  const { t } = useTranslation("filter");
  const locale = useLocale();

  const [draft, setDraft] = useState<ListQuery>(query);
  const [fetched, setFetched] = useState<FetchedCount | null>(null);
  const [wasOpen, setWasOpen] = useState(open);

  if (open && !wasOpen) {
    setWasOpen(true);
    setDraft(query);
    setFetched(null);
  } else if (!open && wasOpen) {
    setWasOpen(false);
  }

  const draftActiveCount = countActiveFilters(draft);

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
    onOpenChange(false);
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
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="overflow-hidden p-0">
        <SheetHeader className="shrink-0 border-b">
          <SheetTitle>{t("sheet_title")}</SheetTitle>
        </SheetHeader>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 md:px-5">
          {open &&
            (children ?? (
              <Filters
                query={draft}
                selectedTags={selectedTags}
                prevSort={prevSort}
                onChange={setDraft}
              />
            ))}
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
