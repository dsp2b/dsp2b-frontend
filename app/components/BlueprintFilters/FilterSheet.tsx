import { lazy, Suspense, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { SlidersHorizontal } from "lucide-react";
import { cn } from "cn";

import { Button } from "~/components/ui/button";
import type { TagDef } from "~/utils/blueprint-tag";
import { countActiveFilters } from "~/utils/filter-actions";
import type { ListQuery, ListSort } from "~/utils/list-query";

const LazyFilterSheetDrawer = lazy(() =>
  import("./FilterSheetDrawer").then((m) => ({ default: m.FilterSheetDrawer }))
);

function preloadFilterSheet() {
  void import("./FilterSheetDrawer");
}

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

/**
 * 筛选抽屉（821–1199px 从右侧滑出，820px 及以下从底部滑出）。
 * 首屏仅渲染触发按钮，交互时再按需加载抽屉与 Base UI Sheet 依赖。
 */
export function FilterSheet({
  query,
  total,
  selectedTags,
  onApply,
  prevSort = null,
  countUrl,
  triggerClassName,
  children,
}: FilterSheetProps) {
  const { t } = useTranslation("filter");
  const [activated, setActivated] = useState(false);
  const [open, setOpen] = useState(false);

  const activeCount = countActiveFilters(query);

  return (
    <>
      <Button
        type="button"
        variant="outline"
        className={cn("gap-1.5", triggerClassName)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={
          activeCount > 0
            ? t("filter_button_active", { count: activeCount })
            : t("filter_button")
        }
        onMouseEnter={preloadFilterSheet}
        onFocus={preloadFilterSheet}
        onClick={() => {
          setActivated(true);
          setOpen(true);
        }}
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
      </Button>

      {activated && (
        <Suspense fallback={null}>
          <LazyFilterSheetDrawer
            open={open}
            onOpenChange={setOpen}
            query={query}
            total={total}
            selectedTags={selectedTags}
            onApply={onApply}
            prevSort={prevSort}
            countUrl={countUrl}
          >
            {children}
          </LazyFilterSheetDrawer>
        </Suspense>
      )}
    </>
  );
}
