import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { useTranslation } from "react-i18next";
import {
  useBlocker,
  useFetcher,
  useLoaderData,
  useNavigate,
  type ActionFunction,
  type LinksFunction,
  type LoaderFunction,
  type MetaFunction,
} from "react-router";
import { RotateCcwIcon } from "lucide-react";
import { cn } from "cn";

import { ErrBuleprint, ErrUser } from "~/code/user";
import { TraitIcon } from "~/components/BlueprintCard/TraitIcon";
import { CollectionPicker } from "~/components/CollectionPicker/CollectionPicker";
import { notify } from "~/components/layout/notify";
import { markdownViewLinks } from "~/components/MarkdownView";
import { CodeSection } from "~/components/publish/CodeSection";
import { CoverSection } from "~/components/publish/CoverSection";
import { DescriptionSection } from "~/components/publish/DescriptionSection";
import { ItemsSection } from "~/components/publish/ItemsSection";
import { PublishPreview } from "~/components/publish/PublishPreview";
import { Alert, AlertDescription, AlertTitle } from "~/components/ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "~/components/ui/alert-dialog";
import { Button } from "~/components/ui/button";
import { Checkbox } from "~/components/ui/checkbox";
import {
  Field,
  FieldError,
  FieldLabel,
} from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import prisma from "~/db.server";
import i18next from "~/i18next.server";
import { authenticator } from "~/services/auth.server";
import {
  saveBlueprint,
  type SaveBlueprintResult,
} from "~/services/blueprint-save.server";
import type { BlueprintHeader, Building } from "~/services/blueprint.server";
import { collectionTree } from "~/services/collection.server";
import type { BlueprintField } from "~/utils/blueprint-input";
import type { BlueprintPurpose } from "~/utils/blueprint-purpose";
import { SYSTEM_TAG_KEYS } from "~/utils/blueprint-tag";
import type { CollectionTree } from "~/utils/collection-tree";
import {
  coverSources,
  type CoverBuilding,
  type CoverIcons,
} from "~/utils/cover";
import { defaultStorageRoot } from "~/utils/cover-queue";
import { checkSameOrigin } from "~/utils/csrf.server";
import type { DetectedBlueprint, ItemRole } from "~/utils/detect";
import { errBadRequest, errInternalServer, errNotFound } from "~/utils/errcode";
import { json } from "~/utils/httputils";
import { getLocale, useLocale } from "~/utils/i18n";
import { itemIconPath } from "~/utils/item-name";
import { VALID_PURPOSES } from "~/utils/list-query";
import { buildPageMeta, robotsNoIndex } from "~/utils/seo";
import {
  buildSavePayload,
  createInitialPublishState,
  hasUnsavedChanges,
  isChanged,
  publishReducer,
  type PublishItem,
  type StoredBlueprint,
} from "~/utils/publish-state";
import { buildLoginUrl } from "~/utils/return-to";
import { layoutUrl } from "~/utils/storage.server";
import { pictureUrl } from "~/utils/upload-rules";

const OBJECT_ID_RE = /^[0-9a-fA-F]{24}$/;
const PARSE_DEBOUNCE_MS = 350;

const FIELD_FOCUS_ORDER: ReadonlyArray<readonly [BlueprintField, string]> = [
  ["code", "blueprint-code"],
  ["title", "blueprint-title"],
  ["purpose", "publish-purpose"],
  ["traits", "publish-traits"],
  ["items", "publish-items"],
  ["pics", "publish-cover"],
  ["noLayout", "publish-cover"],
  ["description", "blueprint-description"],
  ["collections", "publish-collections"],
];

export const handle = {
  i18n: [
    "common",
    "publish",
    "list",
    "filter",
    "upload",
    "collection_edit",
    "ui",
  ],
};

export const links: LinksFunction = () => [...markdownViewLinks()];

export const meta: MetaFunction = ({ loaderData: rawData }) => {
  const loaderData = rawData as { i18n?: { title?: string } } | undefined;
  return buildPageMeta({
    title: (loaderData?.i18n?.title || "") + " - DSP2B",
    robots: robotsNoIndex(),
    noindexOnly: true,
  });
};

