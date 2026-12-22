import {
  useCallback,
  useContext,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
} from "react";
import type {
  LinksFunction,
  LoaderFunctionArgs,
  MetaFunction,
} from "react-router";
import {
  Link,
  useFetcher,
  useLoaderData,
  useNavigate,
  useParams,
  useRevalidator,
  useRouteError,
} from "react-router";
import { useTranslation } from "react-i18next";
import copy from "copy-to-clipboard";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  BookmarkIcon,
  BoxIcon,
  CheckIcon,
  ChevronRightIcon,
  CopyIcon,
  PencilIcon,
  PlusIcon,
  RefreshCwIcon,
  SearchIcon,
  Share2Icon,
  ThumbsUpIcon,
  Trash2Icon,
} from "lucide-react";
import { cn } from "cn";

import { ErrBuleprint } from "~/code/user";
import prisma from "~/db.server";
import { authenticator } from "~/services/auth.server";
import { UserContext } from "~/context-manager";
import { usePendingAction, useRequireLogin } from "~/components/auth";
import {
  copyBlueprintCode,
  fetchBlueprintCode,
} from "~/components/BlueprintCard/copy";
import { TraitIcon } from "~/components/BlueprintCard/TraitIcon";
import BuildingReplace from "~/components/BuildingReplace";
import { CopyFallbackDialog } from "~/components/CopyFallback";
import { Cover } from "~/components/Cover";
import { ImageViewer } from "~/components/ImageViewer";
import { ItemIcon } from "~/components/ItemIcon";
import { ErrorView } from "~/components/layout/error-view";
import { notify } from "~/components/layout/notify";
import MarkdownView, { markdownViewLinks } from "~/components/MarkdownView";
import { UserAvatar } from "~/components/UserAvatar";
import { Alert, AlertDescription } from "~/components/ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "~/components/ui/alert-dialog";
import { Badge } from "~/components/ui/badge";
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
import { formatCount, formatRate } from "~/utils/card-summary";
import { isValidBlueprintId } from "~/utils/cors";
import { coverSources, type CoverSource } from "~/utils/cover";
import { buildEditorUrl } from "~/utils/editor";
import { errNotFound } from "~/utils/errcode";
import { json } from "~/utils/httputils";
import { getLocale, useLocale } from "~/utils/i18n";
import { itemName } from "~/utils/item-name";
import {
  areaSummary,
  groupMaterials,
  noProductReason,
  sprayNote,
  type MaterialEntry,
  type NoProductReason,
  type SprayNoteKind,
} from "~/utils/material-groups";
import {
  buildBlueprintDescription,
  buildBlueprintJsonLd,
  buildPageMeta,
  normalizeOrigin,
  robotsNoIndex,
  toAbsoluteUrl,
} from "~/utils/seo";
import { useIsDesktop } from "~/lib/use-is-desktop";
import { SYSTEM_TAG_KEYS } from "~/utils/blueprint-tag";
import {
  INLINE_CODE_MAX_BYTES,
  LARGE_CODE_BYTES,
  SLOW_HINT_DELAY_MS,
  formatCodeSize,
  shouldPrefetchCode,
} from "~/utils/copy-code";
import { layoutUrl } from "~/utils/storage.server";
import { ossFileUrl } from "~/utils/utils.server";

const SYSTEM_TRAIT_KEYS = new Set<string>(SYSTEM_TAG_KEYS);
const KNOWN_PURPOSES = new Set([
  "production",
  "mall",
  "power",
  "mining",
  "dyson",
  "defense",
  "logistics",
]);

export const handle = {
  i18n: ["detail", "ui", "upload", "replace", "auth", "shell"],
};

export const links: LinksFunction = () => markdownViewLinks();

interface DetailBuilding {
  item_id: number;
  count: number;
}

interface DetailProduct {
  item_id: number;
  count: number;
  role: string | null;
  rate: number | null;
}

interface DetailCollectionRef {
  id: string;
  title: string;
}

interface LoaderData {
  blueprint: {
    id: string;
    title: string;
    description: string;
    purpose: string | null;
    traits: string[];
    game_version: string;
    area_width: number | null;
    area_height: number | null;
    area_count: number | null;
    copy_count: number;
    original: number;
    createtime: string;
    updatetime: string;
    user: {
      id: string;
      username: string;
      avatar: string | null;
      description: string | null;
    };
  };
  inlineCode: string | null;
  codeBytes: number;
  pics: string[];
  coverSources: CoverSource[];
  products: DetailProduct[];
  buildings: DetailBuilding[];
  buildingTotal: number;
  sprayKind: SprayNoteKind;
  noProductKind: NoProductReason;
  collections: DetailCollectionRef[];
  hasMoreCollections: boolean;
  likeCount: number;
  isLike: boolean;
  isCollect: boolean;
  self: boolean;
  shareUrl: string;
  metaDescription: string;
  ogImage: string | null;
  seo: {
    origin: string;
    locale: string;
    mainProductNames: string[];
    robots: string | null;
  };
}

function parseDetailBuildings(raw: string | null | undefined): {
  list: DetailBuilding[];
  rawList: Array<{ item_id: number; count: number; recipe_ids?: number[] }>;
  total: number;
} {
  if (!raw) return { list: [], rawList: [], total: 0 };
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { list: [], rawList: [], total: 0 };
  }
  if (!Array.isArray(parsed)) return { list: [], rawList: [], total: 0 };

  const aggregated = new Map<number, number>();
  const rawList: Array<{ item_id: number; count: number; recipe_ids?: number[] }> =
    [];
  let total = 0;

  for (const item of parsed) {
    if (!item || typeof item !== "object") continue;
    const b = item as Record<string, unknown>;
    if (
      typeof b.item_id === "number" &&
      Number.isFinite(b.item_id) &&
      typeof b.count === "number" &&
      Number.isFinite(b.count) &&
      b.count > 0
    ) {
      const count = Math.round(b.count);
      aggregated.set(b.item_id, (aggregated.get(b.item_id) ?? 0) + count);
      total += count;
      rawList.push({
        item_id: b.item_id,
        count,
        recipe_ids: Array.isArray(b.recipe_ids)
          ? (b.recipe_ids as number[])
          : undefined,
      });
    }
  }

  const list: DetailBuilding[] = Array.from(aggregated.entries())
    .map(([item_id, count]) => ({ item_id, count }))
    .sort((a, b) => b.count - a.count || a.item_id - b.item_id);

  return { list, rawList, total };
}

