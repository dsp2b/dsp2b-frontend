import type { Prisma, collection } from "@prisma/client";
import { authenticator } from "./auth.server";
import type { UserAuth } from "./user.server.ts";
import { errBadRequest } from "~/utils/errcode";
import { ErrUser } from "~/code/user";
import prisma from "~/db.server";
import { success } from "~/utils/httputils";
import { buildCollectionTree } from "~/utils/collection-tree";
import {
  buildVisibleTree,
  scopeIds,
  type RawCollectionNode,
} from "~/utils/collection-scope";
import { coverSources, type CoverSource } from "~/utils/cover";
import { markdownToPlainText } from "~/utils/plain-text";
import { layoutUrls } from "~/utils/storage.server";
import { ossFileUrl, thumbnailUrl } from "~/utils/utils.server";

const OBJECT_ID_RE = /^[0-9a-fA-F]{24}$/;
// 卡片一行 1 到 3 张，24 能被它们整除，最后一行不留空位
export const COLLECTION_PAGE_SIZE = 24;

export type CollectionListSort = "like" | "latest";
export type CollectionListView = "all" | "root";

export interface CollectionCoverPreview {
  id: string;
  title: string;
  sources: CoverSource[];
}

export interface CollectionListItem {
  id: string;
  title: string;
  summary: string;
  isPublic: boolean;
  createtime: string;
  updatetime: string;
  blueprint_count: number;
  like_count: number;
  covers: CollectionCoverPreview[];
  user: {
    id: string;
    username: string;
    avatar: string | null;
  };
}

export interface CollectionListResult {
  list: CollectionListItem[];
  total: number;
  pageSize: number;
  currentPage: number;
  totalPages: number;
  sort: CollectionListSort;
  keyword: string;
  view: CollectionListView;
}

type RawBlueprintMetaDoc = {
  _id?: string | { $oid?: string };
  title?: unknown;
  createtime?: unknown;
};

function extractOid(raw: string | { $oid?: string } | undefined): string {
  if (typeof raw === "string") return raw;
  if (raw && typeof raw === "object" && typeof raw.$oid === "string") {
    return raw.$oid;
  }
  return "";
}

