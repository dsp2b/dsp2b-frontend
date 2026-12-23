import { useCallback, useContext, useEffect, useRef, useState } from "react";
import type {
  LinksFunction,
  LoaderFunctionArgs,
  MetaFunction,
} from "react-router";
import {
  Link,
  useLoaderData,
  useNavigate,
  useRouteError,
} from "react-router";
import { useTranslation } from "react-i18next";
import {
  ArrowLeft,
  Download,
  Lock,
  Pencil,
  Share2,
  ThumbsUp,
} from "lucide-react";
import type { Prisma } from "@prisma/client";
import { cn } from "cn";

import { ErrCollection } from "~/code/user";
import { usePendingAction, useRequireLogin } from "~/components/auth";
import { BlueprintResults } from "~/components/BlueprintList";
import { ErrorView } from "~/components/layout/error-view";
import { notify } from "~/components/layout/notify";
import { markdownViewLinks } from "~/components/MarkdownView/links";
import { StaticMarkdown } from "~/components/MarkdownView/StaticMarkdown";
import { ScopedFilters } from "~/components/ScopedFilters";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Spinner } from "~/components/ui/spinner";
import { UserAvatar } from "~/components/UserAvatar";
import { UserContext } from "~/context-manager";
import prisma from "~/db.server";
import i18next from "~/i18next.server";
import { authenticator } from "~/services/auth.server";
import {
  queryBlueprintPage,
  type BlueprintListResult,
} from "~/services/blueprint.server";
import {
  facetCounts,
  resolveScope,
  type ScopedFacets,
} from "~/services/scope.server";
import { formatCount } from "~/utils/card-summary";
import { errNotFound } from "~/utils/errcode";
import { json } from "~/utils/httputils";
import { getLocale, useLocale } from "~/utils/i18n";
import {
  listWhere,
  parseListQuery,
  toSearch,
  type ListQuery,
  type ListSort,
} from "~/utils/list-query";
import { renderMarkdown } from "~/utils/markdown.server";
import { packageUrl } from "~/utils/storage.server";
import { ossFileUrl } from "~/utils/utils.server";
import {
  buildCollectionDescription,
  buildCollectionJsonLd,
  buildPageMeta,
  normalizeOrigin,
  pickTopItemIds,
  robotsForCollectionDetail,
  toAbsoluteUrl,
} from "~/utils/seo";

export const handle = {
  i18n: ["common", "list", "ui", "filter", "collection"],
};

export const links: LinksFunction = () => {
  return markdownViewLinks();
};

const OBJECT_ID_RE = /^[0-9a-fA-F]{24}$/;

interface CollectionDetailData {
  collection: {
    id: string;
    title: string;
    description: string;
    descriptionHtml: string;
    download_file: string;
    isPublic: boolean;
    updatedAt: string;
    user: {
      id: string;
      username: string;
      avatar: string | null;
    };
  };
  self: boolean;
  likeCount: number;
  isLike: boolean;
  privateExcludedCount: number;
  facets: ScopedFacets;
  listData: BlueprintListResult;
  href: string;
  metaCollection: string;
  seo: {
    origin: string;
    locale: string;
    description: string;
    ogImage: string | null;
    robots: string | null;
  };
}

