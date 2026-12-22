import {
  useCallback,
  useMemo,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent,
  type MouseEvent,
} from "react";
import { useTranslation } from "react-i18next";
import { cn } from "cn";
import { ItemIcon } from "~/components/ItemIcon";
import { Tabs, TabsList, TabsTrigger } from "~/components/ui/tabs";
import { useLocale } from "~/utils/i18n";
import { isZhLocale, itemName } from "~/utils/item-name";
import {
  cellsOf,
  firstCell,
  getGrid,
  moveInGrid,
  recipeCellName,
  type GridDirection,
  type GridPos,
  type RecipeGridCell,
  type RecipeGridTab,
} from "~/utils/recipe-grid";

export interface RecipeGridSelection {
  recipe_id: number;
  item_id: number;
  name: string;
  icon_path: string;
  upgrades?: number[];
}

export interface RecipeGridLabels {
  things?: string;
  buildings?: string;
  gridAriaLabel?: string;
  hint?: string;
}

export interface RecipeGridProps {
  selected?: number | number[] | null;
  selectedRecipe?: number | null;
  onSelect: (cell: RecipeGridSelection | null) => void;
  initialTab?: RecipeGridTab;
  mode?: "item" | "recipe";
  labels?: RecipeGridLabels;
  className?: string;
}

const GRID_KEYS = new Set<string>([
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Home",
  "End",
]);

function posKey(row: number, col: number): string {
  return `${row}:${col}`;
}

function findDefaultFocusPos(
  grid: (RecipeGridCell | null)[][],
  mode: "item" | "recipe",
  selectedItemIds: Set<number>,
  selectedRecipe: number | null | undefined,
  tab: RecipeGridTab
): GridPos | null {
  if (mode === "recipe" && typeof selectedRecipe === "number") {
    for (let r = 0; r < grid.length; r++) {
      for (let c = 0; c < grid[r].length; c++) {
        if (grid[r][c]?.recipe_id === selectedRecipe) return { row: r, col: c };
      }
    }
  } else if (mode === "item" && selectedItemIds.size > 0) {
    for (const id of selectedItemIds) {
      const locs = cellsOf(id, tab);
      if (locs.length > 0) return { row: locs[0].row, col: locs[0].col };
    }
  }
  return firstCell(grid);
}

/**
 * 14 列合成面板（物品 / 建筑两页）：
 * 支持方向键与 Home/End 跳过空格移动、单一 Tab 焦点入口（roving tabindex），
 * item 模式下同一物品的多个配方格同步高亮，recipe 模式下仅高亮指定配方格。
 */
