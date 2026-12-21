import {
  useEffect,
  useId,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { useTranslation } from "react-i18next";
import copy from "copy-to-clipboard";
import { toast } from "sonner";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  CopyIcon,
  PlusIcon,
  XIcon,
} from "lucide-react";

import { ItemIcon } from "~/components/ItemIcon";
import { RecipeGrid } from "~/components/RecipePanel/RecipeGrid";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "~/components/ui/dialog";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "~/components/ui/empty";
import { Input } from "~/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "~/components/ui/sheet";
import { useLocale } from "~/utils/i18n";
import { itemName } from "~/utils/item-name";
import {
  getGrid,
  recipeCellName,
} from "~/utils/recipe-grid";
import {
  addRow,
  allowedTargets,
  canSubmit,
  emptyReplaceState,
  itemFromSelection,
  loadStoredReplace,
  removeRow,
  saveStoredReplace,
  setSource,
  setTarget,
  type ReplaceGroup,
  type ReplaceItem,
  type ReplaceRow,
  type ReplaceState,
} from "~/utils/replace";

export interface BuildingReplaceProps {
  open: boolean;
  blueprintId: string;
  onClose: () => void;
}

type PickField = "source" | "target";

interface Picking {
  group: ReplaceGroup;
  index: number;
  field: PickField;
}

const DESKTOP_QUERY = "(min-width: 821px)";
function subscribeDesktop(callback: () => void) {
  const media = window.matchMedia(DESKTOP_QUERY);
  media.addEventListener("change", callback);
  return () => media.removeEventListener("change", callback);
}
const getDesktop = () => window.matchMedia(DESKTOP_QUERY).matches;
const getServerDesktop = () => true;

async function copyText(text: string): Promise<boolean> {
  try {
    return await copy(text);
  } catch {
    return false;
  }
}

function itemKey(group: ReplaceGroup, item: ReplaceItem): number {
  return group === "building" ? item.item_id : item.id;
}

function displayItemName(
  group: ReplaceGroup,
  item: ReplaceItem,
  locale: string
): string {
  if (group === "recipe") {
    for (const row of [...getGrid("thing"), ...getGrid("building")]) {
      for (const cell of row) {
        if (cell?.recipe_id === item.id) return recipeCellName(cell, locale);
      }
    }
  }
  return itemName(item.item_id, locale);
}

// 目标建筑只显示允许替换的建筑，保留面板里的行列位置
// 能换成的建筑通常只有一两种，直接列出名字，比在整张面板里找更快
function AllowedBuildings({
  items,
  locale,
  ariaLabel,
  onSelect,
}: {
  items: ReplaceItem[];
  locale: string;
  ariaLabel: string;
  onSelect: (item: ReplaceItem) => void;
}) {
  return (
    <ul aria-label={ariaLabel} className="flex flex-col gap-2">
      {items.map((item) => (
        <li key={item.item_id}>
          <Button
            type="button"
            variant="outline"
            data-item-id={item.item_id}
            onClick={() => onSelect(item)}
            className="w-full justify-start gap-2 px-2"
          >
            <ItemIcon
              id={item.item_id}
              iconPath={item.icon_path}
              size={26}
              alt=""
            />
            <span className="min-w-0 truncate">
              {itemName(item.item_id, locale)}
            </span>
          </Button>
        </li>
      ))}
    </ul>
  );
}

