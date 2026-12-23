import { lazy, Suspense, useMemo, useState } from "react";
import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { Copy, ThumbsUp } from "lucide-react";
import { cn } from "cn";

import { Cover } from "~/components/Cover";
import { ItemIcon } from "~/components/ItemIcon";
import { UserAvatar } from "~/components/UserAvatar";
import { Spinner } from "~/components/ui/spinner";
import { useLocale } from "~/utils/i18n";
import {
  cardSummary,
  formatCount,
  type CardInputSummary,
  type CardOutputSummary,
  type CardSummaryBuilding,
  type CardSummaryProduct,
} from "~/utils/card-summary";
import { SYSTEM_TAG_KEYS } from "~/utils/blueprint-tag";
import type { CoverSource } from "~/utils/cover";
import type { ListPurpose } from "~/utils/list-query";
import type { BlueprintCardData } from "~/services/blueprint.server";
import { copyBlueprintCode, notify } from "./copy";
import { TraitIcon } from "./TraitIcon";

const LazyCopyFallbackDialog = lazy(() =>
  import("~/components/CopyFallback").then((m) => ({
    default: m.CopyFallbackDialog,
  }))
);

export const SYSTEM_TRAIT_KEYS = new Set<string>(SYSTEM_TAG_KEYS);
const EMPTY_PRODUCTS: readonly CardSummaryProduct[] = [];

export interface BlueprintCardProps {
  /** 已保存的蓝图数据（列表页直接传） */
  blueprint?: BlueprintCardData;
  /** 也可直接传纯属性，用于发布页实时预览（无需已保存蓝图） */
  id?: string;
  title?: string;
  purpose?: ListPurpose | null;
  traits?: readonly string[];
  coverSources?: readonly CoverSource[];
  products?: readonly CardSummaryProduct[];
  buildings?: string | readonly CardSummaryBuilding[] | null;
  icons?: unknown;
  user?: { id: string; username: string; avatar?: string | null };
  likeCount?: number;
  copyCount?: number;
  updatetime?: string;
  liked?: boolean;
  selectedItem?: number | null;
  preview?: boolean;
  priority?: boolean;
  t?: TFunction<"list">;
  className?: string;
}

function OutputSummaryLineView({
  output,
  compact = false,
  t,
}: {
  output: CardOutputSummary;
  compact?: boolean;
  t: TFunction<"list">;
}) {

  if (output.kind === "product") {
    return (
      <div className="flex min-h-8 items-center gap-1.5 whitespace-nowrap overflow-hidden">
        <ItemIcon id={output.item.itemId} size={compact ? 24 : 28} />
        {output.item.formattedRate !== null && (
          <span
            className={cn(
              "font-[family-name:var(--font-num)] font-bold tabular-nums leading-none text-foreground",
              compact ? "text-base" : "text-xl"
            )}
          >
            {output.item.formattedRate}
          </span>
        )}
        {output.item.formattedRate !== null && !compact && (
          <span className="shrink-0 text-xs text-muted-foreground">
            {t("per_min")}
          </span>
        )}
        <span
          className="min-w-0 truncate text-sm text-foreground"
          title={output.item.name}
        >
          {output.item.name}
        </span>
        {output.totalCount > 1 && (
          <span className="shrink-0 text-xs text-muted-foreground">
            {t("and_more_items", {
              count: output.totalCount,
              extra: output.totalCount - 1,
            })}
          </span>
        )}
      </div>
    );
  }

  if (output.kind === "mall") {
    return (
      <div
        className={cn(
          "flex min-h-8 items-center gap-1 whitespace-nowrap",
          compact ? "flex-wrap" : "overflow-hidden"
        )}
      >
        {output.items.map((item) => (
          <span key={item.itemId} title={item.name} className="shrink-0">
            <ItemIcon id={item.itemId} size={compact ? 22 : 24} />
          </span>
        ))}
        <span className="ml-1 shrink-0 text-xs text-muted-foreground">
          {t("mall_total", { count: output.totalCount })}
        </span>
      </div>
    );
  }

  if (output.kind === "building") {
    return (
      <div className="flex min-h-8 items-center gap-1.5 overflow-hidden whitespace-nowrap">
        <ItemIcon id={output.itemId} size={compact ? 24 : 28} />
        <span
          className={cn(
            "font-[family-name:var(--font-num)] font-bold tabular-nums leading-none text-foreground",
            compact ? "text-base" : "text-xl"
          )}
        >
          {output.formattedCount}
        </span>
        <span className="shrink-0 text-xs text-muted-foreground">×</span>
        <span
          className="min-w-0 truncate text-sm text-foreground"
          title={output.name}
        >
          {output.name}
        </span>
      </div>
    );
  }

  if (output.kind === "legacy") {
    return (
      <div
        className={cn(
          "flex min-h-8 items-center gap-1 whitespace-nowrap",
          compact ? "flex-wrap" : "overflow-hidden"
        )}
      >
        <span className="mr-0.5 shrink-0 text-xs text-muted-foreground">
          {t("legacy_items_label")}
        </span>
        {output.items.map((item) => (
          <span key={item.itemId} title={item.name} className="shrink-0">
            <ItemIcon id={item.itemId} size={22} />
          </span>
        ))}
        {output.totalCount > output.items.length && (
          <span className="shrink-0 text-xs text-muted-foreground">
            +{output.totalCount - output.items.length}
          </span>
        )}
      </div>
    );
  }

  return <div className="min-h-8" aria-hidden="true" />;
}