export async function loader({ request, params }: LoaderFunctionArgs) {
  const id = params["id"];
  if (!isValidBlueprintId(id)) {
    throw await errNotFound(request, ErrBuleprint.NotFound);
  }

  const user = await authenticator.isAuthenticated(request);

  const blueprint = await prisma.blueprint.findUnique({
    where: { id },
    select: {
      id: true,
      user_id: true,
      title: true,
      description: true,
      tag: true,
      pic_list: true,
      blueprint: true,
      game_version: true,
      buildings: true,
      icons: true,
      purpose: true,
      area_width: true,
      area_height: true,
      area_count: true,
      no_layout: true,
      copy_count: true,
      original: true,
      createtime: true,
      updatetime: true,
      user: {
        select: {
          id: true,
          username: true,
          avatar: true,
          description: true,
        },
      },
    },
  });

  if (!blueprint) {
    throw await errNotFound(request, ErrBuleprint.NotFound);
  }

  const [products, collections, likeCount, likeRow, collectRow, layout] =
    await Promise.all([
      prisma.blueprint_product.findMany({
        where: { blueprint_id: blueprint.id },
        select: {
          item_id: true,
          count: true,
          role: true,
          rate: true,
        },
      }),
      prisma.collection.findMany({
        where: {
          blueprint_collection: {
            some: { blueprint_id: blueprint.id },
          },
          // 只列出公开的，以及访客自己的私有蓝图集
          ...(user
            ? { OR: [{ public: 1 }, { user_id: user.id }] }
            : { public: 1 }),
        },
        select: { id: true, title: true },
        orderBy: { collection_like: { _count: "desc" } },
        take: 4,
      }),
      prisma.blueprint_like.count({
        where: { blueprint_id: blueprint.id },
      }),
      user
        ? prisma.blueprint_like.findUnique({
            where: {
              user_id_blueprint_id: {
                blueprint_id: blueprint.id,
                user_id: user.id,
              },
            },
            select: { id: true },
          })
        : Promise.resolve(null),
      user
        ? prisma.blueprint_collection.findFirst({
            where: {
              collection: { user_id: user.id },
              blueprint_id: blueprint.id,
            },
            select: { id: true },
          })
        : Promise.resolve(null),
      blueprint.no_layout ? Promise.resolve(null) : layoutUrl(blueprint.id),
    ]);

  const pics = (blueprint.pic_list ?? [])
    .map((val) => ossFileUrl(val))
    .filter(Boolean);
  const { list: buildings, rawList, total: buildingTotal } =
    parseDetailBuildings(blueprint.buildings);

  const sources = coverSources({
    pics,
    layoutUrl: layout,
    noLayout: blueprint.no_layout ?? false,
    icons: blueprint.icons,
    buildings: rawList,
  });

  const firstImage = sources.find(
    (s): s is Extract<CoverSource, { kind: "image" }> => s.kind === "image"
  );
  const origin = normalizeOrigin(process.env.APP_DOMAIN, request.url);
  const locale = getLocale(request);

  const codeBytes = Buffer.byteLength(blueprint.blueprint || "", "utf8");
  const inlineCode =
    codeBytes <= INLINE_CODE_MAX_BYTES ? blueprint.blueprint : null;

  const purpose =
    blueprint.purpose && KNOWN_PURPOSES.has(blueprint.purpose)
      ? blueprint.purpose
      : null;
  const traits = (blueprint.tag ?? []).filter((k) => SYSTEM_TRAIT_KEYS.has(k));

  const normalizedProducts = products.map((p) => ({
    item_id: p.item_id,
    count: p.count,
    role: p.role ?? null,
    rate: p.rate ?? null,
  }));
  const metaDescription = buildBlueprintDescription({
    title: blueprint.title,
    description: blueprint.description,
    purpose,
    products: normalizedProducts,
    areaWidth: blueprint.area_width ?? null,
    areaHeight: blueprint.area_height ?? null,
    areaCount: blueprint.area_count ?? null,
    buildingTotal,
    locale,
  });
  const mainProductNames = Array.from(
    new Set(
      normalizedProducts
        .filter((p) => p.role === "main")
        .sort((a, b) => (b.rate ?? -1) - (a.rate ?? -1))
        .map((p) => itemName(p.item_id, locale))
    )
  );

  const payload: LoaderData = {
    blueprint: {
      id: blueprint.id,
      title: blueprint.title,
      description: blueprint.description ?? "",
      purpose,
      traits,
      game_version: blueprint.game_version ?? "",
      area_width: blueprint.area_width ?? null,
      area_height: blueprint.area_height ?? null,
      area_count: blueprint.area_count ?? null,
      copy_count: blueprint.copy_count,
      original: blueprint.original,
      createtime: blueprint.createtime.toISOString(),
      updatetime: blueprint.updatetime.toISOString(),
      user: {
        id: blueprint.user.id,
        username: blueprint.user.username,
        avatar: blueprint.user.avatar ? ossFileUrl(blueprint.user.avatar) : null,
        description: blueprint.user.description ?? null,
      },
    },
    inlineCode,
    codeBytes,
    pics,
    coverSources: sources,
    products: normalizedProducts,
    buildings,
    buildingTotal,
    sprayKind: sprayNote(rawList),
    noProductKind: noProductReason(purpose, rawList),
    collections: collections.slice(0, 3),
    hasMoreCollections: collections.length > 3,
    likeCount,
    isLike: Boolean(likeRow),
    isCollect: Boolean(collectRow),
    self: Boolean(user && user.id === blueprint.user_id),
    shareUrl: toAbsoluteUrl(origin, `/${locale}/blueprint/${blueprint.id}`),
    metaDescription,
    ogImage: firstImage ? toAbsoluteUrl(origin, firstImage.url) : null,
    seo: {
      origin,
      locale,
      mainProductNames,
      robots: locale === "ach-UG" ? robotsNoIndex() : null,
    },
  };

  return json(payload);
}

