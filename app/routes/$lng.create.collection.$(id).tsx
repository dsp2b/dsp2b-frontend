import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import {
  Link,
  useFetcher,
  useLoaderData,
  useNavigate,
  type ActionFunction,
  type LoaderFunction,
  type MetaFunction,
} from "react-router";
import { ArrowLeftIcon } from "lucide-react";
import { collection } from "@prisma/client";
import { APIDataResponse } from "~/services/api";
import { ErrCollection, ErrUser } from "~/code/user";
import { authenticator } from "~/services/auth.server";
import prisma from "~/db.server";
import { checkSameOrigin } from "~/utils/csrf.server";
import { errBadRequest, errNotFound } from "~/utils/errcode";
import { success, json } from "~/utils/httputils";
import { jsonData, notifyCollectionUpdate } from "~/utils/utils.server";
import { LimitSvc } from "~/services/limit.server";
import i18next from "~/i18next.server";
import { getLocale, useLocale } from "~/utils/i18n";
import { buildLoginUrl } from "~/utils/return-to";
import { buildPageMeta, robotsNoIndex } from "~/utils/seo";

import { collectionTree } from "~/services/collection.server";
import {
  type CollectionTree,
  flattenTree,
  selectableParents,
} from "~/utils/collection-tree";
import {
  type CollectionInputError,
  parseCollectionInput,
} from "~/utils/collection-input";
import { CollectionPicker } from "~/components/CollectionPicker/CollectionPicker";
import { notify } from "~/components/layout/notify";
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
import { Button } from "~/components/ui/button";
import { Checkbox } from "~/components/ui/checkbox";
import {
  Field,
  FieldControl,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { RadioGroup, RadioGroupItem } from "~/components/ui/radio-group";
import { Textarea } from "~/components/ui/textarea";

const OBJECT_ID_RE = /^[0-9a-fA-F]{24}$/;

function mapCollectionInputError(error: CollectionInputError): number {
  switch (error) {
    case "title_invalid":
      return ErrCollection.TitleInvalid;
    case "description_invalid":
      return ErrCollection.DescriptionInvalid;
    case "parent_invalid":
      return ErrCollection.ParentInvalid;
    case "has_cycle":
      return ErrCollection.HasCycle;
    case "visibility_invalid":
      return -1;
  }
}

export const action: ActionFunction = async ({ request, params }) => {
  const csrfError = checkSameOrigin(request);
  if (csrfError) {
    return csrfError;
  }
  if (request.method.toUpperCase() !== "POST") {
    return errBadRequest(request, -1);
  }
  const user = await authenticator.isAuthenticated(request);
  if (!user) {
    return errBadRequest(request, ErrUser.UserNotLogin);
  }
  const id = params["id"];
  let oldCollection: collection | null = null;
  if (id) {
    if (!OBJECT_ID_RE.test(id)) {
      return errNotFound(request, ErrCollection.NotFound);
    }
    oldCollection = await prisma.collection.findUnique({
      where: {
        id: id,
      },
    });
    if (!oldCollection || oldCollection.status !== 1 || user.id != oldCollection.user_id) {
      return errNotFound(request, ErrCollection.NotFound);
    }
  }
  let body: Record<string, unknown>;
  try {
    const raw = await jsonData<unknown>(request);
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      return errBadRequest(request, -1);
    }
    body = raw as Record<string, unknown>;
  } catch {
    return errBadRequest(request, -1);
  }
  const [result, err] = await LimitSvc.limit(
    request,
    user.id,
    "create_collection",
    "",
    LimitSvc.second(60),
    5,
    async () => {
      const userCollections = await prisma.collection.findMany({
        where: {
          user_id: user.id,
        },
        select: {
          id: true,
          user_id: true,
          parent_id: true,
        },
      });
      const parsed = parseCollectionInput(body, {
        userId: user.id,
        currentId: oldCollection?.id,
        storedPublic: oldCollection?.public,
        collections: userCollections,
      });
      if (!parsed.ok) {
        return errBadRequest(request, mapCollectionInputError(parsed.error));
      }
      const {
        title,
        description,
        parent_id: parentId,
        public: visibility,
      } = parsed.data;
      // 检查是否同名
      const duplicate = await prisma.collection.findFirst({
        where: {
          user_id: user.id,
          title,
          ...(oldCollection ? { NOT: { id: oldCollection.id } } : {}),
        },
        select: { id: true },
      });
      if (duplicate) {
        return errBadRequest(request, ErrCollection.TitleDuplicate);
      }
      let saved: collection;
      try {
        if (oldCollection) {
          saved = await prisma.collection.update({
            data: {
              title,
              description,
              parent_id: parentId,
              user: {
                connect: {
                  id: user.id,
                },
              },
              public: visibility,
              updatetime: new Date(),
            },
            where: {
              id: oldCollection.id,
            },
          });
        } else {
          saved = await prisma.collection.create({
            data: {
              title,
              description,
              parent_id: parentId ?? undefined,
              user: {
                connect: {
                  id: user.id,
                },
              },
              public: visibility,
            },
          });
        }
      } catch (e: unknown) {
        if ((e as { code?: unknown } | null)?.code === "P2002") {
          return errBadRequest(request, ErrCollection.TitleDuplicate);
        }
        throw e;
      }
      notifyCollectionUpdate(saved.id);
      // 移动上级或变更可见性时，通知旧上级与新上级重建下载包
      if (oldCollection?.parent_id && oldCollection.parent_id !== saved.parent_id) {
        notifyCollectionUpdate(oldCollection.parent_id);
      }
      if (
        saved.parent_id &&
        (saved.parent_id !== oldCollection?.parent_id ||
          saved.public !== oldCollection?.public)
      ) {
        notifyCollectionUpdate(saved.parent_id);
      }
      return success(saved.id);
    }
  );
  if (err) {
    return errBadRequest(request, ErrUser.UploadTooMany);
  }
  return result;
};