export function BuildingReplace({
  open,
  blueprintId,
  onClose,
}: BuildingReplaceProps) {
  const { t, i18n } = useTranslation("replace", { useSuspense: false });
  const locale = useLocale();
  const isDesktop = useSyncExternalStore(
    subscribeDesktop,
    getDesktop,
    getServerDesktop
  );
  const hintId = useId();

  const [nsReady, setNsReady] = useState(() =>
    i18n.hasLoadedNamespace("replace")
  );
  useEffect(() => {
    let active = true;
    const check = () => {
      if (active && i18n.hasLoadedNamespace("replace")) setNsReady(true);
    };
    if (i18n.hasLoadedNamespace("replace")) {
      check();
      return () => {
        active = false;
      };
    }
    i18n.on("loaded", check);
    void i18n.loadNamespaces("replace").then(check, () => {});
    return () => {
      active = false;
      i18n.off("loaded", check);
    };
  }, [i18n]);

  const [state, setState] = useState<ReplaceState>(emptyReplaceState);
  const [storageLoaded, setStorageLoaded] = useState(false);
  const [view, setView] = useState<"list" | "picker">("list");
  const [picking, setPicking] = useState<Picking | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [pickerError, setPickerError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [resultCode, setResultCode] = useState<string | null>(null);

  useEffect(() => {
    setState(loadStoredReplace());
    setStorageLoaded(true);
  }, []);

  useEffect(() => {
    if (storageLoaded) saveStoredReplace(state);
  }, [state, storageLoaded]);

  useEffect(() => {
    if (!open) return;
    setView("list");
    setPicking(null);
    setFormError(null);
    setPickerError(null);
    setSubmitting(false);
    setResultCode(null);
  }, [open]);

  if (!nsReady || !open) return null;

  const closeCleanly = () => {
    setView("list");
    setPicking(null);
    setPickerError(null);
    setFormError(null);
    setResultCode(null);
    onClose();
  };

  const handleClose = () => {
    if (submitting) return;
    closeCleanly();
  };

  const openPicker = (
    group: ReplaceGroup,
    index: number,
    field: PickField
  ) => {
    setPicking({ group, index, field });
    setPickerError(null);
    setView("picker");
  };

  const backToList = () => {
    setPicking(null);
    setPickerError(null);
    setView("list");
  };

  const pickingRow = picking ? state[picking.group][picking.index] : undefined;

  const pickerTitle = () => {
    if (!picking) return t("title");
    const groupName = picking.group === "building" ? "building" : "recipe";
    const fieldName = picking.field === "source" ? "source" : "target";
    const key = `choose_${groupName}_${fieldName}`;
    return t(key);
  };

  const applyPick = (item: ReplaceItem) => {
    if (!picking) return;
    const { group, index, field } = picking;
    const next =
      field === "source"
        ? setSource(state, group, index, item)
        : setTarget(state, group, index, item);
    if (next === state) {
      const duplicate =
        field === "source" &&
        state[group].some(
          (row, i) =>
            i !== index &&
            row.source &&
            itemKey(group, row.source) === itemKey(group, item)
        );
      setPickerError(
        duplicate ? t("duplicate_source") : t("same_target")
      );
      return;
    }
    setState(next);
    setFormError(null);
    setPicking(null);
    setPickerError(null);
    setView("list");
  };

  const rowsForSubmit = (rows: ReplaceRow[]) =>
    rows
      .filter((row): row is { source: ReplaceItem; target?: ReplaceItem } =>
        Boolean(row.source)
      )
      .map((row) => {
        const source = row.source;
        const cleanSource: ReplaceItem = {
          id: source.id,
          item_id: source.item_id,
          name: source.name,
          icon_path: source.icon_path,
          ...(source.upgrades ? { upgrades: source.upgrades } : {}),
        };
        if (!row.target) return { source: cleanSource };
        const target = row.target;
        const cleanTarget: ReplaceItem = {
          id: target.id,
          item_id: target.item_id,
          name: target.name,
          icon_path: target.icon_path,
          ...(target.upgrades ? { upgrades: target.upgrades } : {}),
        };
        return { source: cleanSource, target: cleanTarget };
      });

  const handleSubmit = async () => {
    if (submitting || !canSubmit(state)) return;
    setSubmitting(true);
    setFormError(null);
    saveStoredReplace(state);
    try {
      const resp = await fetch(
        `/web-api/blueprint/${encodeURIComponent(blueprintId)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "replace",
            building: rowsForSubmit(state.building),
            recipe: rowsForSubmit(state.recipe),
          }),
        }
      );
      let body: unknown = null;
      try {
        body = await resp.json();
      } catch {
        body = null;
      }
      const data =
        body && typeof body === "object"
          ? (body as {
              code?: unknown;
              msg?: unknown;
              data?: { blueprint?: unknown };
            })
          : null;
      const code = data?.data?.blueprint;
      if (
        !resp.ok ||
        data?.code !== 0 ||
        typeof code !== "string" ||
        code.length === 0
      ) {
        setFormError(
          typeof data?.msg === "string" && data.msg
            ? data.msg
            : t("error_generic")
        );
        setSubmitting(false);
        return;
      }
      setResultCode(code);
      if (await copyText(code)) {
        toast.success(t("success_toast"));
        setSubmitting(false);
        closeCleanly();
        return;
      }
      setFormError(t("clipboard_failed"));
    } catch {
      setFormError(t("error_network"));
    } finally {
      setSubmitting(false);
    }
  };

  const renderRow = (
    group: ReplaceGroup,
    row: ReplaceRow,
    index: number
  ) => {
    const sourceName = row.source
      ? displayItemName(group, row.source, locale)
      : "";
    const targetName = row.target
      ? displayItemName(group, row.target, locale)
      : "";
    return (
      <li
        key={index}
        className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)_auto] items-center gap-1.5"
      >
        <Button
          type="button"
          variant="outline"
          aria-label={
            row.source
              ? `${t("source_placeholder")}: ${sourceName}`
              : t("source_placeholder")
          }
          title={sourceName || t("source_placeholder")}
          onClick={() => openPicker(group, index, "source")}
          className="min-w-0 justify-start gap-1.5 px-2"
        >
          {row.source ? (
            <>
              <ItemIcon
                id={row.source.item_id}
                iconPath={row.source.icon_path}
                size={22}
                alt=""
              />
              <span className="min-w-0 truncate">{sourceName}</span>
            </>
          ) : (
            <>
              <PlusIcon aria-hidden="true" />
              <span className="min-w-0 truncate">
                {t("source_placeholder")}
              </span>
            </>
          )}
        </Button>
        <ArrowRightIcon
          aria-hidden="true"
          className="size-4 text-muted-foreground"
        />
        <Button
          type="button"
          variant="outline"
          disabled={!row.source}
          aria-label={
            row.target
              ? `${t("target_placeholder")}: ${targetName}`
              : t("target_placeholder")
          }
          title={targetName || t("target_placeholder")}
          onClick={() => openPicker(group, index, "target")}
          className="min-w-0 justify-start gap-1.5 px-2"
        >
          {row.target ? (
            <>
              <ItemIcon
                id={row.target.item_id}
                iconPath={row.target.icon_path}
                size={22}
                alt=""
              />
              <span className="min-w-0 truncate">{targetName}</span>
            </>
          ) : (
            <>
              <PlusIcon aria-hidden="true" />
              <span className="min-w-0 truncate">
                {t("target_placeholder")}
              </span>
            </>
          )}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={t("remove")}
          title={t("remove")}
          onClick={() => {
            setState((prev) => removeRow(prev, group, index));
            setFormError(null);
          }}
        >
          <XIcon aria-hidden="true" />
        </Button>
      </li>
    );
  };

  const renderGroup = (group: ReplaceGroup) => {
    const rows = state[group];
    const isBuilding = group === "building";
    const headingId = `${hintId}-${group}-heading`;
    return (
      <section className="flex flex-col gap-2" aria-labelledby={headingId}>
        <div className="flex flex-col gap-1">
          <h3 id={headingId} className="text-sm font-semibold">
            {t(isBuilding ? "buildings" : "recipes")}
          </h3>
          {isBuilding && (
            <p className="text-sm text-muted-foreground">
              {t("building_hint")}
            </p>
          )}
        </div>
        {rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {t(isBuilding ? "empty_buildings" : "empty_recipes")}
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {rows.map((row, index) => renderRow(group, row, index))}
          </ul>
        )}
        <Button
          type="button"
          variant="outline"
          className="self-start"
          disabled={rows.length >= 50}
          onClick={() => {
            setState((prev) => addRow(prev, group));
            setFormError(null);
          }}
        >
          <PlusIcon aria-hidden="true" />
          {t(isBuilding ? "add_building" : "add_recipe")}
        </Button>
      </section>
    );
  };

  const renderPicker = () => {
    if (!picking) return null;
    const { group, field } = picking;
    const source = pickingRow?.source;

    if (group === "building" && field === "target") {
      const targetItems = source ? allowedTargets("building", source) : [];
      if (targetItems.length === 0) {
        return (
          <Empty className="border border-dashed p-4">
            <EmptyHeader>
              <EmptyTitle>{t("no_building_target_title")}</EmptyTitle>
              <EmptyDescription>
                {t("no_building_target")}
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        );
      }
      return (
        <AllowedBuildings
          items={targetItems}
          locale={locale}
          ariaLabel={t("choose_building_target")}
          onSelect={applyPick}
        />
      );
    }

    const current =
      field === "source"
        ? pickingRow?.source
        : pickingRow?.target;
    return (
      <RecipeGrid
        mode="recipe"
        initialTab={group === "building" ? "building" : "thing"}
        selectedRecipe={current?.id ?? null}
        onSelect={(selection) => {
          if (!selection) return;
          applyPick(itemFromSelection(selection));
        }}
        labels={{
          things: t("tab_things"),
          buildings: t("tab_buildings"),
          gridAriaLabel: t("grid_aria"),
        }}
      />
    );
  };

  const footer = (
    <>
      {formError && (
        <p role="alert" className="text-sm text-destructive">
          {formError}
        </p>
      )}
      {resultCode ? (
        <div className="flex flex-col gap-2">
          <label className="text-sm font-medium" htmlFor={`${hintId}-code`}>
            {t("code_label")}
          </label>
          <div className="flex gap-2">
            <Input
              id={`${hintId}-code`}
              readOnly
              value={resultCode}
              onFocus={(e) => e.currentTarget.select()}
              aria-label={t("code_label")}
              className="font-mono"
            />
            <Button
              type="button"
              onClick={() => {
                if (!resultCode) return;
                void copyText(resultCode).then((ok) => {
                  if (ok) {
                    toast.success(t("success_toast"));
                    closeCleanly();
                  } else {
                    setFormError(t("clipboard_failed"));
                  }
                });
              }}
            >
              <CopyIcon aria-hidden="true" />
              {t("copy")}
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-1">
          {!canSubmit(state) && (
            <p id={hintId} className="text-sm text-muted-foreground">
              {t("submit_disabled_hint")}
            </p>
          )}
        </div>
      )}
    </>
  );

  const actions = resultCode ? (
    <Button type="button" variant="outline" onClick={handleClose}>
      {t("close")}
    </Button>
  ) : (
    <>
      <Button type="button" variant="outline" onClick={handleClose}>
        {t("cancel")}
      </Button>
      <Button
        type="button"
        busy={submitting}
        disabled={!canSubmit(state) || submitting}
        aria-describedby={!canSubmit(state) ? hintId : undefined}
        onClick={() => void handleSubmit()}
      >
        {t("submit")}
      </Button>
    </>
  );

  const body: ReactNode =
    view === "picker" ? (
      <div className="flex flex-col gap-3">
        <div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={backToList}
          >
            <ArrowLeftIcon aria-hidden="true" />
            {t("back")}
          </Button>
        </div>
        {pickerError && (
          <p role="alert" className="text-sm text-destructive">
            {pickerError}
          </p>
        )}
        {renderPicker()}
      </div>
    ) : (
      <div className="flex flex-col gap-5">
        {renderGroup("building")}
        {renderGroup("recipe")}
      </div>
    );

  const isPicker = view === "picker";
  const title = isPicker ? pickerTitle() : t("title");

  if (isDesktop) {
    return (
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!next) handleClose();
        }}
      >
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            {!isPicker && (
              <DialogDescription>{t("description")}</DialogDescription>
            )}
          </DialogHeader>
          {body}
          {!isPicker && (
            <DialogFooter className="gap-3">
              <div className="flex w-full min-w-0 flex-col gap-3">
                {footer}
                <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                  {actions}
                </div>
              </div>
            </DialogFooter>
          )}
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) handleClose();
      }}
    >
      <SheetContent>
        <SheetHeader>
          <SheetTitle>{title}</SheetTitle>
          {!isPicker && (
            <p className="text-sm text-muted-foreground">
              {t("description")}
            </p>
          )}
        </SheetHeader>
        <div className="flex-1 overflow-y-auto px-4 py-2">{body}</div>
        {!isPicker && (
          <SheetFooter>
            <div className="flex w-full min-w-0 flex-col gap-3">
              {footer}
              <div className="flex flex-col gap-2">{actions}</div>
            </div>
          </SheetFooter>
        )}
      </SheetContent>
    </Sheet>
  );
}

export default BuildingReplace;
