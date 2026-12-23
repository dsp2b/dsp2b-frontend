import {
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
} from "react";
import { useFetcher } from "react-router";
import { useTranslation } from "react-i18next";
import { PlusIcon, SearchIcon } from "lucide-react";
import { cn } from "cn";

import { ErrBuleprint } from "~/code/user";
import { Alert, AlertDescription } from "~/components/ui/alert";
import { Button } from "~/components/ui/button";
import { Checkbox } from "~/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "~/components/ui/dialog";
import { Field, FieldLabel } from "~/components/ui/field";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "~/components/ui/input-group";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "~/components/ui/sheet";
import { Spinner } from "~/components/ui/spinner";
import { useIsDesktop } from "~/lib/use-is-desktop";

interface CollectOption {
  id: string;
  title: string;
  path: string[];
  checked: boolean;
}

export function CollectDialog({
  open,
  onOpenChange,
  blueprintId,
  locale,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  blueprintId: string;
  locale: string;
  onSaved: (collected: boolean) => void;
}) {
  const { t } = useTranslation("detail");
  const isDesktop = useIsDesktop();

  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [items, setItems] = useState<CollectOption[]>([]);
  const [initialChecked, setInitialChecked] = useState<Set<string>>(
    () => new Set()
  );
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [query, setQuery] = useState("");

  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const [draftTitle, setDraftTitle] = useState("");
  const [draftPrivate, setDraftPrivate] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const draftInputRef = useRef<HTMLInputElement>(null);
  const submittedTitleRef = useRef("");
  const createFetcher = useFetcher<{
    code?: number;
    msg?: string;
    data?: unknown;
  }>();
  const creating = createFetcher.state !== "idle";
  const handledCreateRef = useRef(createFetcher.data);

  const settleCreate = useEffectEvent(
    (body: { code?: number; msg?: string; data?: unknown }) => {
      if (body.code === 0 && typeof body.data === "string") {
        const title = submittedTitleRef.current;
        const created: CollectOption = {
          id: body.data,
          title,
          path: [title],
          checked: false,
        };
        setItems((prev) => [created, ...prev]);
        setSelected((prev) => new Set(prev).add(created.id));
        setDraftTitle("");
        setDraftPrivate(false);
        setQuery("");
      } else {
        setCreateError(body.msg || t("collect_create_failed"));
      }
    }
  );

  useEffect(() => {
    const data = createFetcher.data;
    if (
      createFetcher.state !== "idle" ||
      !data ||
      handledCreateRef.current === data
    ) {
      return;
    }
    handledCreateRef.current = data;
    settleCreate(data);
  }, [createFetcher.state, createFetcher.data]);

  const fetchCollections = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    setSaveError(null);
    try {
      const resp = await fetch(
        `/web-api/blueprint/${encodeURIComponent(blueprintId)}?action=collect`,
        {
          method: "GET",
          credentials: "same-origin",
          headers: { Accept: "application/json" },
        }
      );
      if (!resp.ok) {
        let msg = t("collect_load_failed");
        try {
          const body = (await resp.json()) as { msg?: string };
          if (body?.msg) msg = body.msg;
        } catch {
          // 忽略解析失败
        }
        setLoadError(msg);
        return;
      }
      const data = (await resp.json()) as { collection?: CollectOption[] };
      const list = Array.isArray(data.collection) ? data.collection : [];
      setItems(list);
      const checked = new Set(list.filter((c) => c.checked).map((c) => c.id));
      setInitialChecked(checked);
      setSelected(new Set(checked));
    } catch {
      setLoadError(t("collect_load_failed"));
    } finally {
      setLoading(false);
    }
  }, [blueprintId, t]);

  useEffect(() => {
    if (open) {
      void fetchCollections();
    }
  }, [open, fetchCollections]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return items;
    return items.filter((item) =>
      item.path.some((part) => part.toLowerCase().includes(needle))
    );
  }, [items, query]);

  const toggleItem = (id: string) => {
    setSaveError(null);
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleCreate = () => {
    const title = draftTitle.trim();
    if (!title || creating) {
      draftInputRef.current?.focus();
      return;
    }
    submittedTitleRef.current = title;
    setCreateError(null);
    createFetcher.submit(
      { title, public: draftPrivate ? 2 : 1 },
      {
        method: "POST",
        encType: "application/json",
        action: `/${locale}/create/collection`,
      }
    );
  };

  const handleSave = async () => {
    if (saving) return;
    const add: string[] = [];
    const remove: string[] = [];
    for (const id of selected) {
      if (!initialChecked.has(id)) add.push(id);
    }
    for (const id of initialChecked) {
      if (!selected.has(id)) remove.push(id);
    }

    if (add.length === 0 && remove.length === 0) {
      onOpenChange(false);
      return;
    }

    setSaving(true);
    setSaveError(null);
    try {
      const resp = await fetch(
        `/web-api/blueprint/${encodeURIComponent(blueprintId)}`,
        {
          method: "POST",
          credentials: "same-origin",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify({ action: "collect", add, remove }),
        }
      );
      let body: { code?: number; msg?: string } | null = null;
      try {
        body = (await resp.json()) as { code?: number; msg?: string };
      } catch {
        body = null;
      }
      if (!resp.ok || (body && body.code !== undefined && body.code !== 0)) {
        if (body?.code === ErrBuleprint.CollectionCountLimit) {
          setSaveError(t("collect_limit_reached"));
        } else {
          setSaveError(body?.msg || t("collect_save_failed"));
        }
        return;
      }
      onSaved(selected.size > 0);
      onOpenChange(false);
    } catch {
      setSaveError(t("collect_save_failed"));
    } finally {
      setSaving(false);
    }
  };

  const content = (
    <div className="flex flex-col gap-3">
      <InputGroup>
        <InputGroupAddon>
          <SearchIcon />
        </InputGroupAddon>
        <InputGroupInput
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t("collect_search")}
          aria-label={t("collect_search")}
        />
      </InputGroup>

      {loadError ? (
        <Alert variant="destructive">
          <AlertDescription className="flex items-center justify-between gap-2">
            <span>{loadError}</span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void fetchCollections()}
            >
              {t("code_retry")}
            </Button>
          </AlertDescription>
        </Alert>
      ) : loading ? (
        <div className="flex items-center justify-center py-8 text-muted-foreground">
          <Spinner />
        </div>
      ) : filtered.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">
          {items.length > 0 ? t("collect_no_match") : t("collect_empty")}
        </p>
      ) : (
        <ul
          className="flex max-h-64 flex-col gap-1 overflow-y-auto overscroll-contain pr-1"
          aria-label={t("collect_title")}
        >
          {filtered.map((item) => {
            const checked = selected.has(item.id);
            const checkboxId = `collect-item-${item.id}`;
            return (
              <li key={item.id}>
                <label
                  htmlFor={checkboxId}
                  className={cn(
                    "flex min-h-11 cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-2 text-sm transition-colors hover:bg-muted/60 md:min-h-9",
                    checked && "bg-primary/10"
                  )}
                >
                  <Checkbox
                    id={checkboxId}
                    checked={checked}
                    onCheckedChange={() => toggleItem(item.id)}
                  />
                  <span className="min-w-0 flex-1 truncate">
                    {item.path.length > 1 && (
                      <span className="text-muted-foreground">
                        {item.path.slice(0, -1).join(" / ")} /{" "}
                      </span>
                    )}
                    <span className="text-foreground">{item.title}</span>
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
      )}

      {/* 弹窗内直接新建蓝图集 */}
      <div
        className="flex flex-col gap-2 border-t border-border pt-3"
        onKeyDown={(e) => {
          if (e.key === "Enter" && e.target === draftInputRef.current) {
            e.preventDefault();
            handleCreate();
          }
        }}
      >
        <InputGroup>
          <InputGroupInput
            ref={draftInputRef}
            value={draftTitle}
            onChange={(e) => setDraftTitle(e.target.value)}
            maxLength={40}
            placeholder={t("collect_create_placeholder")}
            aria-label={t("collect_create_placeholder")}
            disabled={creating || saving}
          />
          <InputGroupAddon align="inline-end">
            <Button
              type="button"
              size="sm"
              variant="outline"
              busy={creating}
              disabled={!draftTitle.trim() || creating || saving}
              onClick={handleCreate}
            >
              <PlusIcon data-icon="inline-start" />
              {t("collect_create_btn")}
            </Button>
          </InputGroupAddon>
        </InputGroup>
        <Field orientation="horizontal">
          <Checkbox
            id="collect-create-private"
            checked={draftPrivate}
            onCheckedChange={(v) => setDraftPrivate(Boolean(v))}
            disabled={creating || saving}
          />
          <FieldLabel htmlFor="collect-create-private">
            {t("collect_create_private")}
          </FieldLabel>
        </Field>
        {createError && (
          <p role="alert" className="text-sm text-destructive">
            {createError}
          </p>
        )}
      </div>

      {saveError && (
        <Alert variant="destructive">
          <AlertDescription>{saveError}</AlertDescription>
        </Alert>
      )}
    </div>
  );

  const footerButtons = (
    <>
      <Button
        type="button"
        variant="outline"
        onClick={() => onOpenChange(false)}
        disabled={saving}
      >
        {t("delete_cancel")}
      </Button>
      <Button
        type="button"
        busy={saving}
        disabled={loading || saving || Boolean(loadError)}
        onClick={() => void handleSave()}
      >
        {t("collect_save")}
      </Button>
    </>
  );

  if (isDesktop) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("collect_title")}</DialogTitle>
            <DialogDescription>{t("collect_desc")}</DialogDescription>
          </DialogHeader>
          {content}
          <DialogFooter>{footerButtons}</DialogFooter>
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent>
        <SheetHeader>
          <SheetTitle>{t("collect_title")}</SheetTitle>
          <SheetDescription>{t("collect_desc")}</SheetDescription>
        </SheetHeader>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-2">{content}</div>
        <SheetFooter className="flex-row justify-end gap-2">
          {footerButtons}
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