export async function loader({ request, params }: LoaderFunctionArgs) {
  const id = params["id"];
  if (!id || !OBJECT_ID_RE.test(id)) {
    throw await errNotFound(request, ErrCollection.NotFound);
  }

  const user = await authenticator.isAuthenticated(request);
  const url = new URL(request.url);
  const query = parseListQuery(url.searchParams, "collection");

  const [scope, col, likeCount, likedRow, tCol] = await Promise.all([
    resolveScope({ kind: "collection", id, root: query.root }, user),
    prisma.collection.findUnique({
      where: { id },
      select: {
        id: true,
        title: true,
        description: true,
        download_file: true,
        public: true,
        updatetime: true,
        user: {
          select: {
            id: true,
            username: true,
            avatar: true,
          },
        },
      },
    }),
    prisma.collection_like.count({
      where: { collection_id: id },
    }),
    user
      ? prisma.collection_like.findUnique({
          where: {
            user_id_collection_id: {
              collection_id: id,
              user_id: user.id,
            },
          },
          select: { id: true },
        })
      : Promise.resolve(null),
    i18next.getFixedT(request, "collection"),
  ]);

  if (!scope || scope.kind !== "collection" || !col) {
    throw await errNotFound(request, ErrCollection.NotFound);
  }

  const where = listWhere(query, {
    extraWhere: scope.blueprintWhere as Record<string, unknown>,
  }) as Prisma.blueprintWhereInput;

  const listData = await queryBlueprintPage({
    where,
    query,
    userId: user?.id ?? null,
  });

  const facets = facetCounts(scope, query);
  const locale = getLocale(request);
  const origin = normalizeOrigin(process.env.APP_DOMAIN, request.url);
  const href = toAbsoluteUrl(origin, `/${locale}/collection/${col.id}`);
  const topItemIds = pickTopItemIds(facets.items, 5);
  const seoDescription = buildCollectionDescription({
    description: col.description,
    blueprintCount: facets.scopeTotal,
    topItemIds,
    locale,
  });
  let firstCoverUrl: string | null = null;
  for (const bp of listData.list) {
    const img = bp.cover_sources.find((s) => s.kind === "image");
    if (img && img.kind === "image") {
      firstCoverUrl = img.url;
      break;
    }
  }

  const rawDescription = col.description || "";
  const descriptionHtml = rawDescription.trim()
    ? renderMarkdown(rawDescription)
    : "";

  const data: CollectionDetailData = {
    collection: {
      id: col.id,
      title: col.title,
      description: rawDescription,
      descriptionHtml,
      download_file: await packageUrl(col.download_file),
      isPublic: col.public === 1,
      updatedAt: col.updatetime.toISOString(),
      user: {
        id: col.user.id,
        username: col.user.username,
        avatar: col.user.avatar ? ossFileUrl(col.user.avatar) : null,
      },
    },
    self: scope.isOwner,
    likeCount,
    isLike: Boolean(likedRow),
    privateExcludedCount: scope.privateExcludedCount,
    facets,
    listData,
    href,
    metaCollection: tCol("meta_collection"),
    seo: {
      origin,
      locale,
      description: seoDescription,
      ogImage: firstCoverUrl ? toAbsoluteUrl(origin, firstCoverUrl) : null,
      robots: robotsForCollectionDetail(
        { isPublic: col.public === 1, query },
        locale
      ),
    },
  };

  return json(data);
}

export const meta: MetaFunction = ({ loaderData }) => {
  const data = loaderData as CollectionDetailData | undefined;
  if (!data) {
    return [{ title: "DSP2B" }];
  }
  const title = `${data.collection.title} - ${data.metaCollection} - DSP2B`;
  return buildPageMeta({
    title,
    ogTitle: data.collection.title,
    description: data.seo.description,
    origin: data.seo.origin,
    locale: data.seo.locale,
    pathWithoutLocale: `/collection/${data.collection.id}`,
    page: data.listData.currentPage,
    robots: data.seo.robots,
    ogType: "website",
    ogImage: data.seo.ogImage,
    jsonLd: data.collection.isPublic
      ? buildCollectionJsonLd({
          origin: data.seo.origin,
          locale: data.seo.locale,
          collection: {
            id: data.collection.id,
            title: data.collection.title,
            updatedAt: data.collection.updatedAt,
            user: {
              id: data.collection.user.id,
              username: data.collection.user.username,
            },
          },
          description: data.seo.description,
          image: data.seo.ogImage,
          totalBlueprints: data.facets.scopeTotal,
          items: data.listData.list.map((bp) => ({
            id: bp.id,
            title: bp.title,
          })),
          startPosition:
            (data.listData.currentPage - 1) * data.listData.pageSize + 1,
        })
      : [],
  });
};

function formatDate(iso: string, locale: string): string {
  try {
    return new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(
      new Date(iso)
    );
  } catch {
    return iso.slice(0, 10);
  }
}