export function RecipeGrid({
  selected,
  selectedRecipe,
  onSelect,
  initialTab = "thing",
  mode = "item",
  labels,
  className,
}: RecipeGridProps) {
  const { t } = useTranslation();
  const locale = useLocale();
  const isZh = isZhLocale(locale);

  const [tab, setTab] = useState<RecipeGridTab>(initialTab);
  const grid = useMemo(() => getGrid(tab), [tab]);

  const selectedItemIds = useMemo(() => {
    const ids = new Set<number>();
    if (Array.isArray(selected)) {
      for (const id of selected) {
        if (typeof id === "number" && Number.isFinite(id)) ids.add(id);
      }
    } else if (typeof selected === "number" && Number.isFinite(selected)) {
      ids.add(selected);
    }
    return ids;
  }, [selected]);

  const defaultFocusPos = findDefaultFocusPos(
    grid,
    mode,
    selectedItemIds,
    selectedRecipe,
    tab
  );

  const [focusedPos, setFocusedPos] = useState<GridPos | null>(null);
  const [hoveredCell, setHoveredCell] = useState<RecipeGridCell | null>(null);
  const [focusedCell, setFocusedCell] = useState<RecipeGridCell | null>(null);

  const gridRef = useRef<HTMLDivElement | null>(null);

  const activeFocusPos = useMemo<GridPos | null>(() => {
    if (
      focusedPos &&
      grid[focusedPos.row]?.[focusedPos.col] != null
    ) {
      return focusedPos;
    }
    return defaultFocusPos;
  }, [focusedPos, grid, defaultFocusPos]);

  const getCellDisplayName = useCallback(
    (cell: RecipeGridCell) =>
      mode === "recipe"
        ? recipeCellName(cell, locale)
        : itemName(cell.item_id, locale),
    [locale, mode]
  );

  const isCellSelected = useCallback(
    (cell: RecipeGridCell) =>
      mode === "recipe"
        ? selectedRecipe === cell.recipe_id
        : selectedItemIds.has(cell.item_id),
    [mode, selectedItemIds, selectedRecipe]
  );

  const handleCellClick = useCallback(
    (cell: RecipeGridCell) => {
      if (isCellSelected(cell)) {
        onSelect(null);
        return;
      }
      const selection: RecipeGridSelection = {
        recipe_id: cell.recipe_id,
        item_id: cell.item_id,
        name: getCellDisplayName(cell),
        icon_path: cell.icon_path,
      };
      if (cell.upgrades && cell.upgrades.length > 0) {
        selection.upgrades = cell.upgrades;
      }
      onSelect(selection);
    },
    [getCellDisplayName, isCellSelected, onSelect]
  );

  const resolveCellFromEvent = useCallback(
    (target: EventTarget | null): { cell: RecipeGridCell; row: number; col: number } | null => {
      if (!(target instanceof Element)) return null;
      const btn = target.closest<HTMLButtonElement>("button[data-row][data-col]");
      if (!btn) return null;
      const row = Number(btn.dataset.row);
      const col = Number(btn.dataset.col);
      const cell = grid[row]?.[col];
      return cell ? { cell, row, col } : null;
    },
    [grid]
  );

  // 通过事件委托避免为 112 个格子逐个创建 ref 与 5 个事件闭包，减轻水合开销
  const handleGridClick = useCallback(
    (e: MouseEvent<HTMLDivElement>) => {
      const hit = resolveCellFromEvent(e.target);
      if (hit) handleCellClick(hit.cell);
    },
    [handleCellClick, resolveCellFromEvent]
  );

  const handleGridMouseOver = useCallback(
    (e: MouseEvent<HTMLDivElement>) => {
      const hit = resolveCellFromEvent(e.target);
      setHoveredCell((prev) =>
        hit
          ? prev?.recipe_id === hit.cell.recipe_id
            ? prev
            : hit.cell
          : null
      );
    },
    [resolveCellFromEvent]
  );

  const handleGridFocus = useCallback(
    (e: FocusEvent<HTMLDivElement>) => {
      const hit = resolveCellFromEvent(e.target);
      if (!hit) return;
      setFocusedPos({ row: hit.row, col: hit.col });
      setFocusedCell(hit.cell);
    },
    [resolveCellFromEvent]
  );

  const handleGridBlur = useCallback(
    (e: FocusEvent<HTMLDivElement>) => {
      const hit = resolveCellFromEvent(e.target);
      if (!hit) return;
      setFocusedCell((prev) =>
        prev?.recipe_id === hit.cell.recipe_id ? null : prev
      );
    },
    [resolveCellFromEvent]
  );

  const handleGridKeyDown = useCallback(
    (e: KeyboardEvent<HTMLDivElement>) => {
      if (!GRID_KEYS.has(e.key)) return;
      const hit = resolveCellFromEvent(e.target);
      if (!hit) return;
      e.preventDefault();
      const next = moveInGrid(grid, { row: hit.row, col: hit.col }, e.key as GridDirection);
      if (next.row === hit.row && next.col === hit.col) return;
      setFocusedPos(next);
      const nextBtn = gridRef.current?.querySelector<HTMLButtonElement>(
        `button[data-row="${next.row}"][data-col="${next.col}"]`
      );
      nextBtn?.focus();
    },
    [grid, resolveCellFromEvent]
  );

  // 底部名称行：优先显示悬停格 > 聚焦格 > 已选项
  const captionInfo = useMemo<{
    itemId: number;
    iconPath?: string;
    name: string;
  } | null>(() => {
    const activeCell = hoveredCell ?? focusedCell;
    if (activeCell) {
      return {
        itemId: activeCell.item_id,
        iconPath: activeCell.icon_path,
        name: getCellDisplayName(activeCell),
      };
    }
    if (mode === "recipe" && typeof selectedRecipe === "number") {
      for (const tabKey of ["thing", "building"] as const) {
        for (const row of getGrid(tabKey)) {
          for (const cell of row) {
            if (cell && cell.recipe_id === selectedRecipe) {
              return {
                itemId: cell.item_id,
                iconPath: cell.icon_path,
                name: recipeCellName(cell, locale),
              };
            }
          }
        }
      }
    }
    if (mode === "item" && selectedItemIds.size > 0) {
      const firstId = selectedItemIds.values().next().value;
      if (typeof firstId === "number") {
        return {
          itemId: firstId,
          name: itemName(firstId, locale),
        };
      }
    }
    return null;
  }, [focusedCell, getCellDisplayName, hoveredCell, locale, mode, selectedItemIds, selectedRecipe]);

  const thingsLabel = labels?.things ?? t("things");
  const buildingsLabel = labels?.buildings ?? t("buildings");
  const gridAriaLabel =
    labels?.gridAriaLabel ?? (isZh ? "合成面板" : "Recipe panel");

  return (
    <div
      data-slot="recipe-grid"
      className={cn("flex w-full min-w-0 flex-col gap-2", className)}
    >
      <Tabs
        value={tab}
        onValueChange={(value) => {
          if (value === "thing" || value === "building") {
            setTab(value);
            setFocusedPos(null);
            setHoveredCell(null);
            setFocusedCell(null);
          }
        }}
      >
        <TabsList className="w-full">
          <TabsTrigger value="thing">{thingsLabel}</TabsTrigger>
          <TabsTrigger value="building">{buildingsLabel}</TabsTrigger>
        </TabsList>
      </Tabs>

      <div
        ref={gridRef}
        role="group"
        aria-label={gridAriaLabel}
        onClick={handleGridClick}
        onMouseOver={handleGridMouseOver}
        onMouseLeave={() => setHoveredCell(null)}
        onFocus={handleGridFocus}
        onBlur={handleGridBlur}
        onKeyDown={handleGridKeyDown}
        className="grid w-full min-w-0 grid-cols-14 gap-px overflow-hidden rounded-md border border-border bg-border"
      >
        {grid.map((row, r) =>
          row.map((cell, c) => {
            const key = posKey(r, c);
            if (!cell) {
              return (
                <span
                  key={key}
                  aria-hidden="true"
                  className="recipe-cell-empty"
                />
              );
            }

            const pressed = isCellSelected(cell);
            const cellLabel = getCellDisplayName(cell);
            const isTabStop =
              activeFocusPos?.row === r && activeFocusPos?.col === c;

            return (
              <button
                key={key}
                type="button"
                tabIndex={isTabStop ? 0 : -1}
                aria-pressed={pressed}
                aria-label={cellLabel}
                title={cellLabel}
                data-item-id={cell.item_id}
                data-recipe-id={cell.recipe_id}
                data-row={r}
                data-col={c}
                className={pressed ? "recipe-cell recipe-cell-active" : "recipe-cell"}
              >
                <img
                  src={`/images/${cell.icon_path}.png`}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  className="size-full object-contain select-none"
                />
              </button>
            );
          })
        )}
      </div>

      <div
        data-slot="recipe-grid-caption"
        aria-live="polite"
        className="flex h-7 min-w-0 items-center gap-1.5 text-sm text-muted-foreground"
      >
        {captionInfo ? (
          <>
            <ItemIcon
              id={captionInfo.itemId}
              iconPath={captionInfo.iconPath}
              size={18}
              alt=""
            />
            <span className="truncate font-medium text-foreground">
              {captionInfo.name}
            </span>
          </>
        ) : labels?.hint ? (
          <span className="truncate">{labels.hint}</span>
        ) : null}
      </div>
    </div>
  );
}

export default RecipeGrid;
