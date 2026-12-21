import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronDownIcon, ChevronRightIcon, PlusIcon, XIcon } from "lucide-react";

import { ItemIcon } from "~/components/ItemIcon";
import { notify } from "~/components/layout/notify";
import { RecipeGrid } from "~/components/RecipePanel/RecipeGrid";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "~/components/ui/dialog";
import { Input } from "~/components/ui/input";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import type { ItemRole } from "~/utils/detect";
import { useLocale } from "~/utils/i18n";
import { itemName } from "~/utils/item-name";
import type { PublishItem } from "~/utils/publish-state";

export type ItemsSectionProps = {
  items: readonly PublishItem[];
  error?: string;
  onChangeRole: (key: string, role: ItemRole) => void;
  onChangeRate: (key: string, rate: number | null) => void;
  onRemove: (key: string) => void;
  onAdd: (itemId: number) => void;
};

type ItemRowProps = {
  item: PublishItem;
  roles: Array<{ value: ItemRole; label: string }>;
  onChangeRole: (key: string, role: ItemRole) => void;
  onChangeRate: (key: string, rate: number | null) => void;
  onRemove: (key: string) => void;
};

function ItemRow({
  item,
  roles,
  onChangeRole,
  onChangeRate,
  onRemove,
}: ItemRowProps) {
  const { t } = useTranslation("publish");
  const locale = useLocale();
  const name = itemName(item.item_id, locale);
  const [editingUnknown, setEditingUnknown] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);

  const showUnknownButton = item.rate === null && !editingUnknown;
  const displayValue =
    draft !== null ? draft : item.rate === null ? "" : String(item.rate);

  return (
    <div
      data-slot="publish-item-row"
      className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-card px-2.5 py-2 sm:flex-nowrap"
    >
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <ItemIcon id={item.item_id} size={28} />
        <span className="min-w-0 truncate text-sm font-medium text-foreground" title={name}>
          {name}
        </span>
      </div>

      <div className="flex w-full items-center gap-2 sm:w-auto">
        <Select
          items={roles}
          value={item.role}
          onValueChange={(next) => {
            if (next) {
              onChangeRole(item.key, next as ItemRole);
            }
          }}
        >
          <SelectTrigger
            aria-label={t("item_role_label", { name })}
            className="w-28 shrink-0"
          >
            <SelectValue placeholder={t("item_role_unset")} />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {roles.map((r) => (
                <SelectItem key={r.value} value={r.value}>
                  {r.label}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>

        {showUnknownButton ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label={t("item_rate_unknown_aria", { name })}
            className="h-9 min-w-28 justify-center font-normal text-muted-foreground max-md:h-11"
            onClick={() => {
              setEditingUnknown(true);
              setDraft("");
            }}
          >
            {t("item_rate_unknown")}
          </Button>
        ) : (
          <div className="flex items-center gap-1">
            <Input
              type="number"
              min="0"
              step="any"
              inputMode="decimal"
              aria-label={t("item_rate_label", { name })}
              placeholder={t("item_rate_unknown")}
              value={displayValue}
              autoFocus={editingUnknown}
              onChange={(e) => {
                const raw = e.target.value;
                setDraft(raw);
                if (raw.trim() === "") {
                  onChangeRate(item.key, null);
                  return;
                }
                const parsed = Number(raw);
                if (Number.isFinite(parsed) && parsed >= 0) {
                  onChangeRate(item.key, parsed);
                }
              }}
              onBlur={() => {
                setDraft(null);
                setEditingUnknown(false);
              }}
              className="w-24 font-[family-name:var(--font-num)] tabular-nums"
            />
            <span className="shrink-0 text-xs text-muted-foreground">
              {t("item_rate_unit")}
            </span>
          </div>
        )}

        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={t("item_remove", { name })}
          className="ml-auto shrink-0 max-md:size-11"
          onClick={() => onRemove(item.key)}
        >
          <XIcon />
        </Button>
      </div>
    </div>
  );
}

export function ItemsSection({
  items,
  error,
  onChangeRole,
  onChangeRate,
  onRemove,
  onAdd,
}: ItemsSectionProps) {
  const { t } = useTranslation("publish");
  const { t: tFilter } = useTranslation("filter");
  const [addOpen, setAddOpen] = useState(false);
  const [surplusOpen, setSurplusOpen] = useState(false);
  const [inputsOpen, setInputsOpen] = useState(false);

  const roles = useMemo<Array<{ value: ItemRole; label: string }>>(
    () => [
      { value: "main", label: t("item_role_main") },
      { value: "byproduct", label: t("item_role_byproduct") },
      { value: "surplus", label: t("item_role_surplus") },
      { value: "input", label: t("item_role_input") },
    ],
    [t]
  );

  const primaryItems = items.filter(
    (it) => it.role === "main" || it.role === "byproduct" || it.role === null
  );
  const surplusItems = items.filter((it) => it.role === "surplus");
  const inputItems = items.filter((it) => it.role === "input");
  const hasLegacyItems = items.some((it) => it.role === null);

  return (
    <section
      id="publish-items"
      tabIndex={-1}
      aria-labelledby="publish-items-label"
      className="flex flex-col gap-3 outline-none"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span
          id="publish-items-label"
          className="text-sm leading-none font-medium text-foreground"
        >
          {t("items_label")}
        </span>
      </div>

      {hasLegacyItems && (
        <p className="text-sm text-muted-foreground">{t("item_legacy_hint")}</p>
      )}

      {items.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border px-3 py-4 text-center text-sm text-muted-foreground">
          {t("items_empty")}
        </p>
      ) : (
        <div className="flex flex-col gap-2">
          {primaryItems.length > 0 ? (
            primaryItems.map((item) => (
              <ItemRow
                key={item.key}
                item={item}
                roles={roles}
                onChangeRole={onChangeRole}
                onChangeRate={onChangeRate}
                onRemove={onRemove}
              />
            ))
          ) : (
            <p className="text-sm text-muted-foreground">
              {t("items_outputs_empty")}
            </p>
          )}

          {surplusItems.length > 0 && (
            <div className="mt-1 flex flex-col gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-expanded={surplusOpen}
                onClick={() => setSurplusOpen((v) => !v)}
                className="self-start px-2 text-muted-foreground hover:text-foreground"
              >
                {surplusOpen ? (
                  <ChevronDownIcon data-icon="inline-start" />
                ) : (
                  <ChevronRightIcon data-icon="inline-start" />
                )}
                {t("items_surplus_group", { count: surplusItems.length })}
              </Button>
              {surplusOpen && (
                <div className="flex flex-col gap-2">
                  {surplusItems.map((item) => (
                    <ItemRow
                      key={item.key}
                      item={item}
                      roles={roles}
                      onChangeRole={onChangeRole}
                      onChangeRate={onChangeRate}
                      onRemove={onRemove}
                    />
                  ))}
                </div>
              )}
            </div>
          )}

          {inputItems.length > 0 && (
            <div className="mt-1 flex flex-col gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-expanded={inputsOpen}
                onClick={() => setInputsOpen((v) => !v)}
                className="self-start px-2 text-muted-foreground hover:text-foreground"
              >
                {inputsOpen ? (
                  <ChevronDownIcon data-icon="inline-start" />
                ) : (
                  <ChevronRightIcon data-icon="inline-start" />
                )}
                {t("items_inputs_group", { count: inputItems.length })}
              </Button>
              {inputsOpen && (
                <div className="flex flex-col gap-2">
                  {inputItems.map((item) => (
                    <ItemRow
                      key={item.key}
                      item={item}
                      roles={roles}
                      onChangeRole={onChangeRole}
                      onChangeRate={onChangeRate}
                      onRemove={onRemove}
                    />
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      <div>
        <Dialog open={addOpen} onOpenChange={setAddOpen}>
          <DialogTrigger
            render={
              <Button type="button" variant="outline">
                <PlusIcon data-icon="inline-start" />
                {t("items_add")}
              </Button>
            }
          />
          <DialogContent className="sm:max-w-lg">
            <DialogHeader>
              <DialogTitle>{t("items_add_title")}</DialogTitle>
              <DialogDescription>{t("items_add_desc")}</DialogDescription>
            </DialogHeader>
            <RecipeGrid
              onSelect={(cell) => {
                if (!cell) return;
                const rolesTaken = new Set(
                  items
                    .filter((it) => it.item_id === cell.item_id && it.role)
                    .map((it) => it.role)
                );
                if (rolesTaken.size >= 4) {
                  notify.info(t("items_add_duplicate"));
                  return;
                }
                onAdd(cell.item_id);
                setAddOpen(false);
              }}
              labels={{
                things: tFilter("grid_things"),
                buildings: tFilter("grid_buildings"),
                gridAriaLabel: tFilter("grid_aria"),
                hint: tFilter("grid_hint"),
              }}
            />
          </DialogContent>
        </Dialog>
      </div>

      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : (
        <p className="text-sm text-muted-foreground">{t("items_hint")}</p>
      )}
    </section>
  );
}
