import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { X } from "lucide-react";
import { cn } from "cn";

import { TraitIcon } from "~/components/BlueprintCard/TraitIcon";
import { RecipeGrid } from "~/components/RecipePanel/RecipeGrid";
import { Button } from "~/components/ui/button";
import { SYSTEM_TAG_KEYS, type TagDef } from "~/utils/blueprint-tag";
import {
  pickItem,
  removeCondition,
  setPurpose,
  toggleTrait,
} from "~/utils/filter-actions";
import {
  VALID_PURPOSES,
  type ListQuery,
  type ListSort,
} from "~/utils/list-query";

const SYSTEM_TAG_SET = new Set<string>(SYSTEM_TAG_KEYS);

export interface FiltersProps {
  query: ListQuery;
  onChange: (next: ListQuery) => void;
  prevSort?: ListSort | null;
  selectedTags?: readonly TagDef[];
  className?: string;
}

export function Filters({
  query,
  onChange,
  prevSort = null,
  selectedTags,
  className,
}: FiltersProps) {
  const { t } = useTranslation("filter");

  const selectedTagMap = useMemo(
    () => new Map((selectedTags ?? []).map((d) => [d.key, d])),
    [selectedTags]
  );

  // 地址栏里残留的旧用户标签保留为可单独去掉的芯片
  const legacyTraits = useMemo(
    () => query.traits.filter((tr) => !SYSTEM_TAG_SET.has(tr)),
    [query.traits]
  );

  return (
    <div
      data-slot="blueprint-filters"
      className={cn("flex flex-col gap-6", className)}
    >
      {/* 产物：14 列合成面板 */}
      <section className="flex flex-col gap-2">
        <h2 className="text-sm font-semibold text-foreground">
          {t("section_product")}
        </h2>
        <RecipeGrid
          selected={query.items}
          onSelect={(cell) =>
            onChange(pickItem(query, cell ? cell.item_id : null, prevSort))
          }
          labels={{
            things: t("grid_things"),
            buildings: t("grid_buildings"),
            gridAriaLabel: t("grid_aria"),
            hint: t("grid_hint"),
          }}
        />
      </section>

      {/* 用途：单选，再点取消 */}
      <section className="flex flex-col gap-2.5">
        <h2 className="text-sm font-semibold text-foreground">
          {t("section_purpose")}
        </h2>
        <div
          className="flex flex-wrap gap-2"
          role="group"
          aria-label={t("section_purpose")}
        >
          {VALID_PURPOSES.map((purpose) => {
            const active = query.purpose === purpose;
            return (
              <Button
                key={purpose}
                type="button"
                variant="outline"
                size="sm"
                aria-pressed={active}
                onClick={() => onChange(setPurpose(query, purpose))}
                className={cn(
                  "h-9 px-3 font-normal max-md:h-11",
                  active &&
                    "border-primary bg-secondary font-medium text-secondary-foreground hover:bg-secondary/80"
                )}
              >
                {t(`purpose_${purpose}`)}
              </Button>
            );
          })}
        </div>
      </section>

      {/* 特点：多选，每项附一句白话解释 */}
      <section className="flex flex-col gap-2">
        <h2 className="text-sm font-semibold text-foreground">
          {t("section_traits")}
        </h2>
        <div
          className="flex flex-col gap-1.5"
          role="group"
          aria-label={t("section_traits")}
        >
          {SYSTEM_TAG_KEYS.map((key) => {
            const active = query.traits.includes(key);
            return (
              <button
                key={key}
                type="button"
                aria-pressed={active}
                onClick={() => onChange(toggleTrait(query, key))}
                className={cn(
                  "flex min-h-11 w-full items-start gap-2.5 rounded-md border px-3 py-2 text-left transition-colors outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50",
                  active
                    ? "border-primary bg-secondary text-secondary-foreground hover:bg-secondary/80"
                    : "border-transparent bg-transparent text-foreground hover:bg-muted/70"
                )}
              >
                <TraitIcon
                  trait={key}
                  className={cn(
                    "mt-0.5 size-5 shrink-0",
                    active ? "text-primary" : "text-muted-foreground"
                  )}
                />
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="text-sm font-medium leading-snug">
                    {t(`trait_${key}`)}
                  </span>
                  <span className="text-xs leading-relaxed text-muted-foreground">
                    {t(`trait_${key}_desc`)}
                  </span>
                </span>
              </button>
            );
          })}
        </div>

        {legacyTraits.length > 0 && (
          <div className="mt-1 flex flex-col gap-1.5">
            <span className="text-xs text-muted-foreground">
              {t("legacy_tags")}
            </span>
            <div className="flex flex-wrap gap-2">
              {legacyTraits.map((trait) => {
                const label = selectedTagMap.get(trait)?.name ?? trait;
                return (
                  <span
                    key={trait}
                    className="inline-flex h-9 items-center gap-1.5 rounded-md bg-secondary pl-2.5 pr-1 text-sm text-secondary-foreground max-md:h-11"
                  >
                    <TraitIcon trait={trait} className="size-3.5" />
                    <span className="max-w-[160px] truncate">{label}</span>
                    <button
                      type="button"
                      onClick={() =>
                        onChange(removeCondition(query, "trait", trait))
                      }
                      aria-label={t("remove_tag", { label })}
                      className="inline-flex size-7 items-center justify-center rounded hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring max-md:size-9"
                    >
                      <X className="size-3.5" aria-hidden="true" />
                    </button>
                  </span>
                );
              })}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