function parseJsonSafe<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export const loader: LoaderFunction = async ({ request, params }) => {
  const lng = getLocale(request);
  const url = new URL(request.url);
  const returnTo = `${url.pathname}${url.search}`;
  const user = await authenticator.isAuthenticated(request, {
    failureRedirect: buildLoginUrl(lng, returnTo),
  });

  const id = params["id"];
  let stored: StoredBlueprint | null = null;

  if (id) {
    if (!OBJECT_ID_RE.test(id)) {
      throw await errNotFound(request, ErrBuleprint.NotFound);
    }
    const bp = await prisma.blueprint.findUnique({
      where: { id },
      include: { blueprint_product: true },
    });
    if (!bp || bp.status !== 1 || bp.user_id !== user.id) {
      throw await errNotFound(request, ErrBuleprint.NotFound);
    }

    const [colRows, bpLayoutUrl] = await Promise.all([
      prisma.blueprint_collection.findMany({
        where: {
          blueprint_id: bp.id,
          collection: { user_id: user.id },
        },
        select: { collection_id: true },
      }),
      layoutUrl(bp.id, defaultStorageRoot()),
    ]);

    const items: PublishItem[] = bp.blueprint_product.map((p, idx) => {
      const role = (p.role as ItemRole | null) ?? null;
      if (!role) {
        return {
          key: `legacy:${p.item_id}:${idx}`,
          item_id: p.item_id,
          role: null,
          rate: p.rate !== null && p.rate !== undefined ? Math.abs(p.rate) : Math.abs(p.count),
          legacyCount: p.count,
        };
      }
      return {
        key: `stored:${p.item_id}:${role}:${idx}`,
        item_id: p.item_id,
        role,
        rate: p.rate !== null && p.rate !== undefined ? Math.abs(p.rate) : null,
      };
    });

    const systemTagSet = new Set(SYSTEM_TAG_KEYS);
    const area =
      bp.area_width !== null &&
      bp.area_height !== null &&
      bp.area_count !== null
        ? {
            width: bp.area_width,
            height: bp.area_height,
            count: bp.area_count,
          }
        : null;

    stored = {
      id: bp.id,
      code: bp.blueprint,
      title: bp.title,
      description: bp.description ?? "",
      purpose: (bp.purpose as BlueprintPurpose | null) ?? null,
      traits: (bp.tag ?? []).filter((k) => systemTagSet.has(k)),
      items,
      pics: bp.pic_list ?? [],
      noLayout: bp.no_layout === true,
      layoutUrl: bpLayoutUrl,
      collections: Array.from(new Set(colRows.map((c) => c.collection_id))),
      original: bp.original === 1,
      buildings: parseJsonSafe<CoverBuilding[]>(bp.buildings, []),
      icons: parseJsonSafe<CoverIcons | null>(bp.icons, null),
      area,
      updatetime: bp.updatetime.toISOString(),
    };
  }

  const [tree, t] = await Promise.all([
    collectionTree(user),
    i18next.getFixedT(request, "publish"),
  ]);

  return json({
    tree,
    stored,
    user: {
      id: user.id,
      username: user.username,
      avatar: user.avatar ?? null,
    },
    i18n: {
      title: stored ? `${t("edit_title")} - ${stored.title}` : t("create_title"),
    },
  });
};

export const action: ActionFunction = async ({ request, params }) => {
  const csrfError = checkSameOrigin(request);
  if (csrfError) {
    return csrfError;
  }
  if (request.method !== "POST") {
    return errBadRequest(request, -1);
  }
  const user = await authenticator.isAuthenticated(request);
  if (!user) {
    return errBadRequest(request, ErrUser.UserNotLogin);
  }
  let input: unknown;
  try {
    input = await request.json();
  } catch {
    return errBadRequest(request, -1);
  }
  try {
    const result = await saveBlueprint({
      request,
      user: { id: user.id },
      id: params["id"] ?? null,
      input,
    });
    return json(result, { status: result.ok ? 200 : result.status });
  } catch (e) {
    console.error(e);
    return errInternalServer(request, -2);
  }
};

function headerToCoverIcons(
  header?: Partial<BlueprintHeader> | null
): CoverIcons | null {
  if (!header || !header.Layout) return null;
  const toInfo = (id?: number) => {
    if (!id) return undefined;
    const iconPath = itemIconPath(id);
    return iconPath ? { ItemID: id, IconPath: iconPath } : undefined;
  };
  const icons: CoverIcons = {
    Layout: header.Layout,
    Icon0: toInfo(header.Icon0),
    Icon1: toInfo(header.Icon1),
    Icon2: toInfo(header.Icon2),
    Icon3: toInfo(header.Icon3),
    Icon4: toInfo(header.Icon4),
    Icon5: toInfo(header.Icon5),
  };
  if (
    !icons.Icon0 &&
    !icons.Icon1 &&
    !icons.Icon2 &&
    !icons.Icon3 &&
    !icons.Icon4 &&
    !icons.Icon5
  ) {
    return null;
  }
  return icons;
}