export function OutputSummaryLine({
  output,
  compact = false,
}: {
  output: CardOutputSummary;
  compact?: boolean;
}) {
  const { t } = useTranslation("list");
  return <OutputSummaryLineView output={output} compact={compact} t={t} />;
}

function InputSummaryLineView({
  input,
  compact = false,
  t,
}: {
  input: CardInputSummary;
  compact?: boolean;
  t: TFunction<"list">;
}) {

  if (input.kind === "no_product") {
    let text: string;
    if (input.purpose === "mining") {
      text = t("no_product_mining");
    } else if (input.purpose) {
      text = t("no_product_with_purpose", {
        purpose: t(`purpose_${input.purpose}`),
      });
    } else {
      text = t("no_product_generic");
    }
    return (
      <div className="flex min-h-6 items-center truncate text-xs text-muted-foreground">
        <span className="truncate" title={text}>
          {text}
        </span>
      </div>
    );
  }

  if (input.kind === "materials") {
    if (input.inputs.length === 0 && !input.byproduct) {
      return <div className="min-h-6" aria-hidden="true" />;
    }
    return (
      <div
        className={cn(
          "flex min-h-6 items-center gap-x-2.5 gap-y-1 whitespace-nowrap text-xs text-muted-foreground",
          // 对比表的列较窄：放不下就换行，数字截掉一半会被看错
          compact ? "flex-wrap" : "overflow-hidden"
        )}
      >
        {input.inputs.length > 0 && (
          <>
            {!compact && <span className="shrink-0">{t("needs")}</span>}
            {input.inputs.map((item) => (
              <span
                key={item.itemId}
                title={item.name}
                className="inline-flex shrink-0 items-center gap-1"
              >
                <ItemIcon id={item.itemId} size={20} />
                {item.formattedRate !== null && (
                  <span className="font-[family-name:var(--font-num)] font-bold tabular-nums text-foreground/85">
                    {item.formattedRate}
                  </span>
                )}
              </span>
            ))}
            {input.extraInputCount > 0 && (
              <span className="shrink-0 font-[family-name:var(--font-num)] font-bold">
                +{input.extraInputCount}
              </span>
            )}
          </>
        )}
        {input.byproduct && (
          <>
            <span className="shrink-0">{t("byproduct")}</span>
            <span
              title={input.byproduct.name}
              className="inline-flex shrink-0 items-center gap-1"
            >
              <ItemIcon id={input.byproduct.itemId} size={20} />
              {input.byproduct.formattedRate !== null && (
                <span className="font-[family-name:var(--font-num)] font-bold tabular-nums text-foreground/85">
                  {input.byproduct.formattedRate}
                </span>
              )}
            </span>
            {input.extraByproductCount > 0 && (
              <span className="shrink-0 font-[family-name:var(--font-num)] font-bold">
                +{input.extraByproductCount}
              </span>
            )}
          </>
        )}
      </div>
    );
  }

  return <div className="min-h-6" aria-hidden="true" />;
}

