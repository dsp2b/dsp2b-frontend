import {
  useEffect,
  useEffectEvent,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useTranslation } from "react-i18next";
import { useFetcher } from "react-router";
import { Combobox as ComboboxPrimitive } from "@base-ui/react/combobox";
import { ChevronDownIcon, PlusIcon, SearchIcon } from "lucide-react";

import { Button } from "~/components/ui/button";
import { ComboboxItem } from "~/components/ui/combobox";
import { Checkbox } from "~/components/ui/checkbox";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "~/components/ui/empty";
import { Field, FieldLabel } from "~/components/ui/field";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "~/components/ui/input-group";
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverTitle,
  PopoverTrigger,
} from "~/components/ui/popover";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "~/components/ui/sheet";
import { useLocale } from "~/utils/i18n";
import {
  flattenTree,
  searchCollections,
  type CollectionTree,
  type FlatCollection,
} from "~/utils/collection-tree";

// 单选时列表第一行“不选”用的值
const NONE_ID = "__none__";

export type CreatedCollection = Pick<CollectionTree, "id" | "title">;

type CommonProps = {
  // 用户的全部蓝图集（树）；文字取自 collection_edit 命名空间
  collections: CollectionTree[];
  // 不列出的 id，例如正在编辑的蓝图集及其下级
  excludeIds?: readonly string[];
  // 列表下方直接按名称新建，默认公开
  allowCreate?: boolean;
  // 新建成功后通知页面把新蓝图集加进自己的树
  onCreated?: (collection: CreatedCollection) => void;
  placeholder?: string;
  disabled?: boolean;
  id?: string;
  className?: string;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
};

type SingleProps = CommonProps & {
  multiple?: false;
  value: string | null;
  onChange: (value: string | null) => void;
  // 传入后单选列表第一行是“不选”，触发按钮在未选择时显示它；不传则没有这一行
  noneLabel?: string;
};

type MultipleProps = CommonProps & {
  multiple: true;
  value: string[];
  onChange: (value: string[]) => void;
};

export type CollectionPickerProps = SingleProps | MultipleProps;

type CreateResponse = { code?: number; msg?: string; data?: unknown };

// 与样式里的 md 断点一致：821px 起用气泡，以下用底部面板。服务端不知道宽度，先按桌面渲染
const DESKTOP_QUERY = "(min-width: 821px)";
function subscribeDesktop(callback: () => void) {
  const media = window.matchMedia(DESKTOP_QUERY);
  media.addEventListener("change", callback);
  return () => media.removeEventListener("change", callback);
}
const getDesktop = () => window.matchMedia(DESKTOP_QUERY).matches;
const getServerDesktop = () => true;