export default function CollectionDetail() {
  const data = useLoaderData<CollectionDetailData>();
  const { t } = useTranslation("collection");
  const locale = useLocale();
  const navigate = useNavigate();
  const { user } = useContext(UserContext);
  const requireLogin = useRequireLogin();

  const col = data.collection;

  // 记住切到产量排序之前的排序，再次点击同一产物取消时恢复
  const [prevSort, setPrevSort] = useState<ListSort | null>(
    data.listData.query.sort === "product_sort"
      ? null
      : data.listData.query.sort
  );
  if (
    data.listData.query.sort !== "product_sort" &&
    data.listData.query.sort !== prevSort
  ) {
    setPrevSort(data.listData.query.sort);
  }

  // 点赞状态：串行发送最终目标值，避免连续点击乱序
  const [isLike, setIsLike] = useState(data.isLike);
  const [likeCount, setLikeCount] = useState(data.likeCount);
  const [prevLikeKey, setPrevLikeKey] = useState(
    `${col.id}:${data.isLike}:${data.likeCount}`
  );
  const likeKey = `${col.id}:${data.isLike}:${data.likeCount}`;
  if (prevLikeKey !== likeKey) {
    setPrevLikeKey(likeKey);
    setIsLike(data.isLike);
    setLikeCount(data.likeCount);
  }
  const confirmedLikeRef = useRef(data.isLike);
  const desiredLikeRef = useRef(data.isLike);
  const baseLikeCountRef = useRef(data.likeCount - (data.isLike ? 1 : 0));
  const likeFlushingRef = useRef(false);

  useEffect(() => {
    confirmedLikeRef.current = data.isLike;
    desiredLikeRef.current = data.isLike;
    baseLikeCountRef.current = data.likeCount - (data.isLike ? 1 : 0);
  }, [col.id, data.isLike, data.likeCount]);

  const flushLikeQueue = useCallback(async () => {
    if (likeFlushingRef.current) return;
    likeFlushingRef.current = true;
    try {
      while (desiredLikeRef.current !== confirmedLikeRef.current) {
        const target = desiredLikeRef.current;
        try {
          const resp = await fetch(
            `/web-api/collection/${encodeURIComponent(col.id)}`,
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
  }, [col.id, t]);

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
        { kind: "collection_like", payload: { collectionId: col.id } },
        { preset: "like" }
      );
      return;
    }
    applyLikeTarget(!desiredLikeRef.current);
  };

  // 登录后继续点赞：若该账号已经点过赞，保持已赞状态不被取消
  usePendingAction<{ collectionId?: string }>("collection_like", (payload) => {
    if (payload?.collectionId !== col.id) return;
    if (!confirmedLikeRef.current) {
      applyLikeTarget(true);
    }
  });

  const handleShare = () => {
    const shareUrl =
      data.href.startsWith("http")
        ? data.href
        : typeof window !== "undefined"
          ? window.location.href
          : data.href;
    const text = `${col.title}\n${shareUrl}`;
    const copyAsync = async () => {
      if (
        typeof navigator !== "undefined" &&
        navigator.clipboard &&
        typeof navigator.clipboard.writeText === "function"
      ) {
        try {
          await navigator.clipboard.writeText(text);
          return true;
        } catch {
          // 回退到 copy-to-clipboard
        }
      }
      const { default: copyFallback } = await import("copy-to-clipboard");
      return Boolean(copyFallback(text));
    };
    void copyAsync().then((ok) => {
      if (ok) {
        notify.success(t("share_copied"));
      } else {
        notify.error(t("share_copy_failed"));
      }
    });
  };

  const handleQueryChange = (
    next: ListQuery,
    options?: { replace?: boolean }
  ) => {
    navigate(
      { search: toSearch(next, "collection") },
      options?.replace ? { replace: true } : undefined
    );
  };

  const totalCountLabel =
    data.facets.scopeTotal === 1
      ? t("blueprint_count_one")
      : t("blueprint_count", {
          count: formatCount(data.facets.scopeTotal, locale),
        });

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link
          to={`/${locale}/collection`}
          className="inline-flex min-h-9 items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring max-md:min-h-11"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          <span>{t("back_to_collections")}</span>
        </Link>

        <header className="mt-3 grid grid-cols-1 items-start gap-5 md:grid-cols-[minmax(0,1fr)_320px] md:gap-8">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="break-words text-2xl font-semibold tracking-tight text-foreground md:text-[27px] md:leading-snug">
                {col.title}
              </h1>
              {!col.isPublic && (
                <Badge variant="secondary" className="gap-1">
                  <Lock className="size-3" aria-hidden="true" />
                  <span>{t("private_badge")}</span>
                </Badge>
              )}
            </div>

            {col.descriptionHtml && (
              <div className="mt-3 text-sm text-foreground">
                <StaticMarkdown id="description" html={col.descriptionHtml} />
              </div>
            )}

            <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-muted-foreground">
              <Link
                to={`/${locale}/user/${col.user.id}`}
                className="inline-flex min-h-9 items-center gap-2 font-medium text-foreground hover:underline focus-visible:outline-2 focus-visible:outline-ring max-md:min-h-11"
              >
                <UserAvatar
                  id={col.user.id}
                  src={col.user.avatar}
                  size={28}
                />
                <span>{col.user.username}</span>
              </Link>
              <span className="font-[family-name:var(--font-num)] tabular-nums">
                {totalCountLabel}
              </span>
              <span>
                {t("updated_at", { date: formatDate(col.updatedAt, locale) })}
              </span>
            </div>
          </div>

          <div className="flex flex-col gap-2.5">
            <div>
              {col.download_file ? (
                <Button
                  nativeButton={false}
                  size="lg"
                  className="min-h-11 w-full gap-2"
                  render={<a href={col.download_file} download />}
                >
                  <Download className="size-4" aria-hidden="true" />
                  <span>{t("download_all")}</span>
                </Button>
              ) : (
                <Button
                  type="button"
                  size="lg"
                  disabled
                  className="min-h-11 w-full gap-2"
                >
                  <Spinner className="size-4" aria-hidden="true" />
                  <span>{t("download_preparing")}</span>
                </Button>
              )}

              {data.self && data.privateExcludedCount > 0 && (
                <p
                  data-slot="private-excluded-note"
                  className="mt-1.5 text-xs text-muted-foreground"
                >
                  {t("download_excludes_private", {
                    count: formatCount(data.privateExcludedCount, locale),
                  })}
                </p>
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                aria-pressed={isLike}
                aria-label={isLike ? t("liked") : t("like")}
                onClick={handleLikeClick}
                className={cn(
                  "min-h-11 flex-1 gap-1.5 md:min-h-9",
                  isLike &&
                    "border-primary bg-secondary text-secondary-foreground hover:bg-secondary/80"
                )}
              >
                <ThumbsUp
                  className={cn("size-4", isLike && "fill-current")}
                  aria-hidden="true"
                />
                <span className="font-[family-name:var(--font-num)] tabular-nums">
                  {formatCount(likeCount, locale)}
                </span>
              </Button>

              <Button
                type="button"
                variant="outline"
                onClick={handleShare}
                className="min-h-11 flex-1 gap-1.5 md:min-h-9"
              >
                <Share2 className="size-4" aria-hidden="true" />
                <span>{t("share")}</span>
              </Button>

              {data.self && (
                <Button
                  variant="outline"
                  nativeButton={false}
                  className="min-h-11 flex-1 gap-1.5 md:min-h-9"
                  render={
                    <Link to={`/${locale}/create/collection/${col.id}`} />
                  }
                >
                  <Pencil className="size-4" aria-hidden="true" />
                  <span>{t("edit")}</span>
                </Button>
              )}
            </div>
          </div>
        </header>
      </div>

      <ScopedFilters
        scope="collection"
        query={data.listData.query}
        facets={data.facets}
        currentTitle={col.title}
        prevSort={prevSort}
        onChange={handleQueryChange}
        renderResults={({ filterButton }) => (
          <BlueprintResults
            data={data.listData}
            scope="collection"
            filterButton={filterButton}
          />
        )}
      />
    </div>
  );
}

export function ErrorBoundary() {
  const error = useRouteError();
  const locale = useLocale();
  return <ErrorView error={error} locale={locale} />;
}
