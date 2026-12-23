import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { useTranslation } from "react-i18next";
import { SearchIcon } from "lucide-react";
import { cn } from "cn";
import { Input } from "~/components/ui/input";
import { ItemIcon } from "~/components/ItemIcon";
import { itemName, searchItems } from "~/utils/item-name";
import { buildSearchTarget } from "~/utils/nav";

type Suggestion =
  | { kind: "item"; itemId: number; label: string }
  | { kind: "keyword"; query: string };

function isEditableElement(el: Element | null): boolean {
  if (!el || !(el instanceof HTMLElement)) return false;
  const tag = el.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  if (el.isContentEditable) return true;
  return Boolean(el.closest("[contenteditable='true']"));
}

export function SearchBox({
  locale,
  className,
}: {
  locale: string;
  className?: string;
}) {
  const { t } = useTranslation("shell");
  const navigate = useNavigate();
  const location = useLocation();
  const listboxId = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const composingRef = useRef(false);

  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);

  // 路由上的 keyword 变化时同步到输入框（输入中不打断）
  useEffect(() => {
    if (document.activeElement === inputRef.current) return;
    // 只有首页列表的 keyword 是全站搜索；蓝图集、用户主页的是各自范围内的搜索
    const isHomeList = /^\/[^/]+\/?$/.test(location.pathname);
    const sp = new URLSearchParams(isHomeList ? location.search : "");
    setQuery(sp.get("keyword") ?? "");
  }, [location.pathname, location.search]);

  // 快捷键 "/" 聚焦搜索框，正在输入表单时不拦截
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return;
      if (isEditableElement(document.activeElement)) return;
      e.preventDefault();
      inputRef.current?.focus();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const trimmed = query.trim();

  const suggestions = useMemo<Suggestion[]>(() => {
    if (!trimmed) return [];
    const items: Suggestion[] = searchItems(trimmed, locale)
      .slice(0, 6)
      .map((itemId) => ({
        kind: "item",
        itemId,
        label: itemName(itemId, locale),
      }));
    items.push({ kind: "keyword", query: trimmed });
    return items;
  }, [trimmed, locale]);

  const showList = open && suggestions.length > 0;
  const safeActiveIndex =
    activeIndex >= 0 && activeIndex < suggestions.length ? activeIndex : -1;

  const submitItem = (itemId: number) => {
    // 产物条件由列表页显示，输入框留着文字会被当成标题条件
    setQuery("");
    setOpen(false);
    setActiveIndex(-1);
    navigate(
      buildSearchTarget({
        locale,
        currentPathname: location.pathname,
        currentSearch: location.search,
        itemId,
      })
    );
  };

  const submitKeyword = (keyword: string) => {
    setOpen(false);
    setActiveIndex(-1);
    navigate(
      buildSearchTarget({
        locale,
        currentPathname: location.pathname,
        currentSearch: location.search,
        keyword,
      })
    );
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    // 输入法组词期间不触发提交
    if (composingRef.current || e.nativeEvent.isComposing || e.keyCode === 229) {
      return;
    }

    if (e.key === "ArrowDown") {
      if (suggestions.length === 0) return;
      e.preventDefault();
      if (!open) {
        setOpen(true);
        setActiveIndex(0);
      } else {
        setActiveIndex((prev) =>
          prev < suggestions.length - 1 ? prev + 1 : 0
        );
      }
      return;
    }

    if (e.key === "ArrowUp") {
      if (!showList) return;
      e.preventDefault();
      setActiveIndex((prev) =>
        prev > 0 ? prev - 1 : suggestions.length - 1
      );
      return;
    }

    if (e.key === "Escape") {
      if (open) {
        e.preventDefault();
        setOpen(false);
        setActiveIndex(-1);
      }
      return;
    }

    if (e.key === "Enter") {
      e.preventDefault();
      if (showList && safeActiveIndex >= 0 && suggestions[safeActiveIndex]) {
        const chosen = suggestions[safeActiveIndex];
        if (chosen.kind === "item") {
          submitItem(chosen.itemId);
        } else {
          submitKeyword(chosen.query);
        }
      } else {
        submitKeyword(query);
      }
    }
  };

  const activeDescendant =
    showList && safeActiveIndex >= 0
      ? `${listboxId}-opt-${safeActiveIndex}`
      : undefined;

  return (
    <div
      ref={containerRef}
      className={cn("relative", className)}
      onBlur={(e) => {
        if (!containerRef.current?.contains(e.relatedTarget as Node | null)) {
          setOpen(false);
          setActiveIndex(-1);
        }
      }}
    >
      <SearchIcon
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
      />
      <Input
        ref={inputRef}
        type="search"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={showList}
        aria-controls={listboxId}
        aria-activedescendant={activeDescendant}
        aria-label={t("search_label")}
        placeholder={t("search_placeholder")}
        autoComplete="off"
        value={query}
        className="pl-9"
        onFocus={() => {
          if (trimmed) setOpen(true);
        }}
        onChange={(e) => {
          const val = e.target.value;
          setQuery(val);
          setOpen(val.trim().length > 0);
          setActiveIndex(-1);
        }}
        onCompositionStart={() => {
          composingRef.current = true;
        }}
        onCompositionEnd={() => {
          composingRef.current = false;
        }}
        onKeyDown={handleKeyDown}
      />

      {showList && (
        <div
          id={listboxId}
          role="listbox"
          aria-label={t("search_suggestions")}
          className="absolute inset-x-0 top-[calc(100%+6px)] z-40 max-h-80 overflow-y-auto rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-lg"
        >
          {suggestions.map((item, idx) => {
            const isActive = idx === safeActiveIndex;
            const optId = `${listboxId}-opt-${idx}`;
            if (item.kind === "item") {
              return (
                <button
                  key={`item-${item.itemId}`}
                  id={optId}
                  type="button"
                  role="option"
                  aria-selected={isActive}
                  tabIndex={-1}
                  className={cn(
                    "flex min-h-10 max-md:min-h-11 w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left text-sm transition-colors",
                    isActive
                      ? "bg-accent text-accent-foreground"
                      : "hover:bg-accent/70"
                  )}
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => submitItem(item.itemId)}
                >
                  <ItemIcon id={item.itemId} size={22} alt="" />
                  <span className="min-w-0 flex-1 truncate">{item.label}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {t("search_filter_by_item")}
                  </span>
                </button>
              );
            }
            return (
              <button
                key="keyword-option"
                id={optId}
                type="button"
                role="option"
                aria-selected={isActive}
                tabIndex={-1}
                className={cn(
                  "flex min-h-10 max-md:min-h-11 w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left text-sm transition-colors",
                  isActive
                    ? "bg-accent text-accent-foreground"
                    : "hover:bg-accent/70"
                )}
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setActiveIndex(idx)}
                onClick={() => submitKeyword(item.query)}
              >
                <SearchIcon
                  aria-hidden="true"
                  className="size-4 shrink-0 text-muted-foreground"
                />
                <span className="min-w-0 flex-1 truncate">
                  {t("search_title_contains", { query: item.query })}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