function extractDateMs(raw: unknown): number {
  if (raw instanceof Date) return raw.getTime();
  if (typeof raw === "number" && Number.isFinite(raw)) return raw;
  if (typeof raw === "string") {
    const parsed = Date.parse(raw);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  if (raw && typeof raw === "object") {
    const obj = raw as { $date?: unknown };
    if (obj.$date !== undefined) {
      if (typeof obj.$date === "string" || typeof obj.$date === "number") {
        return extractDateMs(obj.$date);
      }
      if (obj.$date && typeof obj.$date === "object") {
        const numLong = (obj.$date as { $numberLong?: string }).$numberLong;
        if (typeof numLong === "string") {
          const n = Number(numLong);
          return Number.isFinite(n) ? n : 0;
        }
      }
    }
  }
  return 0;
}

export async function collectionTree(user: UserAuth) {
  const all = await prisma.collection.findMany({
    where: {
      user_id: user.id,
    },
  });
  return buildCollectionTree(all);
}

export async function collectionLike(
  request: Request,
  collection: collection,
  like: boolean
) {
  const user = await authenticator.isAuthenticated(request);
  if (!user) {
    return errBadRequest(request, ErrUser.UserNotLogin);
  }
  if (like) {
    try {
      await prisma.collection_like.upsert({
        where: {
          user_id_collection_id: {
            user_id: user.id,
            collection_id: collection.id,
          },
        },
        create: {
          user_id: user.id,
          collection_id: collection.id,
        },
        update: {},
      });
    } catch (e: any) {
      // 并发重复点赞命中唯一索引时忽略，保持已点赞状态
      if (e?.code !== "P2002") {
        throw e;
      }
    }
  } else {
    await prisma.collection_like.deleteMany({
      where: {
        user_id: user.id,
        collection_id: collection.id,
      },
    });
  }
  return success();
}

export async function collectionList(
  request: Request,
  options?: {
    user_id: string;
  }
): Promise<CollectionListResult> {
  const url = new URL(request.url);
  const rawPage = Number.parseInt(url.searchParams.get("page") || "1", 10);
  const page = Number.isFinite(rawPage) && rawPage > 0 ? rawPage : 1;
  const user_id = (options?.user_id || url.searchParams.get("user") || "").trim();
  const sort: CollectionListSort =
    url.searchParams.get("sort") === "latest" ? "latest" : "like";
  const keyword = (url.searchParams.get("keyword") || "").trim();
  const blueprint = (url.searchParams.get("blueprint") || "").trim();
  const view: CollectionListView =
    url.searchParams.get("view") === "root" ? "root" : "all";

  const emptyResult: CollectionListResult = {
    list: [],
    total: 0,
    pageSize: COLLECTION_PAGE_SIZE,
    currentPage: page,
    totalPages: 1,
    sort,
    keyword,
    view,
  };

  if (user_id && !OBJECT_ID_RE.test(user_id)) {
    return emptyResult;
  }
  if (blueprint && !OBJECT_ID_RE.test(blueprint)) {
    return emptyResult;
  }

  const user = await authenticator.isAuthenticated(request);
  const where: Prisma.collectionWhereInput = { public: 1 };
  if (user_id) {
    if (user_id === user?.id) {
      delete where.public;
    }
    where.user_id = user_id;
  }
  if (keyword) {
    // contains + insensitive 在 MongoDB 里按正则执行，先转义，否则“(”会报错、“.*”会匹配全部
    where.title = {
      contains: keyword.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&"),
      mode: "insensitive",
    };
  }
  if (blueprint) {
    where.blueprint_collection = {
      some: {
        blueprint_id: blueprint,
      },
    };
  }
  if (view === "root") {
    where.OR = [
      { parent_id: { equals: null } },
      { parent_id: { isSet: false } },
    ];
  }

  const orderBy: Prisma.collectionOrderByWithRelationInput[] =
    sort === "like"
      ? [{ collection_like: { _count: "desc" } }, { createtime: "desc" }, { id: "desc" }]
      : [{ createtime: "desc" }, { id: "desc" }];

  const total = await prisma.collection.count({ where });
  const totalPages = Math.max(1, Math.ceil(total / COLLECTION_PAGE_SIZE));
  const skip = (page - 1) * COLLECTION_PAGE_SIZE;

  if (total === 0 || skip >= total) {
    return {
      ...emptyResult,
      total,
      totalPages,
    };
  }

  const rows = await prisma.collection.findMany({
    where,
    skip,
    take: COLLECTION_PAGE_SIZE,
    select: {
      id: true,
      user_id: true,
      title: true,
      description: true,
      public: true,
      createtime: true,
      updatetime: true,
      user: {
        select: {
          id: true,
          username: true,
          avatar: true,
        },
      },
    },
    orderBy,
  });

  const listIds = rows.map((r) => r.id);
  const ownerIds = Array.from(new Set(rows.map((r) => r.user_id)));

  // 批量查出本页涉及作者的全部蓝图集与本页点赞数，避免逐条查询
  const [ownerCols, likeGroups] = await Promise.all([
    ownerIds.length > 0
      ? prisma.collection.findMany({
          where: { user_id: { in: ownerIds } },
          select: {
            id: true,
            user_id: true,
            title: true,
            parent_id: true,
            public: true,
          },
        })
      : Promise.resolve([]),
    listIds.length > 0
      ? prisma.collection_like.groupBy({
          by: ["collection_id"],
          where: { collection_id: { in: listIds } },
          _count: { _all: true },
        })
      : Promise.resolve([]),
  ]);

  const ownerColsByUser = new Map<string, RawCollectionNode[]>();
  for (const c of ownerCols) {
    let bucket = ownerColsByUser.get(c.user_id);
    if (!bucket) {
      bucket = [];
      ownerColsByUser.set(c.user_id, bucket);
    }
    bucket.push({
      id: c.id,
      title: c.title,
      parent_id: c.parent_id,
      public: c.public,
    });
  }

  const likeCountMap = new Map(
    likeGroups.map((g) => [g.collection_id, g._count._all])
  );

  // 复用任务 16 的可见树与范围算法计算每个蓝图集可见的下级集合
  const colScopeIds = new Map<string, string[]>();
  const allScopeColIdsSet = new Set<string>();
  for (const col of rows) {
    const isOwner = Boolean(user && user.id === col.user_id);
    const tree = buildVisibleTree(ownerColsByUser.get(col.user_id) ?? [], {
      isOwner,
      focusId: col.id,
    });
    const ids = scopeIds(tree, col.id);
    colScopeIds.set(col.id, ids);
    for (const id of ids) {
      allScopeColIdsSet.add(id);
    }
  }

  const allScopeColIds = Array.from(allScopeColIdsSet);
  const links =
    allScopeColIds.length > 0
      ? await prisma.blueprint_collection.findMany({
          where: { collection_id: { in: allScopeColIds } },
          select: { collection_id: true, blueprint_id: true },
        })
      : [];

  const colToBpIds = new Map<string, Set<string>>();
  const allUniqueBpIdsSet = new Set<string>();
  for (const link of links) {
    let set = colToBpIds.get(link.collection_id);
    if (!set) {
      set = new Set<string>();
      colToBpIds.set(link.collection_id, set);
    }
    set.add(link.blueprint_id);
    allUniqueBpIdsSet.add(link.blueprint_id);
  }

  // 一次轻量投影查询确认蓝图存在并拿到标题与创建时间，按详情页同款顺序（title 升序、createtime 降序）选前 3 张
  const allUniqueBpIds = Array.from(allUniqueBpIdsSet);
  const bpMetaMap = new Map<string, { title: string; createtimeMs: number }>();
  if (allUniqueBpIds.length > 0) {
    const rawMeta = await prisma.blueprint.findRaw({
      filter: { _id: { $in: allUniqueBpIds.map((id) => ({ $oid: id })) } },
      options: {
        projection: { _id: 1, title: 1, createtime: 1 },
      },
    });
    if (Array.isArray(rawMeta)) {
      for (const doc of rawMeta as RawBlueprintMetaDoc[]) {
        const id = extractOid(doc._id);
        if (!id) continue;
        bpMetaMap.set(id, {
          title: typeof doc.title === "string" ? doc.title : "",
          createtimeMs: extractDateMs(doc.createtime),
        });
      }
    }
  }

  const colCountMap = new Map<string, number>();
  const colTop3IdsMap = new Map<string, string[]>();
  const neededCoverBpIdsSet = new Set<string>();

  for (const col of rows) {
    const scope = colScopeIds.get(col.id) ?? [];
    const uniqueIds = new Set<string>();
    for (const cid of scope) {
      const bps = colToBpIds.get(cid);
      if (!bps) continue;
      for (const bpId of bps) {
        if (bpMetaMap.has(bpId)) {
          uniqueIds.add(bpId);
        }
      }
    }
    colCountMap.set(col.id, uniqueIds.size);

    const sorted = Array.from(uniqueIds).sort((a, b) => {
      const ma = bpMetaMap.get(a)!;
      const mb = bpMetaMap.get(b)!;
      if (ma.title < mb.title) return -1;
      if (ma.title > mb.title) return 1;
      return mb.createtimeMs - ma.createtimeMs;
    });
    const top3 = sorted.slice(0, 3);
    colTop3IdsMap.set(col.id, top3);
    for (const bpId of top3) {
      neededCoverBpIdsSet.add(bpId);
    }
  }

  const neededCoverBpIds = Array.from(neededCoverBpIdsSet);
  const [coverBpRows, layoutMap] = await Promise.all([
    neededCoverBpIds.length > 0
      ? prisma.blueprint.findMany({
          where: { id: { in: neededCoverBpIds } },
          select: {
            id: true,
            title: true,
            pic_list: true,
            no_layout: true,
            icons: true,
            buildings: true,
          },
        })
      : Promise.resolve([]),
    neededCoverBpIds.length > 0
      ? layoutUrls(neededCoverBpIds)
      : Promise.resolve(new Map<string, string | null>()),
  ]);

  const coverPreviewMap = new Map<string, CollectionCoverPreview>();
  for (const bp of coverBpRows) {
    const pics = (bp.pic_list || []).map((p) => thumbnailUrl(p)).filter(Boolean);
    coverPreviewMap.set(bp.id, {
      id: bp.id,
      title: bp.title,
      sources: coverSources({
        pics,
        layoutUrl: layoutMap.get(bp.id) ?? null,
        noLayout: bp.no_layout ?? false,
        icons: bp.icons,
        buildings: bp.buildings,
      }),
    });
  }

  const list: CollectionListItem[] = rows.map((col) => {
    const top3 = colTop3IdsMap.get(col.id) ?? [];
    const covers = top3
      .map((bpId) => coverPreviewMap.get(bpId))
      .filter((c): c is CollectionCoverPreview => Boolean(c));

    return {
      id: col.id,
      title: col.title,
      summary: markdownToPlainText(col.description),
      isPublic: col.public === 1,
      createtime: col.createtime.toISOString(),
      updatetime: col.updatetime.toISOString(),
      blueprint_count: colCountMap.get(col.id) ?? 0,
      like_count: likeCountMap.get(col.id) ?? 0,
      covers,
      user: {
        id: col.user.id,
        username: col.user.username,
        avatar: col.user.avatar ? ossFileUrl(col.user.avatar) : null,
      },
    };
  });

  return {
    list,
    total,
    pageSize: COLLECTION_PAGE_SIZE,
    currentPage: page,
    totalPages,
    sort,
    keyword,
    view,
  };
}