export function InputSummaryLine({
  input,
  compact = false,
}: {
  input: CardInputSummary;
  compact?: boolean;
}) {
  const { t } = useTranslation("list");
  return <InputSummaryLineView input={input} compact={compact} t={t} />;
}

function BlueprintCardInner(
  props: Omit<BlueprintCardProps, "t"> & { t: TFunction<"list"> }
) {
  const { t } = props;
  const locale = useLocale();
  const bp = props.blueprint;

  const id = props.id ?? bp?.id;
  const title = props.title ?? bp?.title ?? "";
  const purpose = props.purpose !== undefined ? props.purpose : (bp?.purpose ?? null);
  const rawTraits = props.traits ?? bp?.tag ?? [];
  const traits = rawTraits.filter((k) => SYSTEM_TRAIT_KEYS.has(k));
  const sources = props.coverSources ?? bp?.cover_sources ?? [];
  const products = props.products ?? bp?.products ?? EMPTY_PRODUCTS;
  const mainBuilding = bp?.main_building ?? null;
  const buildings = useMemo(
    () =>
      props.buildings !== undefined
        ? props.buildings
        : mainBuilding
          ? [mainBuilding]
          : null,
    [props.buildings, mainBuilding]
  );
  const icons = props.icons !== undefined ? props.icons : bp?.icon_ids;
  const user = props.user ?? bp?.user ?? { id: "preview", username: "", avatar: null };
  const likeCount = props.likeCount ?? bp?.like_count ?? 0;
  const initialCopyCount = props.copyCount ?? bp?.copy_count ?? 0;
  const liked = props.liked ?? bp?.liked ?? false;
  const preview = props.preview || !id;

  const [copyCount, setCopyCount] = useState(initialCopyCount);
  const [prevInitialCopy, setPrevInitialCopy] = useState(initialCopyCount);
  if (prevInitialCopy !== initialCopyCount) {
    setPrevInitialCopy(initialCopyCount);
    setCopyCount(initialCopyCount);
  }
  const [copying, setCopying] = useState(false);
  const [fallbackCode, setFallbackCode] = useState<string | null>(null);

  const selectedItem = props.selectedItem ?? null;
  const summary = useMemo(
    () =>
      cardSummary({
        products,
        buildings,
        icons,
        purpose,
        selectedItem,
        locale,
      }),
    [products, buildings, icons, purpose, selectedItem, locale]
  );

  const detailUrl = id ? `/${locale}/blueprint/${id}` : undefined;
  const userUrl = !preview && user.id ? `/${locale}/user/${user.id}` : undefined;

  const showPurpose = Boolean(purpose && purpose !== "production");

  const updatetime = props.updatetime ?? bp?.updatetime;

  async function handleCopy() {
    if (preview || !id || copying) return;
    setCopying(true);
    try {
      const result = await copyBlueprintCode(id, { version: updatetime });
      if (result.ok) {
        setCopyCount((c) => c + 1);
        notify.success(t("copy_success"));
      } else if (result.reason === "clipboard") {
        setFallbackCode(result.code);
      } else {
        notify.error(t(`copy_err_${result.reason}`));
      }
    } finally {
      setCopying(false);
    }
  }

  return (
    <article
      data-slot="blueprint-card"
      className={cn("group flex min-w-0 flex-col", props.className)}
    >
      {/* 封面 3:2；标签放在独立叠加层里，避免在链接内嵌套交互元素 */}
      <div className="relative overflow-hidden rounded-lg ring-1 ring-border/60 transition-[box-shadow,outline-color] group-hover:ring-2 group-hover:ring-primary">
        {detailUrl && !preview ? (
          <Link
            to={detailUrl}
            className="block focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring"
          >
            <Cover
              sources={sources}
              title={title}
              size="card"
              priority={props.priority}
            />
          </Link>
        ) : (
          <Cover
            sources={sources}
            title={title}
            size="card"
            priority={props.priority}
          />
        )}

        {(showPurpose || traits.length > 0) && (
          <div className="pointer-events-none absolute bottom-2 left-2 flex flex-wrap gap-1.5">
            {showPurpose && purpose && (
              <span className="inline-flex h-6 items-center rounded bg-[#0E1726]/90 px-2 text-xs font-medium text-[#DCE8F5]">
                {t(`purpose_${purpose}`)}
              </span>
            )}
            {traits.map((trait) => (
              <span
                key={trait}
                className="inline-flex h-6 items-center gap-1 rounded bg-[#0E1726]/90 px-2 text-xs font-medium text-[#DCE8F5]"
              >
                <TraitIcon trait={trait} className="size-3.5" />
                {t(`trait_${trait}`)}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* 标题：最多两行，点击进入详情 */}
      <h3 className="mt-2.5 line-clamp-2 min-h-[2.75rem] text-[15px] font-semibold leading-snug text-foreground">
        {detailUrl && !preview ? (
          <Link
            to={detailUrl}
            className="hover:text-primary focus-visible:underline focus-visible:outline-none"
          >
            {title}
          </Link>
        ) : (
          <span>{title}</span>
        )}
      </h3>

      {/* 产物行与原料行 */}
      <div className="mt-1 flex flex-col gap-0.5">
        <OutputSummaryLineView output={summary.output} t={t} />
        <InputSummaryLineView input={summary.input} t={t} />
      </div>

      {/* 底部：作者、点赞数、带次数的复制按钮 */}
      <div className="mt-2.5 flex items-center gap-2.5 text-sm text-muted-foreground">
        {userUrl ? (
          <Link
            to={userUrl}
            className="inline-flex min-w-0 items-center gap-1.5 truncate hover:text-foreground focus-visible:underline focus-visible:outline-none"
          >
            <UserAvatar id={user.id} src={user.avatar} size={22} />
            <span className="truncate">{user.username}</span>
          </Link>
        ) : (
          <span className="inline-flex min-w-0 items-center gap-1.5 truncate">
            <UserAvatar id={user.id} src={user.avatar} size={22} />
            <span className="truncate">{user.username}</span>
          </span>
        )}

        <span
          className={cn(
            "inline-flex shrink-0 items-center gap-1 text-xs",
            liked && "text-primary"
          )}
          aria-label={t("likes_aria", { count: likeCount })}
        >
          <ThumbsUp className="size-3.5" aria-hidden="true" />
          <span className="font-[family-name:var(--font-num)] font-bold tabular-nums">
            {formatCount(likeCount, locale)}
          </span>
        </span>

        <button
          type="button"
          data-slot="button"
          data-busy={copying || undefined}
          aria-busy={copying || undefined}
          disabled={preview || copying}
          onClick={handleCopy}
          aria-label={t("copy_aria", {
            title,
            count: copyCount,
          })}
          className="bp-copy-btn"
        >
          {copying ? (
            <Spinner aria-hidden="true" data-icon="inline-start" />
          ) : (
            <Copy className="size-3.5" aria-hidden="true" />
          )}
          <span>{t("copy")}</span>
          <span className="font-[family-name:var(--font-num)] font-bold tabular-nums text-muted-foreground">
            {formatCount(copyCount, locale)}
          </span>
        </button>
      </div>

      {id && fallbackCode !== null && (
        <Suspense fallback={null}>
          <LazyCopyFallbackDialog
            open
            onOpenChange={(open) => {
              if (!open) setFallbackCode(null);
            }}
            blueprintId={id}
            title={title}
            code={fallbackCode}
            namespace="list"
            onCopied={() => setCopyCount((c) => c + 1)}
          />
        </Suspense>
      )}
    </article>
  );
}

function BlueprintCardWithI18n(props: BlueprintCardProps) {
  const { t } = useTranslation("list");
  return <BlueprintCardInner {...props} t={t} />;
}

export function BlueprintCard(props: BlueprintCardProps) {
  if (props.t) {
    return <BlueprintCardInner {...props} t={props.t} />;
  }
  return <BlueprintCardWithI18n {...props} />;
}

export default BlueprintCard;