type ParseApiResponse = {
  code?: number;
  msg?: string;
  data?: {
    blueprint?: Partial<BlueprintHeader>;
    buildings?: Building[];
    detected?: DetectedBlueprint;
    code_hash?: string;
  };
};

type LoaderPayload = {
  tree: CollectionTree[];
  stored: StoredBlueprint | null;
  user: { id: string; username: string; avatar: string | null };
};

export default function CreateBlueprintPage() {
  const { tree, stored, user } = useLoaderData<LoaderPayload>();
  // 在发布与编辑不同蓝图之间切换时重建表单状态，避免残留上一张蓝图的数据
  return (
    <CreateBlueprintForm
      key={stored?.id ?? "new"}
      initialTree={tree}
      stored={stored}
      user={user}
    />
  );
}

function CreateBlueprintForm({
  initialTree,
  stored,
  user,
}: {
  initialTree: CollectionTree[];
  stored: StoredBlueprint | null;
  user: { id: string; username: string; avatar: string | null };
}) {
  const { t } = useTranslation("publish");
  const locale = useLocale();
  const navigate = useNavigate();

  const [state, dispatch] = useReducer(
    publishReducer,
    stored,
    createInitialPublishState
  );
  const saveFetcher = useFetcher<
    SaveBlueprintResult | { code?: number; msg?: string }
  >({ key: "save-blueprint" });
  const [uploadBusy, setUploadBusy] = useState(false);

  const parseSeqRef = useRef(0);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const titleRef = useRef(state.title);
  const descRef = useRef(state.description);
  const savedRef = useRef(false);
  const handledSaveRef = useRef<
    SaveBlueprintResult | { code?: number; msg?: string } | undefined
  >(undefined);

  useEffect(() => {
    titleRef.current = state.title;
    descRef.current = state.description;
  }, [state.title, state.description]);

  // 卸载时取消防抖和进行中的解析请求
  useEffect(() => {
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      abortRef.current?.abort();
    };
  }, []);

  const dirty = hasUnsavedChanges(state);

  // 浏览器刷新或关闭标签页时提示未保存内容
  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  // 站内路由跳转前拦截未保存改动
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      !savedRef.current &&
      dirty &&
      currentLocation.pathname !== nextLocation.pathname
  );

  const runParse = useCallback(
    async (codeToParse: string, seq: number) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      dispatch({ type: "parseStarted", seq });

      try {
        const resp = await fetch("/web-api/blueprint?action=parse", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            blueprint: codeToParse,
            title: titleRef.current || undefined,
            description: descRef.current || undefined,
          }),
          signal: controller.signal,
        });

        if (controller.signal.aborted || seq !== parseSeqRef.current) {
          return;
        }

        if (resp.status >= 500) {
          dispatch({
            type: "parseFailed",
            seq,
            error: t("code_service_unavailable"),
          });
          return;
        }

        const body = (await resp.json().catch(() => null)) as ParseApiResponse | null;
        if (!resp.ok || !body || body.code !== 0 || !body.data?.detected) {
          dispatch({
            type: "parseFailed",
            seq,
            error: body?.msg || t("code_parse_failed"),
          });
          return;
        }

        const header = body.data.blueprint;
        const buildings: CoverBuilding[] = Array.isArray(body.data.buildings)
          ? body.data.buildings.map((b) => ({
              item_id: b.item_id,
              count: b.count,
              icon_path: b.icon_path,
            }))
          : [];

        dispatch({
          type: "parsed",
          seq,
          detected: body.data.detected,
          codeHash: body.data.code_hash ?? "",
          meta: {
            shortDesc: header?.ShortDesc ?? "",
            desc: header?.Desc ?? "",
            buildings,
            icons: headerToCoverIcons(header),
          },
        });
      } catch (err) {
        if (controller.signal.aborted || seq !== parseSeqRef.current) {
          return;
        }
        console.error(err);
        dispatch({
          type: "parseFailed",
          seq,
          error: t("code_service_unavailable"),
        });
      }
    },
    [t]
  );

  const handleCodeChange = useCallback(
    (nextCode: string) => {
      if (debounceRef.current) {
        clearTimeout(debounceRef.current);
        debounceRef.current = null;
      }
      abortRef.current?.abort();
      parseSeqRef.current += 1;
      const seq = parseSeqRef.current;

      dispatch({ type: "paste", code: nextCode });

      // 换回已保存的原代码或清空时不需要再调解析接口
      if (stored && nextCode === stored.code) {
        return;
      }
      if (nextCode.trim().length === 0) {
        return;
      }

      debounceRef.current = setTimeout(() => {
        void runParse(nextCode, seq);
      }, PARSE_DEBOUNCE_MS);
    },
    [runParse, stored]
  );

  const focusFirstError = useCallback(
    (fieldErrors: Partial<Record<BlueprintField, string>>) => {
      for (const [field, elementId] of FIELD_FOCUS_ORDER) {
        if (fieldErrors[field]) {
          requestAnimationFrame(() => {
            const el = document.getElementById(elementId);
            el?.focus();
            el?.scrollIntoView({ block: "center", behavior: "smooth" });
          });
          return;
        }
      }
    },
    []
  );

  const saving = state.saving || saveFetcher.state !== "idle";
  const canSubmit = state.phase === "ready" && !saving && !uploadBusy;

  useEffect(() => {
    const body = saveFetcher.data;
    if (
      saveFetcher.state !== "idle" ||
      !body ||
      handledSaveRef.current === body
    ) {
      return;
    }
    handledSaveRef.current = body;

    if ("ok" in body && body.ok) {
      savedRef.current = true;
      dispatch({ type: "saved" });
      const detailUrl = `/${locale}/blueprint/${body.id}`;
      navigate(detailUrl);
      notify.success(t(state.isEdit ? "updated_toast" : "published_toast"));
      return;
    }

    if ("fieldErrors" in body) {
      const fieldErrors = body.fieldErrors ?? {};
      const formError =
        fieldErrors._form ??
        (Object.keys(fieldErrors).length === 0 ? body.msg : null);
      dispatch({ type: "saveFailed", fieldErrors, formError });
      focusFirstError(fieldErrors);
      return;
    }

    const fallbackMsg =
      "msg" in body && body.msg ? body.msg : t("save_failed");
    dispatch({ type: "saveFailed", formError: fallbackMsg });
  }, [
    saveFetcher.state,
    saveFetcher.data,
    locale,
    navigate,
    t,
    state.isEdit,
    focusFirstError,
  ]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;

    const trimmedTitle = state.title.trim();
    if (trimmedTitle.length < 1 || Array.from(trimmedTitle).length > 40) {
      const fieldErrors: Partial<Record<BlueprintField, string>> = {
        title: t("title_required"),
      };
      dispatch({ type: "saveFailed", fieldErrors });
      focusFirstError(fieldErrors);
      return;
    }

    dispatch({ type: "saveStarted" });
    saveFetcher.submit(JSON.stringify(buildSavePayload(state)), {
      method: "POST",
      encType: "application/json",
    });
  };

  const previewCoverSources = useMemo(
    () =>
      coverSources({
        pics: state.pics.map((k) => pictureUrl(k)),
        layoutUrl: state.layoutUrl,
        noLayout: state.noLayout,
        icons: state.icons,
        buildings: state.buildings,
      }),
    [state.pics, state.layoutUrl, state.noLayout, state.icons, state.buildings]
  );

  const showRestore = isChanged(state.detected, state);
  const showRest = state.phase === "ready";
  const codeMatchesStored = Boolean(stored && state.code === stored.code);

  const saveHint = !showRest
    ? state.phase === "parsing"
      ? t("code_recognising")
      : t("paste_first_hint")
    : uploadBusy
      ? t("uploading_hint")
      : null;

  return (
    <div className="mx-auto w-full min-w-0 max-w-6xl pb-8">
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
        <div className="flex min-w-0 flex-col gap-6">
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">
            {state.isEdit ? t("edit_title") : t("create_title")}
          </h1>

          <form
            noValidate
            onSubmit={handleSubmit}
            className="flex flex-col gap-6"
          >
            {state.formError && (
              <Alert variant="destructive">
                <AlertDescription>{state.formError}</AlertDescription>
              </Alert>
            )}

            {state.redetectedNotice && (
              <Alert variant="info">
                <AlertTitle>{t("redetected_title")}</AlertTitle>
                <AlertDescription>{t("redetected_desc")}</AlertDescription>
              </Alert>
            )}

            <CodeSection
              isEdit={state.isEdit}
              phase={state.phase}
              code={state.code}
              codeEditing={state.codeEditing}
              hasStoredCode={Boolean(stored)}
              codeMatchesStored={codeMatchesStored}
              parseError={state.parseError}
              fieldError={state.fieldErrors.code}
              buildings={state.buildings}
              area={state.area}
              coverSources={previewCoverSources}
              title={state.title}
              onCodeChange={handleCodeChange}
              onOpenEditor={() => dispatch({ type: "openCodeEditor" })}
              onCancelEditor={() => dispatch({ type: "cancelCodeEditor" })}
              onRestoreOriginalCode={() => {
                if (stored) {
                  handleCodeChange(stored.code);
                }
              }}
            />

            {showRest && (
              <>
                <Field invalid={Boolean(state.fieldErrors.title)}>
                  <FieldLabel htmlFor="blueprint-title">
                    {t("title_label")}
                  </FieldLabel>
                  <Input
                    id="blueprint-title"
                    value={state.title}
                    maxLength={40}
                    placeholder={t("title_placeholder")}
                    aria-invalid={Boolean(state.fieldErrors.title) || undefined}
                    onChange={(e) =>
                      dispatch({ type: "editTitle", value: e.target.value })
                    }
                  />
                  {state.fieldErrors.title && (
                    <FieldError match>{state.fieldErrors.title}</FieldError>
                  )}
                </Field>

                {state.detected && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted/50 px-3 py-2 text-sm text-muted-foreground">
                    <span>{t("detected_hint")}</span>
                    {showRestore && (
                      <Button
                        type="button"
                        variant="link"
                        size="sm"
                        className="h-auto p-0"
                        onClick={() => {
                          dispatch({ type: "restoreDetected" });
                          notify.info(t("restored_toast"));
                        }}
                      >
                        <RotateCcwIcon data-icon="inline-start" />
                        {t("restore_detected")}
                      </Button>
                    )}
                  </div>
                )}

                {/* 用途：单选，可不选 */}
                <section
                  id="publish-purpose"
                  tabIndex={-1}
                  aria-labelledby="publish-purpose-label"
                  className="flex flex-col gap-2 outline-none"
                >
                  <span
                    id="publish-purpose-label"
                    className="text-sm leading-none font-medium text-foreground"
                  >
                    {t("purpose_label")}
                  </span>
                  <div
                    role="group"
                    aria-labelledby="publish-purpose-label"
                    className="flex flex-wrap gap-2"
                  >
                    {VALID_PURPOSES.map((p) => {
                      const active = state.purpose === p;
                      return (
                        <Button
                          key={p}
                          type="button"
                          variant="outline"
                          size="sm"
                          aria-pressed={active}
                          onClick={() =>
                            dispatch({
                              type: "editPurpose",
                              value: active ? null : p,
                            })
                          }
                          className={cn(
                            "h-9 px-3 font-normal max-md:h-11",
                            active &&
                              "border-primary bg-secondary font-medium text-secondary-foreground hover:bg-secondary/80"
                          )}
                        >
                          {t(`purpose_${p}`)}
                        </Button>
                      );
                    })}
                  </div>
                  {state.fieldErrors.purpose ? (
                    <p role="alert" className="text-sm text-destructive">
                      {state.fieldErrors.purpose}
                    </p>
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      {t("purpose_hint")}
                    </p>
                  )}
                </section>

                {/* 特点：多选，每项选中后展示对应解释 */}
                <section
                  id="publish-traits"
                  tabIndex={-1}
                  aria-labelledby="publish-traits-label"
                  className="flex flex-col gap-2 outline-none"
                >
                  <span
                    id="publish-traits-label"
                    className="text-sm leading-none font-medium text-foreground"
                  >
                    {t("traits_label")}
                  </span>
                  <div
                    role="group"
                    aria-labelledby="publish-traits-label"
                    className="flex flex-wrap gap-2"
                  >
                    {SYSTEM_TAG_KEYS.map((key) => {
                      const active = state.traits.includes(key);
                      return (
                        <Button
                          key={key}
                          type="button"
                          variant="outline"
                          size="sm"
                          aria-pressed={active}
                          onClick={() =>
                            dispatch({ type: "toggleTrait", trait: key })
                          }
                          className={cn(
                            "h-9 gap-1.5 px-3 font-normal max-md:h-11",
                            active &&
                              "border-primary bg-secondary font-medium text-secondary-foreground hover:bg-secondary/80"
                          )}
                        >
                          <TraitIcon trait={key} className="size-4" />
                          {t(`trait_${key}`)}
                        </Button>
                      );
                    })}
                  </div>
                  {state.fieldErrors.traits ? (
                    <p role="alert" className="text-sm text-destructive">
                      {state.fieldErrors.traits}
                    </p>
                  ) : state.traits.length > 0 ? (
                    <ul className="flex flex-col gap-1 text-sm text-muted-foreground">
                      {state.traits.map((key) => (
                        <li key={key}>
                          <span className="font-medium text-foreground">
                            {t(`trait_${key}`)}
                          </span>
                          {": "}
                          {t(`trait_${key}_desc`)}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      {t("traits_none")}
                    </p>
                  )}
                </section>

                <ItemsSection
                  items={state.items}
                  error={state.fieldErrors.items}
                  onChangeRole={(key, role) =>
                    dispatch({ type: "editItemRole", key, role })
                  }
                  onChangeRate={(key, rate) =>
                    dispatch({ type: "editItemRate", key, rate })
                  }
                  onRemove={(key) => dispatch({ type: "removeItem", key })}
                  onAdd={(itemId) =>
                    dispatch({ type: "addItem", item_id: itemId })
                  }
                />

                <CoverSection
                  pics={state.pics}
                  noLayout={state.noLayout}
                  layoutUrl={state.layoutUrl}
                  icons={state.icons}
                  buildings={state.buildings}
                  title={state.title}
                  error={state.fieldErrors.pics || state.fieldErrors.noLayout}
                  onPicsChange={(pics) => dispatch({ type: "editPics", pics })}
                  onRemoveLayout={() => dispatch({ type: "removeLayout" })}
                  onUseLayout={() => dispatch({ type: "useLayout" })}
                  onUploadBusyChange={setUploadBusy}
                />

                <DescriptionSection
                  value={state.description}
                  error={state.fieldErrors.description}
                  onChange={(value) =>
                    dispatch({ type: "editDescription", value })
                  }
                />

                <Field invalid={Boolean(state.fieldErrors.collections)}>
                  <FieldLabel htmlFor="publish-collections">
                    {t("collections_label")}
                  </FieldLabel>
                  <CollectionPicker
                    id="publish-collections"
                    multiple
                    allowCreate
                    collections={initialTree}
                    value={state.collections}
                    placeholder={t("collections_placeholder")}
                    aria-invalid={
                      Boolean(state.fieldErrors.collections) || undefined
                    }
                    onChange={(collections) =>
                      dispatch({ type: "editCollections", collections })
                    }
                  />
                  {state.fieldErrors.collections && (
                    <FieldError match>
                      {state.fieldErrors.collections}
                    </FieldError>
                  )}
                </Field>

                <Field orientation="horizontal">
                  <Checkbox
                    id="publish-original"
                    checked={state.original}
                    onCheckedChange={(checked) =>
                      dispatch({
                        type: "editOriginal",
                        original: checked === true,
                      })
                    }
                  />
                  <FieldLabel htmlFor="publish-original">
                    {t("original_label")}
                  </FieldLabel>
                </Field>
              </>
            )}

            {/* 桌面留在表单底部；手机固定在屏幕底边 */}
            <div
              data-bottom-bar
              className="fixed inset-x-0 bottom-0 z-30 flex items-center gap-3 border-t border-border bg-background/95 px-4 py-3 backdrop-blur-sm md:static md:border-0 md:bg-transparent md:px-0 md:py-0 md:backdrop-blur-none"
            >
              <Button
                type="submit"
                size="lg"
                busy={saving}
                disabled={!canSubmit}
                className="max-md:w-full"
              >
                {saving
                  ? t("saving")
                  : state.isEdit
                    ? t("update_button")
                    : t("publish_button")}
              </Button>
              {saveHint && (
                <span className="hidden text-sm text-muted-foreground md:inline">
                  {saveHint}
                </span>
              )}
            </div>
          </form>
        </div>

        <PublishPreview
          state={state}
          coverSources={previewCoverSources}
          user={user}
        />
      </div>

      {/* 离开确认弹窗 */}
      <AlertDialog
        open={blocker.state === "blocked"}
        onOpenChange={(open) => {
          if (!open && blocker.state === "blocked") {
            blocker.reset();
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {state.isEdit ? t("edit_title") : t("create_title")}
            </AlertDialogTitle>
            <AlertDialogDescription>{t("leave_confirm")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel
              onClick={() => {
                if (blocker.state === "blocked") blocker.reset();
              }}
            >
              {t("leave_stay")}
            </AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                if (blocker.state === "blocked") blocker.proceed();
              }}
            >
              {t("leave_leave")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