export function CollectionPicker(props: CollectionPickerProps) {
  const { t, i18n } = useTranslation("collection_edit");
  const lng = useLocale();
  const isDesktop = useSyncExternalStore(
    subscribeDesktop,
    getDesktop,
    getServerDesktop
  );
  const {
    collections,
    excludeIds,
    allowCreate = false,
    onCreated,
    disabled = false,
    id: idProp,
    className,
  } = props;
  const multiple = props.multiple === true;
  const value: string | string[] | null = props.value;
  const onChange = props.onChange as (value: string | string[] | null) => void;
  const fallbackId = useId();
  const triggerId = idProp ?? fallbackId;

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  // 页面没有把新建的节点放回树里时，选择器自己也记得它，触发按钮才显示得出名称
  const [created, setCreated] = useState<FlatCollection[]>([]);
  const createFetcher = useFetcher<CreateResponse>();
  const [draft, setDraft] = useState("");
  const [createPrivate, setCreatePrivate] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const submittedTitle = useRef("");
  const draftInput = useRef<HTMLInputElement>(null);
  const handled = useRef<CreateResponse | undefined>(undefined);

  const flat = useMemo(() => flattenTree(collections), [collections]);
  const items = useMemo(
    () =>
      flat
        .filter((item) => !excludeIds?.includes(item.id))
        .concat(created.filter((item) => !flat.some((f) => f.id === item.id))),
    [flat, excludeIds, created]
  );
  const noneLabel = multiple ? undefined : (props as SingleProps).noneLabel;
  const allItems = useMemo(
    () =>
      noneLabel
        ? [
            { id: NONE_ID, title: noneLabel, path: [noneLabel], depth: 0 },
            ...items,
          ]
        : items,
    [items, noneLabel]
  );
  const itemCollection = useMemo(
    () =>
      ComboboxPrimitive.createItems(allItems, {
        getValue: (item) => item.id,
        getLabel: (item) => item.title,
      }),
    [allItems]
  );
  const filtered = useMemo(
    () => searchCollections(allItems, query),
    [allItems, query]
  );
  // 有“不选”一行时它总在，所以只看有没有真正的蓝图集
  const listEmpty = !filtered.some((item) => item.id !== NONE_ID);
  // 关闭时清掉搜索词和新建的错误，下次打开从头开始
  const changeOpen = (next: boolean) => {
    setOpen(next);
    if (!next) {
      setQuery("");
      setCreateError(null);
    }
  };

  const selectedIds = Array.isArray(value)
    ? value
    : value
      ? [value]
      : noneLabel
        ? [NONE_ID]
        : [];
  const selectedTitles = allItems
    .filter((item) => selectedIds.includes(item.id))
    .map((item) => item.title);
  const empty = selectedTitles.length === 0;
  const triggerLabel = empty
    ? (props.placeholder ?? t("picker_placeholder"))
    : new Intl.ListFormat(i18n.language, {
        type: "unit",
        style: "narrow",
      }).format(selectedTitles);

  const select = (id: string) => {
    if (multiple) {
      const current = Array.isArray(value) ? value : [];
      if (!current.includes(id)) {
        onChange([...current, id]);
      }
      return;
    }
    onChange(id === NONE_ID ? null : id);
    changeOpen(false);
  };

  // 新建走蓝图集编辑页的 action：标题重复、次数过多等错误原样显示在输入框下
  const creating = createFetcher.state !== "idle";
  const settleCreate = useEffectEvent((data: CreateResponse) => {
    if (data.code === 0 && typeof data.data === "string") {
      const item: FlatCollection = {
        id: data.data,
        title: submittedTitle.current,
        path: [submittedTitle.current],
        depth: 0,
      };
      setCreated((list) => [...list, item]);
      onCreated?.({ id: item.id, title: item.title });
      setDraft("");
      setCreatePrivate(false);
      setQuery("");
      select(item.id);
    } else {
      setCreateError(data.msg || t("picker_create_failed"));
    }
  });
  useEffect(() => {
    const data = createFetcher.data;
    if (createFetcher.state !== "idle" || !data || handled.current === data) {
      return;
    }
    handled.current = data;
    settleCreate(data);
  }, [createFetcher.state, createFetcher.data]);

  const submitCreate = () => {
    const title = draft.trim();
    if (!title || creating) {
      draftInput.current?.focus();
      return;
    }
    submittedTitle.current = title;
    setCreateError(null);
    createFetcher.submit(
      { title, public: createPrivate ? 2 : 1 },
      {
        method: "POST",
        encType: "application/json",
        action: `/${lng}/create/collection`,
      }
    );
  };

  const panel = (
    <ComboboxPrimitive.Root
      inline
      open={open}
      onOpenChange={changeOpen}
      items={itemCollection}
      filteredItems={filtered}
      inputValue={query}
      onInputValueChange={setQuery}
      multiple={multiple}
      value={Array.isArray(value) ? value : value ?? (noneLabel ? NONE_ID : null)}
      onValueChange={(next) => {
        if (next === null) {
          return;
        }
        if (Array.isArray(next)) {
          onChange(next);
          return;
        }
        select(next);
      }}
      disabled={disabled}
    >
      <InputGroup>
        <InputGroupAddon>
          <SearchIcon />
        </InputGroupAddon>
        <ComboboxPrimitive.Input
          render={<InputGroupInput />}
          placeholder={t("picker_search_placeholder")}
          aria-label={t("picker_search_placeholder")}
        />
      </InputGroup>
      <ComboboxPrimitive.List className="max-h-72 scroll-py-1 overflow-y-auto overscroll-contain p-1">
        {(item: FlatCollection) => (
          <ComboboxItem
            key={item.id}
            value={item.id}
            className={item.id === NONE_ID ? "text-muted-foreground" : undefined}
          >
            {item.path.length > 1 && (
              <span className="text-muted-foreground">
                {item.path.slice(0, -1).join(" / ")} /{" "}
              </span>
            )}
            {item.title}
          </ComboboxItem>
        )}
      </ComboboxPrimitive.List>
      {listEmpty && (
        <Empty className="py-3">
          <EmptyHeader>
            <EmptyTitle>
              {items.length ? t("picker_no_match") : t("picker_empty")}
            </EmptyTitle>
            {allowCreate && items.length === 0 && (
              <EmptyDescription>{t("picker_empty_create_hint")}</EmptyDescription>
            )}
          </EmptyHeader>
        </Empty>
      )}
      {allowCreate && (
        // 不用 <form>：选择器经常放在页面的表单里，表单不能嵌套
        <div
          className="mt-2 flex flex-col gap-2 border-t border-border pt-2"
          onKeyDown={(event) => {
            if (event.key === "Enter" && event.target === draftInput.current) {
              event.preventDefault();
              submitCreate();
            }
          }}
        >
          <InputGroup>
            <InputGroupInput
              ref={draftInput}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              maxLength={40}
              placeholder={t("picker_create_placeholder")}
              aria-label={t("picker_create_label")}
              disabled={disabled || creating}
            />
            <InputGroupAddon align="inline-end">
              <Button
                size="sm"
                busy={creating}
                disabled={disabled || !draft.trim()}
                onClick={submitCreate}
              >
                <PlusIcon data-icon="inline-start" />
                {t("picker_create_label")}
              </Button>
            </InputGroupAddon>
          </InputGroup>
          <Field orientation="horizontal">
            <Checkbox
              id={`${triggerId}-private`}
              checked={createPrivate}
              onCheckedChange={setCreatePrivate}
              disabled={disabled || creating}
            />
            <FieldLabel htmlFor={`${triggerId}-private`}>
              {t("picker_create_private")}
            </FieldLabel>
          </Field>
          {createError && (
            <p role="alert" className="text-sm text-destructive">
              {createError}
            </p>
          )}
        </div>
      )}
    </ComboboxPrimitive.Root>
  );

  const trigger = (
    <>
      <span
        className={`flex-1 truncate text-left ${empty ? "text-muted-foreground" : ""}`}
      >
        {triggerLabel}
      </span>
      <ChevronDownIcon className="text-muted-foreground" />
    </>
  );

  if (isDesktop) {
    return (
      <Popover open={open} onOpenChange={changeOpen}>
        <PopoverTrigger
          id={triggerId}
          render={
            <Button
              variant="outline"
              className={`w-full font-normal ${className ?? ""}`}
            />
          }
          aria-invalid={props["aria-invalid"]}
          aria-describedby={props["aria-describedby"]}
          disabled={disabled}
        >
          {trigger}
        </PopoverTrigger>
        <PopoverContent
          align="start"
          style={{ width: "var(--anchor-width)", minWidth: "18rem" }}
        >
          <PopoverTitle className="sr-only">{t("picker_title")}</PopoverTitle>
          <PopoverDescription className="sr-only">
            {t("picker_description")}
          </PopoverDescription>
          {panel}
        </PopoverContent>
      </Popover>
    );
  }

  return (
    <Sheet open={open} onOpenChange={changeOpen}>
      <SheetTrigger
        id={triggerId}
        render={
          <Button
            variant="outline"
            className={`w-full font-normal ${className ?? ""}`}
          />
        }
        aria-invalid={props["aria-invalid"]}
        aria-describedby={props["aria-describedby"]}
        disabled={disabled}
      >
        {trigger}
      </SheetTrigger>
      <SheetContent>
        <SheetHeader>
          <SheetTitle>{t("picker_title")}</SheetTitle>
          <SheetDescription>{t("picker_description")}</SheetDescription>
        </SheetHeader>
        <div className="flex flex-col gap-3 px-4 pb-4">{panel}</div>
        {multiple && (
          <SheetFooter>
            <SheetClose render={<Button />}>{t("picker_done")}</SheetClose>
          </SheetFooter>
        )}
      </SheetContent>
    </Sheet>
  );
}
