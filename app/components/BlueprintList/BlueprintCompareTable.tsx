import { lazy, Suspense, useState } from "react";
import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { Copy } from "lucide-react";

import { Cover } from "~/components/Cover";
import { Button } from "~/components/ui/button";

const LazyCopyFallbackDialog = lazy(() =>
  import("~/components/CopyFallback").then((m) => ({
    default: m.CopyFallbackDialog,
  }))
);
import {
  InputSummaryLine,
  OutputSummaryLine,
} from "~/components/BlueprintCard";
import { copyBlueprintCode, notify } from "~/components/BlueprintCard/copy";
import { cardSummary, formatCount } from "~/utils/card-summary";
import { useLocale } from "~/utils/i18n";
import type { BlueprintCardData } from "~/services/blueprint.server";

function formatArea(
  bp: BlueprintCardData,
  t: TFunction<"list">
): string {
  if (bp.area_count && bp.area_count > 1) {
    return t("area_multi", { count: bp.area_count });
  }
  if (bp.area_width && bp.area_height) {
    return t("area_cells", {
      width: bp.area_width,
      height: bp.area_height,
    });
  }
  return "–";
}

function CompareRow({
  bp,
  selectedItem,
}: {
  bp: BlueprintCardData;
  selectedItem: number | null;
}) {
  const { t } = useTranslation("list");
  const locale = useLocale();
  const [copying, setCopying] = useState(false);
  const [fallbackCode, setFallbackCode] = useState<string | null>(null);

  const summary = cardSummary({
    products: bp.products,
    buildings: bp.main_building ? [bp.main_building] : null,
    icons: bp.icon_ids,
    purpose: bp.purpose,
    selectedItem,
    locale,
  });

  const detailUrl = `/${locale}/blueprint/${bp.id}`;
  const areaText = formatArea(bp, t);

  async function handleCopy() {
    if (copying) return;
    setCopying(true);
    try {
      const res = await copyBlueprintCode(bp.id, { version: bp.updatetime });
      if (res.ok) {
        notify.success(t("copy_success"));
      } else if (res.reason === "clipboard") {
        setFallbackCode(res.code);
      } else {
        notify.error(t(`copy_err_${res.reason}`));
      }
    } finally {
      setCopying(false);
    }
  }

  return (
    <tr className="border-b border-border transition-colors hover:bg-card/70 max-md:grid max-md:grid-cols-[84px_minmax(0,1fr)_44px] max-md:items-center max-md:gap-x-3 max-md:gap-y-0.5 max-md:py-3">
      {/* 封面 */}
      <td className="w-[84px] py-2.5 pl-0 pr-3 align-middle max-md:row-span-3 max-md:w-[84px] max-md:self-start max-md:p-0">
        <Link
          to={detailUrl}
          className="block w-[78px] overflow-hidden rounded max-md:w-[84px]"
        >
          <Cover sources={bp.cover_sources} title={bp.title} size="thumb" />
        </Link>
      </td>

      {/* 标题与作者 */}
      <td className="px-3 py-2.5 align-middle max-md:col-start-2 max-md:min-w-0 max-md:p-0">
        <Link
          to={detailUrl}
          className="block truncate font-medium text-foreground hover:text-primary"
          title={bp.title}
        >
          {bp.title}
        </Link>
        <div className="truncate text-xs text-muted-foreground max-md:hidden">
          {bp.user.username}
        </div>
      </td>

      {/* 每分钟产出 */}
      <td className="px-3 py-2.5 align-middle max-md:col-start-2 max-md:min-w-0 max-md:p-0">
        <OutputSummaryLine output={summary.output} compact />
      </td>

      {/* 每分钟需要 */}
      <td className="px-3 py-2.5 align-middle max-md:col-start-2 max-md:min-w-0 max-md:p-0">
        <InputSummaryLine input={summary.input} compact />
      </td>

      {/* 占地：手机隐藏，桌面右对齐 */}
      <td className="whitespace-nowrap px-3 py-2.5 text-right align-middle font-[family-name:var(--font-num)] text-sm font-bold tabular-nums text-foreground max-md:hidden">
        {areaText}
      </td>

      {/* 建筑总数：表格宽度不足时最先隐藏，手机隐藏 */}
      <td className="hidden whitespace-nowrap px-3 py-2.5 text-right align-middle font-[family-name:var(--font-num)] text-sm font-bold tabular-nums text-foreground md:@min-[54rem]:table-cell">
        {bp.building_count > 0 ? formatCount(bp.building_count, locale) : "–"}
      </td>

      {/* 复制按钮 */}
      <td className="py-2.5 pl-3 pr-0 text-right align-middle max-md:col-start-3 max-md:row-span-3 max-md:row-start-1 max-md:p-0">
        <Button
          type="button"
          variant="outline"
          size="sm"
          busy={copying}
          onClick={handleCopy}
          aria-label={t("copy_aria", { title: bp.title, count: bp.copy_count })}
          className="gap-1.5 max-md:size-11 max-md:p-0"
        >
          {!copying && <Copy className="size-3.5" aria-hidden="true" />}
          <span className="max-md:sr-only">{t("copy")}</span>
        </Button>
        {fallbackCode !== null && (
          <Suspense fallback={null}>
            <LazyCopyFallbackDialog
              open
              onOpenChange={(open) => {
                if (!open) setFallbackCode(null);
              }}
              blueprintId={bp.id}
              title={bp.title}
              code={fallbackCode}
              namespace="list"
            />
          </Suspense>
        )}
      </td>
    </tr>
  );
}

export function BlueprintCompareTable({
  list,
  selectedItem = null,
}: {
  list: readonly BlueprintCardData[];
  selectedItem?: number | null;
}) {
  const { t } = useTranslation("list");

  return (
    <div className="@container w-full min-w-0">
      {/* 固定列宽：左侧有筛选面板时可用宽度变窄，内容截断而不是把页面撑宽 */}
      <table className="w-full table-fixed border-collapse text-sm max-md:block">
        <thead className="max-md:hidden">
          <tr className="border-b border-input text-left text-xs font-medium text-muted-foreground">
            <th className="w-[84px] py-2 pl-0 pr-3 font-medium">
              <span className="sr-only">{t("col_cover")}</span>
            </th>
            <th className="whitespace-nowrap px-3 py-2 font-medium">
              {t("col_blueprint")}
            </th>
            <th className="whitespace-nowrap px-3 py-2 font-medium">
              {t("col_outputs")}
            </th>
            <th className="whitespace-nowrap px-3 py-2 font-medium">
              {t("col_inputs")}
            </th>
            <th className="w-36 whitespace-nowrap px-3 py-2 text-right font-medium">
              {t("col_area")}
            </th>
            <th className="hidden w-24 whitespace-nowrap px-3 py-2 text-right font-medium md:@min-[54rem]:table-cell">
              {t("col_buildings")}
            </th>
            <th className="w-24 py-2 pl-3 pr-0 text-right font-medium">
              <span className="sr-only">{t("col_actions")}</span>
            </th>
          </tr>
        </thead>
        <tbody className="max-md:block">
          {list.map((bp) => (
            <CompareRow key={bp.id} bp={bp} selectedItem={selectedItem} />
          ))}
        </tbody>
      </table>
    </div>
  );
}