export const meta: MetaFunction = ({ loaderData: rawData }) => {
  const data = rawData as LoaderData | undefined;
  if (!data?.blueprint) {
    return [{ title: "DSP2B" }];
  }
  const title = `${data.blueprint.title} - DSP2B`;
  return buildPageMeta({
    title,
    ogTitle: data.blueprint.title,
    description: data.metaDescription,
    origin: data.seo.origin,
    locale: data.seo.locale,
    pathWithoutLocale: `/blueprint/${data.blueprint.id}`,
    robots: data.seo.robots,
    ogType: "article",
    ogImage: data.ogImage,
    jsonLd: buildBlueprintJsonLd({
      origin: data.seo.origin,
      locale: data.seo.locale,
      blueprint: {
        id: data.blueprint.id,
        title: data.blueprint.title,
        gameVersion: data.blueprint.game_version,
        copyCount: data.blueprint.copy_count,
        createtime: data.blueprint.createtime,
        updatetime: data.blueprint.updatetime,
        user: {
          id: data.blueprint.user.id,
          username: data.blueprint.user.username,
        },
      },
      description: data.metaDescription,
      image: data.ogImage,
      mainProductNames: data.seo.mainProductNames,
      likeCount: data.likeCount,
    }),
  });
};

export function ErrorBoundary() {
  const error = useRouteError();
  const params = useParams();
  const locale = params.lng || "zh-CN";
  return <ErrorView error={error} locale={locale} />;
}

interface CollectOption {
  id: string;
  title: string;
  path: string[];
  checked: boolean;
}

function formatLocalizedDate(iso: string, locale: string): string {
  try {
    return new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(
      new Date(iso)
    );
  } catch {
    return iso.slice(0, 10);
  }
}

function MaterialRow({
  entry,
  locale,
  highlight = false,
}: {
  entry: MaterialEntry;
  locale: string;
  highlight?: boolean;
}) {
  const name = itemName(entry.item_id, locale);
  const formatted = formatRate(entry.rate, locale);
  return (
    <div className="flex min-h-11 items-center gap-3">
      <ItemIcon id={entry.item_id} size={32} />
      <span className="min-w-0 flex-1 truncate text-sm text-foreground" title={name}>
        {name}
      </span>
      {formatted !== null && (
        <span
          className={cn(
            "shrink-0 pl-2 font-[family-name:var(--font-num)] font-bold tabular-nums",
            highlight ? "text-2xl text-primary" : "text-lg text-foreground"
          )}
        >
          {formatted}
        </span>
      )}
    </div>
  );
}