// 组件用到的命名空间：自己的文字、通用文字和基础组件自带的“关闭”“加载中”
export const handle = { i18n: ["common", "collection_edit", "ui"] };

export const meta: MetaFunction = ({ loaderData: rawData }) => {
  const loaderData = rawData as { i18n?: { title?: string } } | undefined;
  return buildPageMeta({
    title: (loaderData?.i18n?.title || "") + " - DSP2B",
    robots: robotsNoIndex(),
    noindexOnly: true,
  });
};

export const loader: LoaderFunction = async ({ request, params }) => {
  const lng = getLocale(request);
  const url = new URL(request.url);
  const user = await authenticator.isAuthenticated(request, {
    failureRedirect: buildLoginUrl(lng, `${url.pathname}${url.search}`),
  });
  const id = params.id;
  let collection: collection | null = null;
  if (id) {
    if (!OBJECT_ID_RE.test(id)) {
      throw await errNotFound(request, ErrCollection.NotFound);
    }
    collection = await prisma.collection.findUnique({
      where: {
        id: id,
      },
    });
    if (!collection || collection.status !== 1 || collection.user_id !== user.id) {
      throw await errNotFound(request, ErrCollection.NotFound);
    }
  }
  const t = await i18next.getFixedT(request, "collection_edit");
  return json({
    tree: await collectionTree(user),
    collection,
    i18n: {
      title: collection
        ? t("edit_title") + " - " + collection.title
        : t("create_title"),
    },
  });
};

type FormErrors = {
  title?: string;
  description?: string;
  parent?: string;
  form?: string;
};

// 服务端拒绝时，把错误放回它对应的控件下
function mapSaveError(code?: number, msg?: string): FormErrors {
  switch (code) {
    case ErrCollection.TitleInvalid:
    case ErrCollection.TitleDuplicate:
      return { title: msg };
    case ErrCollection.DescriptionInvalid:
      return { description: msg };
    case ErrCollection.ParentInvalid:
    case ErrCollection.HasCycle:
      return { parent: msg };
    default:
      return { form: msg };
  }
}

export default function CreateCollection() {
  const { tree, collection } = useLoaderData<{
    tree: CollectionTree[];
    collection?: collection;
  }>();
  // 在新建与不同蓝图集编辑之间跳转时重建表单，避免残留上一个蓝图集的输入
  return (
    <CreateCollectionForm
      key={collection?.id ?? "new"}
      tree={tree}
      collection={collection}
    />
  );
}