function CollectDialog({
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

export default function BlueprintDetailPage() {
  const data = useLoaderData<LoaderData>();
  // 换一张蓝图时整页重建：上一张未完成的请求不会写进这一张的状态
  return <BlueprintDetail key={data.blueprint.id} data={data} />;
}

function BlueprintDetail({ data }: { data: LoaderData }) {
  const { t } = useTranslation("detail");
  const locale = useLocale();
  const navigate = useNavigate();
  const revalidator = useRevalidator();
  const { user } = useContext(UserContext);
  const requireLogin = useRequireLogin();

  const bp = data.blueprint;

  // 封面与多图画廊状态
  const [activePic, setActivePic] = useState(0);
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  // 加载失败的上传图不显示；全部失败时退回封面的下一项来源
  const [failedPics, setFailedPics] = useState<ReadonlySet<string>>(
    () => new Set()
  );
  const markPicFailed = (url: string) =>
    setFailedPics((prev) => (prev.has(url) ? prev : new Set(prev).add(url)));
  const pics = useMemo(
    () => data.pics.filter((url) => !failedPics.has(url)),
    [data.pics, failedPics]
  );
  // 水合完成前就已加载失败的图不会再触发 onError，挂载后补检一次
  const galleryRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    for (const img of galleryRef.current?.querySelectorAll<HTMLImageElement>(
      "img[data-pic]"
    ) ?? []) {
      if (img.complete && img.naturalWidth === 0 && img.dataset.pic) {
        markPicFailed(img.dataset.pic);
      }
    }
  }, []);

  // 复制计数与状态
  const [copyCount, setCopyCount] = useState(bp.copy_count);
  const [prevCopyCount, setPrevCopyCount] = useState(bp.copy_count);
  if (prevCopyCount !== bp.copy_count) {
    setPrevCopyCount(bp.copy_count);
    setCopyCount(bp.copy_count);
  }
  const [copying, setCopying] = useState(false);

  // 替换建筑和配方弹窗
  const [replaceOpen, setReplaceOpen] = useState(false);

  // 点赞：乐观更新 + 串行同步，快速连点两次最终与显示状态一致
  const [isLike, setIsLike] = useState(data.isLike);
  const [likeCount, setLikeCount] = useState(data.likeCount);
  const baseLikeCountRef = useRef(data.likeCount - (data.isLike ? 1 : 0));
  const confirmedLikeRef = useRef(data.isLike);
  const desiredLikeRef = useRef(data.isLike);
  const likeFlushingRef = useRef(false);

  useEffect(() => {
    if (!likeFlushingRef.current) {
      baseLikeCountRef.current = data.likeCount - (data.isLike ? 1 : 0);
      confirmedLikeRef.current = data.isLike;
      desiredLikeRef.current = data.isLike;
      setIsLike(data.isLike);
      setLikeCount(data.likeCount);
    }
  }, [data.blueprint.id, data.isLike, data.likeCount]);

  const flushLikeQueue = useCallback(async () => {
    if (likeFlushingRef.current) return;
    likeFlushingRef.current = true;
    try {
      while (desiredLikeRef.current !== confirmedLikeRef.current) {
        const target = desiredLikeRef.current;
        try {
          const resp = await fetch(
            `/web-api/blueprint/${encodeURIComponent(bp.id)}`,
            {
              method: "POST",
              credentials: "same-origin",
              headers: {
                "Content-Type": "application/json",
                Accept: "application/json",
              },
              body: JSON.stringify({ action: "like", like: target }),
            }
          );
          let body: { code?: number; msg?: string } | null = null;
          try {
            body = (await resp.json()) as { code?: number; msg?: string };
          } catch {
            body = null;
          }
          if (!resp.ok || (body && body.code !== undefined && body.code !== 0)) {
            desiredLikeRef.current = confirmedLikeRef.current;
            setIsLike(confirmedLikeRef.current);
            setLikeCount(
              baseLikeCountRef.current + (confirmedLikeRef.current ? 1 : 0)
            );
            notify.error(body?.msg || t("like_failed"));
            break;
          }
          confirmedLikeRef.current = target;
        } catch {
          desiredLikeRef.current = confirmedLikeRef.current;
          setIsLike(confirmedLikeRef.current);
          setLikeCount(
            baseLikeCountRef.current + (confirmedLikeRef.current ? 1 : 0)
          );
          notify.error(t("like_failed"));
          break;
        }
      }
    } finally {
      likeFlushingRef.current = false;
    }
  }, [bp.id, t]);

  const applyLikeTarget = useCallback(
    (target: boolean) => {
      desiredLikeRef.current = target;
      setIsLike(target);
      setLikeCount(baseLikeCountRef.current + (target ? 1 : 0));
      void flushLikeQueue();
    },
    [flushLikeQueue]
  );

  const handleLikeClick = () => {
    if (!user) {
      requireLogin(
        { kind: "detail_like", payload: { blueprintId: bp.id } },
        { preset: "like" }
      );
      return;
    }
    applyLikeTarget(!desiredLikeRef.current);
  };

  // 登录后继续点赞：若该账号已经点过赞，保持已赞状态不被取消
  usePendingAction<{ blueprintId?: string }>("detail_like", (payload) => {
    if (payload?.blueprintId !== bp.id) return;
    if (!confirmedLikeRef.current) {
      applyLikeTarget(true);
    }
  });

  // 收藏弹窗与状态
  const [isCollect, setIsCollect] = useState(data.isCollect);
  const [prevCollectKey, setPrevCollectKey] = useState(
    `${data.blueprint.id}:${data.isCollect}`
  );
  const nextCollectKey = `${data.blueprint.id}:${data.isCollect}`;
  if (prevCollectKey !== nextCollectKey) {
    setPrevCollectKey(nextCollectKey);
    setIsCollect(data.isCollect);
  }
  const [collectOpen, setCollectOpen] = useState(false);

  const handleCollectClick = () => {
    if (!user) {
      requireLogin(
        { kind: "detail_collect", payload: { blueprintId: bp.id } },
        { preset: "save" }
      );
      return;
    }
    setCollectOpen(true);
  };

  usePendingAction<{ blueprintId?: string }>("detail_collect", (payload) => {
    if (payload?.blueprintId !== bp.id) return;
    setCollectOpen(true);
  });

  // 删除蓝图
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const handleDelete = async () => {
    if (deleting) return;
    setDeleting(true);
    try {
      const resp = await fetch(
        `/web-api/blueprint/${encodeURIComponent(bp.id)}`,
        {
          method: "DELETE",
          credentials: "same-origin",
          headers: { Accept: "application/json" },
        }
      );
      let body: { code?: number; msg?: string } | null = null;
      try {
        body = (await resp.json()) as { code?: number; msg?: string };
      } catch {
        body = null;
      }
      if (!resp.ok || (body && body.code !== undefined && body.code !== 0)) {
        notify.error(body?.msg || t("delete_failed"));
        return;
      }
      setDeleteOpen(false);
      notify.success(t("delete_success"));
      navigate(`/${locale}/user/${bp.user.id}`);
    } catch {
      notify.error(t("delete_failed"));
    } finally {
      setDeleting(false);
    }
  };

  // 蓝图代码状态：优先复用页面下发或已预取/已展开的代码，不重复请求
  const [codeText, setCodeText] = useState<string | null>(data.inlineCode);
  const [codeOpen, setCodeOpen] = useState(false);
  const [codeLoading, setCodeLoading] = useState(false);
  const [codeError, setCodeError] = useState(false);
  const [showSlowHint, setShowSlowHint] = useState(false);
  const [fallbackCode, setFallbackCode] = useState<string | null>(null);
  const codeRef = useRef<HTMLTextAreaElement>(null);
  const inFlightCodeRef = useRef<Promise<string> | null>(null);
  const slowHintTimerRef = useRef<number | null>(null);

  const [prevCodeKey, setPrevCodeKey] = useState(`${bp.id}:${bp.updatetime}`);
  const currentCodeKey = `${bp.id}:${bp.updatetime}`;
  if (prevCodeKey !== currentCodeKey) {
    setPrevCodeKey(currentCodeKey);
    setCodeText(data.inlineCode);
    setCodeOpen(false);
    setCodeLoading(false);
    setCodeError(false);
    setShowSlowHint(false);
    setFallbackCode(null);
  }

  useEffect(() => {
    inFlightCodeRef.current = null;
  }, [currentCodeKey]);

  const fetchOrReuseCode = useCallback((): Promise<string> => {
    if (codeText !== null) {
      return Promise.resolve(codeText);
    }
    if (inFlightCodeRef.current) {
      return inFlightCodeRef.current;
    }
    const p = fetchBlueprintCode(bp.id, bp.updatetime)
      .then((code) => {
        setCodeText(code);
        return code;
      })
      .finally(() => {
        if (inFlightCodeRef.current === p) {
          inFlightCodeRef.current = null;
        }
      });
    inFlightCodeRef.current = p;
    return p;
  }, [bp.id, bp.updatetime, codeText]);

  // 页面加载完成后按规则后台预取 >100KB 代码；失败静默忽略，点击时重试
  useEffect(() => {
    if (typeof window === "undefined") return;
    const conn = (
      navigator as Navigator & { connection?: { saveData?: boolean } }
    ).connection;
    if (
      !shouldPrefetchCode({
        codeBytes: data.codeBytes,
        hasCode: codeText !== null,
        viewportWidth: window.innerWidth,
        saveData: Boolean(conn?.saveData),
      })
    ) {
      return;
    }

    let cancelled = false;
    const run = () => {
      if (cancelled) return;
      fetchOrReuseCode().catch(() => {
        // 后台预取失败不提示
      });
    };

    if (document.readyState === "complete") {
      run();
      return () => {
        cancelled = true;
      };
    }

    window.addEventListener("load", run, { once: true });
    return () => {
      cancelled = true;
      window.removeEventListener("load", run);
    };
  }, [bp.id, bp.updatetime, codeText, data.codeBytes, fetchOrReuseCode]);

  useEffect(() => {
    return () => {
      if (slowHintTimerRef.current !== null) {
        window.clearTimeout(slowHintTimerRef.current);
      }
    };
  }, []);

  // 复制蓝图代码（复用已有代码或预取结果；写入失败弹出兜底对话框/底部面板）
  const handleCopy = async () => {
    if (copying) return;
    setCopying(true);
    setShowSlowHint(false);

    const existing = codeText;
    const needsDownload = existing === null;
    if (needsDownload && data.codeBytes > LARGE_CODE_BYTES) {
      slowHintTimerRef.current = window.setTimeout(() => {
        setShowSlowHint(true);
      }, SLOW_HINT_DELAY_MS);
    }

    try {
      const result = await copyBlueprintCode(bp.id, {
        existingCode: existing,
        pendingCodePromise: needsDownload ? fetchOrReuseCode() : null,
        version: bp.updatetime,
      });
      if (result.ok) {
        setCodeText(result.code);
        setCopyCount((c) => c + 1);
        notify.success(t("copy_success"));
      } else if (result.reason === "clipboard") {
        setCodeText(result.code);
        setFallbackCode(result.code);
      } else {
        notify.error(t(`copy_err_${result.reason}`));
      }
    } finally {
      if (slowHintTimerRef.current !== null) {
        window.clearTimeout(slowHintTimerRef.current);
        slowHintTimerRef.current = null;
      }
      setShowSlowHint(false);
      setCopying(false);
    }
  };

  // 分享
  const handleShare = async () => {
    const url =
      typeof window !== "undefined" ? window.location.href : data.shareUrl;
    const text = `${bp.title}\n${url}`;
    let ok = false;
    if (
      typeof navigator !== "undefined" &&
      navigator.clipboard &&
      typeof navigator.clipboard.writeText === "function"
    ) {
      try {
        await navigator.clipboard.writeText(text);
        ok = true;
      } catch {
        ok = false;
      }
    }
    if (!ok) {
      try {
        ok = Boolean(copy(text));
      } catch {
        ok = false;
      }
    }
    if (ok) {
      notify.success(t("share_copied"));
    } else {
      notify.error(t("share_failed"));
    }
  };

  const loadCodeIfNeeded = useCallback(async () => {
    if (codeText !== null || codeLoading) return;
    setCodeLoading(true);
    setCodeError(false);
    try {
      await fetchOrReuseCode();
    } catch {
      setCodeError(true);
    } finally {
      setCodeLoading(false);
    }
  }, [codeLoading, codeText, fetchOrReuseCode]);

  const materials = useMemo(() => groupMaterials(data.products), [data.products]);
  const hasProducts =
    materials.output.length > 0 || materials.byproduct.length > 0;
  const hasLegacyOnly = !hasProducts && materials.legacy.length > 0;

  const area = areaSummary({
    width: bp.area_width,
    height: bp.area_height,
    count: bp.area_count,
  });
  const formattedArea =
    area === null
      ? null
      : area.kind === "multi"
        ? t("area_multi", { count: area.count })
        : t("area_cells", { width: area.width, height: area.height });

  // 可放大的图片列表：有上传图用上传图；否则如果封面是布局图也可放大查看
  const viewerImages = useMemo(() => {
    if (pics.length > 0) return pics;
    const firstImg = data.coverSources.find(
      (s): s is Extract<CoverSource, { kind: "image" }> =>
        s.kind === "image" && !failedPics.has(s.url)
    );
    return firstImg ? [firstImg.url] : [];
  }, [pics, failedPics, data.coverSources]);

  const safeActivePic =
    pics.length > 0 ? Math.min(activePic, pics.length - 1) : 0;

  return (
    <div>
      <div className="grid grid-cols-1 items-start gap-5 md:grid-cols-[minmax(0,1fr)_21rem] md:gap-x-8 md:gap-y-6 min-[75rem]:grid-cols-[minmax(0,1fr)_23.5rem] min-[75rem]:gap-x-9">
        {/* 返回列表 */}
        <div className="md:col-span-2">
          <Link
            to={`/${locale}`}
            className="inline-flex min-h-11 items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground md:min-h-8"
          >
            <ArrowLeftIcon className="size-4" aria-hidden="true" />
            <span>{t("back_to_list")}</span>
          </Link>
        </div>

        {/* 1. 封面与上传图画廊（桌面左列第一行，手机第一段） */}
        <div ref={galleryRef} className="min-w-0 md:col-start-1 md:row-start-2">
          <div className="relative overflow-hidden rounded-xl bg-[#0b1220] ring-1 ring-border/70">
            {pics.length > 0 ? (
              <button
                type="button"
                onClick={() => setViewerIndex(safeActivePic)}
                aria-label={t("view_image")}
                className="group relative block aspect-[3/2] w-full cursor-zoom-in overflow-hidden bg-[#0b1220] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring"
              >
                <img
                  key={pics[safeActivePic]}
                  src={pics[safeActivePic]}
                  data-pic={pics[safeActivePic]}
                  onError={() => markPicFailed(pics[safeActivePic])}
                  alt={t("cover_alt", { title: bp.title })}
                  className="block h-full w-full object-contain"
                />
              </button>
            ) : viewerImages.length > 0 ? (
              <button
                type="button"
                onClick={() => setViewerIndex(0)}
                aria-label={t("view_image")}
                className="block w-full cursor-zoom-in focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring"
              >
                <Cover
                  sources={data.coverSources}
                  title={bp.title}
                  size="detail"
                  priority
                />
              </button>
            ) : (
              <Cover
                sources={data.coverSources}
                title={bp.title}
                size="detail"
                priority
              />
            )}

            {/* 封面上的 3D 预览入口 */}
            <Button
              nativeButton={false}
              variant="outline"
              size="sm"
              className="absolute right-3 bottom-3 border-[#3B5578] bg-[#0E1726]/90 text-[#DCE8F5] hover:border-[#7FD8FF] hover:bg-[#192940] hover:text-[#DCE8F5]"
              render={
                <a
                  href={buildEditorUrl(bp.id)}
                  target="_blank"
                  rel="noopener noreferrer"
                />
              }
            >
              <BoxIcon data-icon="inline-start" aria-hidden="true" />
              {t("preview_3d")}
            </Button>
          </div>

          {/* 多张上传图缩略图切换 */}
          {pics.length > 1 && (
            <div
              className="mt-2.5 flex gap-2 overflow-x-auto pb-1"
              role="group"
              aria-label={t("view_image")}
            >
              {pics.map((pic, idx) => (
                <button
                  key={`${pic}-${idx}`}
                  type="button"
                  aria-pressed={idx === safeActivePic}
                  aria-label={t("thumb_alt", { index: idx + 1 })}
                  onClick={() => setActivePic(idx)}
                  className={cn(
                    "relative h-14 w-20 shrink-0 overflow-hidden rounded-md bg-[#0b1220] ring-1 transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                    idx === safeActivePic
                      ? "ring-2 ring-primary"
                      : "opacity-75 ring-border hover:opacity-100"
                  )}
                >
                  <img
                    src={pic}
                    data-pic={pic}
                    onError={() => markPicFailed(pic)}
                    alt=""
                    loading="lazy"
                    className="h-full w-full object-cover"
                  />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* 2. 侧栏（桌面右列跨行吸顶，手机紧跟封面之后） */}
        <aside className="flex min-w-0 flex-col gap-5 md:sticky md:top-20 md:col-start-2 md:row-span-2 md:row-start-2">
          {/* 标题 */}
          <h1 className="text-2xl font-semibold leading-snug tracking-tight text-foreground break-words md:text-[26px]">
            {bp.title}
          </h1>

          {/* 作者 */}
          <div className="flex flex-wrap items-center gap-2.5 text-sm text-muted-foreground">
            <Link
              to={`/${locale}/user/${bp.user.id}`}
              className="inline-flex min-w-0 items-center gap-2.5 text-foreground hover:text-primary"
            >
              <UserAvatar
                id={bp.user.id}
                src={bp.user.avatar}
                size={34}
                label={bp.user.username}
              />
              <span className="truncate font-medium">{bp.user.username}</span>
            </Link>
            {bp.original === 1 && (
              <Badge variant="secondary">{t("original")}</Badge>
            )}
          </div>

          {/* 用途与特点（每项带说明） */}
          {(bp.purpose || bp.traits.length > 0) && (
            <div className="flex flex-col gap-2">
              {bp.purpose && (
                <div className="flex items-start gap-2.5 rounded-lg bg-muted/50 px-3 py-2 text-sm">
                  <Link
                    to={`/${locale}?purpose=${encodeURIComponent(bp.purpose)}`}
                    className="inline-flex shrink-0 items-center rounded bg-accent px-2 py-0.5 text-xs font-medium text-accent-foreground hover:text-primary"
                  >
                    {t(`purpose_${bp.purpose}`)}
                  </Link>
                  <span className="min-w-0 text-xs leading-5 text-muted-foreground">
                    {t(`purpose_${bp.purpose}_desc`)}
                  </span>
                </div>
              )}
              {bp.traits.map((trait) => (
                <div
                  key={trait}
                  className="flex items-start gap-2.5 rounded-lg bg-muted/50 px-3 py-2 text-sm"
                >
                  <Link
                    to={`/${locale}?tag=${encodeURIComponent(trait)}`}
                    className="inline-flex shrink-0 items-center gap-1 rounded bg-accent px-2 py-0.5 text-xs font-medium text-accent-foreground hover:text-primary"
                  >
                    <TraitIcon trait={trait} className="size-3.5" />
                    {t(`trait_${trait}`)}
                  </Link>
                  <span className="min-w-0 text-xs leading-5 text-muted-foreground">
                    {t(`trait_${trait}_desc`)}
                  </span>
                </div>
              ))}
            </div>
          )}

          {/* 操作按钮 */}
          <div className="flex flex-col gap-2">
            {/* 桌面主按钮（手机端由底部固定栏承担） */}
            <Button
              type="button"
              size="lg"
              busy={copying}
              onClick={() => void handleCopy()}
              className="hidden h-12 w-full text-base font-semibold md:inline-flex"
            >
              {!copying && <CopyIcon data-icon="inline-start" aria-hidden="true" />}
              {copying ? t("copying") : t("copy_code")}
            </Button>

            {showSlowHint && (
              <p
                role="status"
                className="hidden text-xs text-muted-foreground md:block"
              >
                {t("copy_slow_hint", { size: formatCodeSize(data.codeBytes) })}
              </p>
            )}

            <Button
              type="button"
              variant="outline"
              onClick={() => setReplaceOpen(true)}
              className="w-full"
            >
              <RefreshCwIcon data-icon="inline-start" aria-hidden="true" />
              {t("replace_and_copy")}
            </Button>

            <div className="grid grid-cols-3 gap-2">
              <Button
                type="button"
                variant="outline"
                aria-pressed={isLike}
                aria-label={isLike ? t("liked") : t("like")}
                onClick={handleLikeClick}
                className={cn(
                  "px-2",
                  isLike && "border-primary bg-primary/15 text-primary"
                )}
              >
                <ThumbsUpIcon
                  data-icon="inline-start"
                  className={cn(isLike && "fill-current")}
                  aria-hidden="true"
                />
                <span className="font-[family-name:var(--font-num)] font-bold tabular-nums">
                  {formatCount(likeCount, locale)}
                </span>
              </Button>

              <Button
                type="button"
                variant="outline"
                aria-pressed={isCollect}
                onClick={handleCollectClick}
                className={cn(
                  "px-2",
                  isCollect && "border-primary bg-primary/15 text-primary"
                )}
              >
                <BookmarkIcon
                  data-icon="inline-start"
                  className={cn(isCollect && "fill-current")}
                  aria-hidden="true"
                />
                <span className="truncate">
                  {isCollect ? t("collected") : t("collect")}
                </span>
              </Button>

              <Button
                type="button"
                variant="outline"
                onClick={() => void handleShare()}
                className="px-2"
              >
                <Share2Icon data-icon="inline-start" aria-hidden="true" />
                <span className="truncate">{t("share")}</span>
              </Button>
            </div>

            {data.self && (
              <div className="grid grid-cols-2 gap-2 pt-1">
                <Button
                  nativeButton={false}
                  variant="outline"
                  render={<Link to={`/${locale}/create/blueprint/${bp.id}`} />}
                >
                  <PencilIcon data-icon="inline-start" aria-hidden="true" />
                  {t("edit")}
                </Button>

                <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
                  <AlertDialogTrigger
                    render={
                      <Button
                        type="button"
                        variant="outline"
                        className="border-destructive/50 text-destructive hover:bg-destructive/10 hover:text-destructive"
                      />
                    }
                  >
                    <Trash2Icon data-icon="inline-start" aria-hidden="true" />
                    {t("delete")}
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>{t("delete_title")}</AlertDialogTitle>
                      <AlertDialogDescription>
                        {t("delete_desc")}
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel disabled={deleting}>
                        {t("delete_cancel")}
                      </AlertDialogCancel>
                      <AlertDialogAction
                        variant="destructive"
                        busy={deleting}
                        onClick={() => void handleDelete()}
                      >
                        {t("delete_confirm")}
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </div>
            )}
          </div>

          {/* 基本信息 */}
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-5 gap-y-2 border-t border-border pt-4 text-sm">
            {formattedArea && (
              <>
                <dt className="text-muted-foreground">{t("fact_area")}</dt>
                <dd className="text-right font-[family-name:var(--font-num)] font-bold tabular-nums text-foreground">
                  {formattedArea}
                </dd>
              </>
            )}

            <dt className="text-muted-foreground">{t("fact_buildings")}</dt>
            <dd className="text-right font-[family-name:var(--font-num)] font-bold tabular-nums text-foreground">
              {formatCount(data.buildingTotal, locale)}
            </dd>

            {bp.game_version && (
              <>
                <dt className="text-muted-foreground">
                  {t("fact_game_version")}
                </dt>
                <dd className="text-right font-[family-name:var(--font-num)] font-bold tabular-nums text-foreground">
                  {bp.game_version}
                </dd>
              </>
            )}

            <dt className="text-muted-foreground">{t("fact_published")}</dt>
            <dd className="text-right text-foreground">
              {formatLocalizedDate(bp.createtime, locale)}
            </dd>

            <dt className="text-muted-foreground">{t("fact_updated")}</dt>
            <dd className="text-right text-foreground">
              {formatLocalizedDate(bp.updatetime, locale)}
            </dd>

            <dt className="text-muted-foreground">{t("fact_copies")}</dt>
            <dd className="text-right font-[family-name:var(--font-num)] font-bold tabular-nums text-foreground">
              {t("fact_copies_value", {
                count: formatCount(copyCount, locale),
              })}
            </dd>

            <dt className="text-muted-foreground">{t("fact_collections")}</dt>
            <dd className="flex flex-wrap justify-end gap-x-2.5 gap-y-1 text-right">
              {data.collections.length > 0 ? (
                <>
                  {data.collections.map((c) => (
                    <Link
                      key={c.id}
                      to={`/${locale}/collection/${c.id}`}
                      className="max-w-full truncate text-primary underline-offset-3 hover:underline"
                    >
                      {c.title}
                    </Link>
                  ))}
                  {data.hasMoreCollections && (
                    <Link
                      to={`/${locale}/collection?blueprint=${encodeURIComponent(bp.id)}`}
                      className="text-muted-foreground underline-offset-3 hover:text-foreground hover:underline"
                    >
                      {t("fact_collections_more")}
                    </Link>
                  )}
                </>
              ) : (
                <span className="text-muted-foreground">{t("fact_empty")}</span>
              )}
            </dd>
          </dl>
        </aside>

        {/* 3. 主内容区（每分钟物料、说明、建筑清单、蓝图代码） */}
        <div className="flex min-w-0 flex-col gap-8 pt-2 md:col-start-1 md:row-start-3">
          {/* 每分钟物料 */}
          <section aria-labelledby="detail-materials-heading">
            <h2
              id="detail-materials-heading"
              className="text-base font-semibold text-foreground"
            >
              {t("materials_title")}
            </h2>

            {hasProducts || hasLegacyOnly ? (
              <>
                <div className="mt-3 grid grid-cols-1 overflow-hidden rounded-xl border border-border bg-card md:grid-cols-[minmax(0,1fr)_2.75rem_minmax(0,1fr)]">
                  {/* 需要 */}
                  <div className="min-w-0 p-4">
                    <h3 className="mb-2 text-xs font-medium text-muted-foreground">
                      {t("materials_need")}
                    </h3>
                    {materials.need.length > 0 ? (
                      <div className="flex flex-col gap-1">
                        {materials.need.map((entry) => (
                          <MaterialRow
                            key={`need-${entry.item_id}`}
                            entry={entry}
                            locale={locale}
                          />
                        ))}
                      </div>
                    ) : (
                      <p className="py-2 text-sm text-muted-foreground">
                        {t("materials_need_empty")}
                      </p>
                    )}
                  </div>

                  {/* 方向箭头 */}
                  <div
                    className="flex h-9 items-center justify-center border-y border-border text-muted-foreground md:h-auto md:border-x md:border-y-0"
                    aria-hidden="true"
                  >
                    <ArrowRightIcon className="size-5 rotate-90 md:rotate-0" />
                  </div>

                  {/* 产出 + 副产（或旧数据中性“物品”） */}
                  <div className="min-w-0 p-4">
                    {hasProducts ? (
                      <>
                        {materials.output.length > 0 && (
                          <div>
                            <h3 className="mb-2 text-xs font-medium text-muted-foreground">
                              {t("materials_output")}
                            </h3>
                            <div className="flex flex-col gap-1">
                              {materials.output.map((entry) => (
                                <MaterialRow
                                  key={`out-${entry.item_id}`}
                                  entry={entry}
                                  locale={locale}
                                  highlight
                                />
                              ))}
                            </div>
                          </div>
                        )}
                        {materials.byproduct.length > 0 && (
                          <div
                            className={cn(
                              materials.output.length > 0 &&
                                "mt-4 border-t border-border pt-3"
                            )}
                          >
                            <h3 className="mb-2 text-xs font-medium text-muted-foreground">
                              {t("materials_byproduct")}
                            </h3>
                            <div className="flex flex-col gap-1">
                              {materials.byproduct.map((entry) => (
                                <MaterialRow
                                  key={`by-${entry.item_id}`}
                                  entry={entry}
                                  locale={locale}
                                />
                              ))}
                            </div>
                          </div>
                        )}
                      </>
                    ) : (
                      <div>
                        <h3 className="mb-2 text-xs font-medium text-muted-foreground">
                          {t("materials_legacy")}
                        </h3>
                        <div className="flex flex-col gap-1">
                          {materials.legacy.map((entry) => (
                            <MaterialRow
                              key={`legacy-${entry.item_id}`}
                              entry={entry}
                              locale={locale}
                            />
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {hasLegacyOnly && (
                  <p className="mt-2 text-sm text-muted-foreground">
                    {t("materials_legacy_note")}
                  </p>
                )}

                <p className="mt-2 text-sm text-muted-foreground">
                  {data.sprayKind === "proliferated"
                    ? t("spray_proliferated")
                    : t("spray_none")}
                </p>
              </>
            ) : (
              <p className="mt-2 text-sm text-muted-foreground">
                {t(`no_product_${data.noProductKind}`)}
              </p>
            )}

            {/* 中间余量：默认收起 */}
            {materials.surplus.length > 0 && (
              <details className="group mt-3 rounded-lg border border-border bg-card px-4 py-3">
                <summary className="flex cursor-pointer list-none items-center gap-2 text-sm font-semibold text-foreground">
                  <ChevronRightIcon
                    className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90"
                    aria-hidden="true"
                  />
                  <span>
                    {t("materials_surplus_summary", {
                      count: materials.surplus.length,
                    })}
                  </span>
                </summary>
                <p className="mt-2 text-sm text-muted-foreground">
                  {t("materials_surplus_note")}
                </p>
                <div className="mt-2 flex flex-col gap-1">
                  {materials.surplus.map((entry) => (
                    <MaterialRow
                      key={`sur-${entry.item_id}`}
                      entry={entry}
                      locale={locale}
                    />
                  ))}
                </div>
              </details>
            )}
          </section>

          {/* 说明 */}
          <section aria-labelledby="detail-desc-heading">
            <h2
              id="detail-desc-heading"
              className="text-base font-semibold text-foreground"
            >
              {t("description_title")}
            </h2>
            {bp.description.trim() ? (
              <div className="mt-2 overflow-x-auto">
                <MarkdownView id="description" content={bp.description} />
              </div>
            ) : (
              <p className="mt-2 text-sm text-muted-foreground">
                {t("description_empty")}
              </p>
            )}
          </section>

          {/* 建筑清单 */}
          <section aria-labelledby="detail-buildings-heading">
            <div className="flex items-baseline justify-between gap-2">
              <h2
                id="detail-buildings-heading"
                className="text-base font-semibold text-foreground"
              >
                {t("buildings_title")}
              </h2>
              <span className="text-sm text-muted-foreground">
                {t("buildings_total", {
                  count: formatCount(data.buildingTotal, locale),
                })}
              </span>
            </div>
            <ul className="mt-2 grid grid-cols-1 gap-x-7 sm:grid-cols-2 lg:grid-cols-3">
              {data.buildings.map((b) => {
                const name = itemName(b.item_id, locale);
                return (
                  <li
                    key={b.item_id}
                    className="flex min-h-11 items-center gap-2.5 border-b border-border py-1.5"
                  >
                    <ItemIcon id={b.item_id} size={30} />
                    <span
                      className="min-w-0 flex-1 truncate text-sm text-foreground"
                      title={name}
                    >
                      {name}
                    </span>
                    <span className="shrink-0 font-[family-name:var(--font-num)] text-base font-bold tabular-nums text-foreground">
                      {formatCount(b.count, locale)}
                    </span>
                  </li>
                );
              })}
            </ul>
          </section>

          {/* 蓝图代码：默认收起，展开前不渲染代码文本，避免同一份代码在页面里出现两次 */}
          <details
            open={codeOpen}
            className="group rounded-lg border border-border bg-card px-4 py-3"
            onToggle={(e) => {
              const isOpen = e.currentTarget.open;
              setCodeOpen(isOpen);
              if (isOpen) {
                void loadCodeIfNeeded();
              }
            }}
          >
            <summary className="flex cursor-pointer list-none items-center gap-2 text-sm font-semibold text-foreground">
              <ChevronRightIcon
                className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90"
                aria-hidden="true"
              />
              <span>{t("code_show")}</span>
            </summary>

            {codeOpen && (
              <div className="mt-3">
                {codeLoading ? (
                  <div className="flex items-center gap-2 py-4 text-sm text-muted-foreground">
                    <Spinner />
                    <span>{t("code_loading")}</span>
                  </div>
                ) : codeError ? (
                  <div className="flex items-center justify-between gap-2 rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">
                    <span>{t("code_load_failed")}</span>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => void loadCodeIfNeeded()}
                    >
                      {t("code_retry")}
                    </Button>
                  </div>
                ) : codeText !== null ? (
                  <div className="flex flex-col gap-2">
                    <textarea
                      ref={codeRef}
                      readOnly
                      rows={4}
                      value={codeText}
                      aria-label={t("code_show")}
                      onFocus={(e) => e.currentTarget.select()}
                      className="w-full resize-y rounded-md border border-border bg-background p-2.5 font-mono text-xs leading-relaxed break-all text-muted-foreground focus-visible:outline-2 focus-visible:outline-ring"
                    />
                    <div className="flex justify-end gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          codeRef.current?.focus();
                          codeRef.current?.select();
                        }}
                      >
                        <CheckIcon data-icon="inline-start" aria-hidden="true" />
                        {t("code_select_all")}
                      </Button>
                    </div>
                  </div>
                ) : null}
              </div>
            )}
          </details>
        </div>
      </div>

      {/* 手机底部固定复制栏（留出 safe-area，不遮挡内容） */}
      <div
        data-bottom-bar
        className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-card/95 px-4 pt-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom))] backdrop-blur-xs md:hidden"
      >
        <Button
          type="button"
          size="lg"
          busy={copying}
          onClick={() => void handleCopy()}
          className="h-12 w-full text-base font-semibold"
        >
          {!copying && <CopyIcon data-icon="inline-start" aria-hidden="true" />}
          {copying ? t("copying") : t("copy_code")}
        </Button>
        {showSlowHint && (
          <p
            role="status"
            className="mt-1.5 text-center text-xs text-muted-foreground"
          >
            {t("copy_slow_hint", { size: formatCodeSize(data.codeBytes) })}
          </p>
        )}
      </div>

      {/* 复制失败兜底对话框 / 底部面板 */}
      {fallbackCode !== null && (
        <CopyFallbackDialog
          open
          onOpenChange={(open) => {
            if (!open) setFallbackCode(null);
          }}
          blueprintId={bp.id}
          title={bp.title}
          code={fallbackCode}
          namespace="detail"
          onCopied={() => setCopyCount((c) => c + 1)}
        />
      )}

      {/* 图片放大查看器 */}
      {viewerIndex !== null && viewerImages.length > 0 && (
        <ImageViewer
          images={viewerImages}
          index={viewerIndex}
          onClose={() => setViewerIndex(null)}
        />
      )}

      {/* 建筑与配方替换后复制弹窗 */}
      <BuildingReplace
        open={replaceOpen}
        blueprintId={bp.id}
        onClose={() => setReplaceOpen(false)}
      />

      {/* 收藏到蓝图集弹窗（仅打开时挂载，关闭后自动重置搜索与新建草稿） */}
      {collectOpen && (
        <CollectDialog
          open={collectOpen}
          onOpenChange={setCollectOpen}
          blueprintId={bp.id}
          locale={locale}
          onSaved={(collected) => {
            setIsCollect(collected);
            notify.success(t("collect_saved"));
            revalidator.revalidate();
          }}
        />
      )}
    </div>
  );
}