function CreateCollectionForm({
  tree,
  collection,
}: {
  tree: CollectionTree[];
  collection?: collection;
}) {
  const { t } = useTranslation("collection_edit");
  const uLocale = "/" + useLocale();
  const navigate = useNavigate();
  const fetcher = useFetcher<APIDataResponse<string>>({ key: "create" });
  const saving = fetcher.state !== "idle";
  const handledSave = useRef<APIDataResponse<string> | undefined>(undefined);

  // 编辑时不能选自己和下级作上级
  const parentTree = useMemo(
    () => (collection ? selectableParents(tree, collection.id) : tree),
    [tree, collection]
  );
  // 旧数据里它可能挂在自己的下级下，列表里已经是顶层，这里按顶层显示，保存后即修正
  const storedParent = collection?.parent_id ?? null;
  const validParent = flattenTree(parentTree).some(
    (node) => node.id === storedParent
  )
    ? storedParent
    : null;

  const [title, setTitle] = useState(collection?.title ?? "");
  const [description, setDescription] = useState(collection?.description ?? "");
  const [parentId, setParentId] = useState<string | null>(validParent);
  const [visibility, setVisibility] = useState<1 | 2>(
    collection?.public === 2 ? 2 : 1
  );
  const [errors, setErrors] = useState<FormErrors>({});
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteBlueprints, setDeleteBlueprints] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  useEffect(() => {
    const data = fetcher.data;
    if (saving || !data || handledSave.current === data) {
      return;
    }
    handledSave.current = data;
    if (typeof data !== "object") {
      setErrors({ form: t("save_failed") });
      return;
    }
    if (data.code === 0 && typeof data.data === "string") {
      notify.success(t(collection ? "updated" : "created"));
      navigate(uLocale + "/collection/" + data.data);
      return;
    }
    setErrors(mapSaveError(data.code, data.msg));
    // handledSave 保证同一份响应只处理一次，所以这里可以放心列出全部依赖
  }, [fetcher.state, fetcher.data, saving, t, collection, uLocale, navigate]);

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (saving) {
      return;
    }
    const trimmed = title.trim();
    if (trimmed.length < 2 || trimmed.length > 40) {
      setErrors({ title: t("title_required") });
      document.getElementById("collection-title")?.focus();
      return;
    }
    setErrors({});
    fetcher.submit(
      { title, description, parent_id: parentId, public: visibility },
      { method: "POST", encType: "application/json" }
    );
  };

  const confirmDelete = async () => {
    if (!collection || deleting) {
      return;
    }
    setDeleting(true);
    setDeleteError(null);
    try {
      const res = await fetch(
        `/web-api/collection/${collection.id}${
          deleteBlueprints ? "?delete_blueprint=true" : ""
        }`,
        { method: "DELETE" }
      );
      const data: unknown = await res.json().catch(() => null);
      const body =
        typeof data === "object" && data
          ? (data as { code?: number; msg?: string })
          : null;
      if (res.ok && body?.code === 0) {
        setDeleteOpen(false);
        notify.success(t("deleted"));
        navigate(uLocale + "/collection");
        return;
      }
      setDeleteError(body?.msg || t("delete_failed"));
    } catch {
      setDeleteError(t("delete_failed"));
    } finally {
      setDeleting(false);
    }
  };

  const backTo = collection
    ? `${uLocale}/collection/${collection.id}`
    : `${uLocale}/collection`;

  return (
    <div className="mx-auto flex w-full min-w-0 max-w-[728px] flex-col gap-5">
      <Link
        to={backTo}
        className="flex items-center gap-1.5 self-start text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeftIcon className="size-4" />
        {collection ? t("back_to_collection") : t("back_to_list")}
      </Link>
      <h1 className="text-2xl font-semibold">
        {collection ? t("edit_title") : t("create_title")}
      </h1>

      <form className="flex flex-col gap-7" noValidate onSubmit={onSubmit}>
        {errors.form && (
          <Alert variant="destructive">
            <AlertDescription>{errors.form}</AlertDescription>
          </Alert>
        )}
        <FieldGroup className="gap-7">
          <Field invalid={!!errors.title}>
            <FieldLabel htmlFor="collection-title">{t("title_label")}</FieldLabel>
            <Input
              id="collection-title"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              maxLength={40}
            />
            <FieldDescription>{t("title_hint")}</FieldDescription>
            <FieldError match={!!errors.title}>{errors.title}</FieldError>
          </Field>

          <Field invalid={!!errors.parent}>
            <FieldLabel htmlFor="collection-parent">
              {t("parent_label")}
            </FieldLabel>
            <CollectionPicker
              id="collection-parent"
              value={parentId}
              onChange={setParentId}
              collections={parentTree}
              allowCreate
              noneLabel={t("parent_none")}
              aria-invalid={!!errors.parent}
              aria-describedby={
                errors.parent ? "collection-parent-error" : undefined
              }
            />
            <FieldError id="collection-parent-error" match={!!errors.parent}>
              {errors.parent}
            </FieldError>
          </Field>

          <Field invalid={!!errors.description}>
            <FieldLabel htmlFor="collection-description">
              {t("description_label")}
            </FieldLabel>
            <FieldControl
              render={
                <Textarea
                  id="collection-description"
                  rows={6}
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                />
              }
            />
            <FieldDescription>{t("description_hint")}</FieldDescription>
            <FieldError match={!!errors.description}>{errors.description}</FieldError>
          </Field>

          <FieldSet>
            <FieldLegend id="collection-visibility-label">
              {t("visibility_label")}
            </FieldLegend>
            <RadioGroup
              value={visibility}
              onValueChange={(next) => setVisibility(next as 1 | 2)}
              aria-labelledby="collection-visibility-label"
              className="gap-2"
            >
              {(
                [
                  [1, "visibility_public", "visibility_public_hint"],
                  [2, "visibility_private", "visibility_private_hint"],
                ] as const
              ).map(([level, label, hint]) => (
                <label
                  key={level}
                  className="flex cursor-pointer items-start gap-3 rounded-lg border border-input p-3 transition-colors hover:border-ring has-data-checked:border-primary has-data-checked:bg-accent/40"
                >
                  <RadioGroupItem value={level} className="mt-0.5" />
                  <span className="flex flex-col gap-0.5">
                    <span className="text-sm leading-none font-medium">
                      {t(label)}
                    </span>
                    <span className="text-sm text-muted-foreground">
                      {t(hint)}
                    </span>
                  </span>
                </label>
              ))}
            </RadioGroup>
          </FieldSet>
        </FieldGroup>

        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" busy={saving}>
            {collection ? t("save") : t("create")}
          </Button>
          {collection && (
            <AlertDialog
              open={deleteOpen}
              onOpenChange={(open) => {
                setDeleteOpen(open);
                if (!open) {
                  setDeleteError(null);
                }
              }}
            >
              <AlertDialogTrigger
                render={<Button variant="destructive" />}
                className="ml-auto"
              >
                {t("delete")}
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>{t("delete_title")}</AlertDialogTitle>
                  <AlertDialogDescription>
                    {t("delete_desc")}
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <div className="flex flex-col gap-1.5">
                  <Field orientation="horizontal">
                    <Checkbox
                      id="collection-delete-blueprints"
                      checked={deleteBlueprints}
                      onCheckedChange={setDeleteBlueprints}
                    />
                    <FieldLabel htmlFor="collection-delete-blueprints">
                      {t("delete_blueprints")}
                    </FieldLabel>
                  </Field>
                  <p className="pl-6 text-sm text-muted-foreground">
                    {t("delete_blueprints_hint")}
                  </p>
                </div>
                {deleteError && (
                  <Alert variant="destructive">
                    <AlertDescription>{deleteError}</AlertDescription>
                  </Alert>
                )}
                <AlertDialogFooter>
                  <AlertDialogCancel disabled={deleting}>
                    {t("cancel")}
                  </AlertDialogCancel>
                  <AlertDialogAction
                    variant="destructive"
                    busy={deleting}
                    onClick={confirmDelete}
                  >
                    {t("delete_confirm")}
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          )}
        </div>
      </form>
    </div>
  );
}
