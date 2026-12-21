import { errBadRequest } from "~/utils/errcode";
import { APIDataResponse } from "./api";
import { authenticator } from "./auth.server";
import itemProtoSet from "./itemProtoSet.json";
import techProtoSet from "./techProtoSet.json";
import signalProtoSet from "./signalProtoSet.json";
import recipeProtoSet from "./recipeProtoSet.json";
import { ErrUser } from "~/code/user";
import prisma from "~/db.server";
import { Prisma, blueprint } from "@prisma/client";
import { ossFileUrl } from "~/utils/utils.server";
import { success } from "~/utils/httputils";
import type { TagDef } from "~/utils/blueprint-tag";
import { resolveTagDefs } from "./tag.server";
import {
  OUTPUT_PRODUCT_WHERE,
  type ListPurpose,
  type ListQuery,
  type ListScope,
  listWhere,
  parseListQuery,
} from "~/utils/list-query";
import { coverSources, type CoverSource } from "~/utils/cover";
import { enqueueCover, hashBlueprintCode, removeCover } from "~/utils/cover-queue";
import { layoutUrls } from "~/utils/storage.server";
import { pickMainBuildingFromList } from "~/utils/card-summary";

export const PAGE_SIZE = 40;
export { OUTPUT_PRODUCT_WHERE, enqueueCover, hashBlueprintCode, removeCover };

export type IconInfo = {
  ItemID: number;
  Name: string;
  IconPath: string;
};

export interface Icons {
  Layout: number;
  Icon0?: IconInfo;
  Icon1?: IconInfo;
  Icon2?: IconInfo;
  Icon3?: IconInfo;
  Icon4?: IconInfo;
  Icon5?: IconInfo;
}

export type BlueprintHeader = {
  Layout: number;
  Icon0: number;
  Icon1: number;
  Icon2: number;
  Icon3: number;
  Icon4: number;
  Icon5: number;
  ShortDesc: string;
  Desc: string;
  GameVersion: string;
};

export type ParseBlueprint = {
  blueprint: BlueprintHeader;
  buildings: Building[];
  products: Product[];
  // 堆叠特征（Go 解析接口算的），仙术识别用；老版本接口不返回
  stack?: {
    per_item?: Record<string, number>;
    belt_same_yaw_max?: number;
  } | null;
};

export type ParseBlueprintResponse = APIDataResponse<ParseBlueprint>;

export interface Building {
  item_id: number;
  name: string;
  icon_path: string;
  count: number;
  // 该建筑类型上跑过的配方 id（去重）。老数据没有这个字段（解析接口以前不返回），黑盒识别时会视为「无配方」
  recipe_ids?: number[];
}

export interface Collection {
  id: string;
  name: string;
}

export interface Product {
  item_id: number;
  name: string;
  icon_path: string;
  count: number;
  can_build?: boolean;
  role?: string | null;
  rate?: number | null;
}

export type GetRecipePanel = {
  thing_panel: RecipePanelItem[][];
  building_panel: RecipePanelItem[][];
};

export type GetRecipePanelResponse = APIDataResponse<GetRecipePanel>;

export interface RecipePanelItem {
  item_id: number;
  name: string;
  icon_path: string;
  upgrades?: number[];
}

export interface BlueprintCardProduct {
  item_id: number;
  count: number;
  role?: string | null;
  rate?: number | null;
}

export interface BlueprintCardData {
  id: string;
  title: string;
  purpose: ListPurpose | null;
  tag: string[];
  tag_defs: TagDef[];
  copy_count: number;
  like_count: number;
  collection_count: number;
  liked: boolean;
  user: {
    id: string;
    username: string;
    avatar: string | null;
  };
  cover_sources: CoverSource[];
  products: BlueprintCardProduct[];
  icon_ids: number[];
  main_building: { item_id: number; count: number } | null;
  building_count: number;
  area_width: number | null;
  area_height: number | null;
  area_count: number | null;
  tags_id: number[];
}

export interface BlueprintListResult {
  list: BlueprintCardData[];
  total: number;
  pageSize: number;
  currentPage: number;
  totalPages: number;
  query: ListQuery;
  sort: ListQuery["sort"];
  keyword: string;
  view: ListQuery["view"];
  selectedTags: TagDef[];
}

export async function parseBlueprint(blueprintCode: string) {
  return fetch(process.env.RPC_URL! + "/blueprint/parse", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      blueprint: blueprintCode,
    }),
  });
}

export const iconMap = new Map<number, IconInfo>();

itemProtoSet.DataArray.forEach((val) => {
  if (val.Proto.IconPath == "") {
    return;
  }
  iconMap.set(val.ID, {
    ItemID: val.ID,
    Name: val.Name,
    IconPath: val.Proto.IconPath,
  });
});

signalProtoSet.DataArray.forEach((val) => {
  if (val.Proto.IconPath == "") {
    return;
  }
  iconMap.set(val.ID, {
    ItemID: val.ID,
    Name: val.Name,
    IconPath: val.Proto.IconPath,
  });
});

techProtoSet.DataArray.forEach((val) => {
  if (val.Proto.IconPath == "") {
    return;
  }
  iconMap.set(val.ID + 40000, {
    ItemID: val.ID,
    Name: val.Name,
    IconPath: val.Proto.IconPath,
  });
});

recipeProtoSet.DataArray.forEach((val) => {
  if (val.Proto.IconPath == "") {
    return;
  }
  iconMap.set(val.ID + 20000, {
    ItemID: val.ID,
    Name: val.Name,
    IconPath: val.Proto.IconPath,
  });
  iconMap.set(val.ID, {
    ItemID: val.ID,
    Name: val.Name,
    IconPath: val.Proto.IconPath,
  });
});

export async function postLike(
  request: Request,
  bp: blueprint,
  like: boolean
) {
  const user = await authenticator.isAuthenticated(request);
  if (!user) {
    return errBadRequest(request, ErrUser.UserNotLogin);
  }
  if (like) {
    const existing = await prisma.blueprint_like.findFirst({
      where: {
        user_id: user.id,
        blueprint_id: bp.id,
      },
      select: { id: true },
    });
    if (!existing) {
      try {
        await prisma.blueprint_like.create({
          data: {
            user_id: user.id,
            blueprint_id: bp.id,
          },
        });
      } catch (e: unknown) {
        // 并发重复点赞命中唯一键冲突时幂等成功
        if ((e as { code?: string } | null)?.code !== "P2002") {
          throw e;
        }
      }
    }
  } else {
    // 取消点赞用 deleteMany，不存在也不报错（重复取消幂等成功）
    await prisma.blueprint_like.deleteMany({
      where: {
        user_id: user.id,
        blueprint_id: bp.id,
      },
    });
  }
  return success();
}

export function blueprintTags(tagIds: number[]) {
  return tagIds.map((val) => {
    const info = iconMap.get(val);
    return {
      item_id: val,
      name: info?.Name ?? "",
      icon_path: info?.IconPath ?? "",
    };
  });
}

export function blueprintPicList(pics: string[]): string[] {
  return pics.map((val) => ossFileUrl(val));
}

export function normalizeBuildings(buildings: Building[]): Building[] {
  return buildings.map((val) => {
    const info = iconMap.get(val.item_id);
    return info ? { ...val, icon_path: info.IconPath } : val;
  });
}

export function blueprintBuildings(buildingsJson: string): Building[] {
  return normalizeBuildings(JSON.parse(buildingsJson) as Building[]);
}

export async function blueprintProducts(bp: blueprint): Promise<Product[]> {
  const list = await prisma.blueprint_product.findMany({
    where: {
      blueprint_id: bp.id,
    },
  });
  return list.map((val) => {
    const info = iconMap.get(val.item_id);
    return {
      item_id: val.item_id,
      name: info?.Name ?? "",
      icon_path: info?.IconPath ?? "",
      count: val.count,
      role: val.role,
      rate: val.rate,
    };
  });
}

function parseBuildingsSafe(raw: string | null | undefined): Building[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function extractIconIds(raw: string | null | undefined): number[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object") return [];
    const ids: number[] = [];
    for (const slot of ["Icon0", "Icon1", "Icon2", "Icon3", "Icon4", "Icon5"]) {
      const val = parsed[slot] as Record<string, unknown> | number | undefined;
      const id =
        typeof val === "number"
          ? val
          : val && typeof val === "object"
            ? (val.ItemID as number | undefined)
            : undefined;
      if (typeof id === "number" && Number.isInteger(id) && id > 0 && !ids.includes(id)) {
        ids.push(id);
      }
    }
    return ids;
  } catch {
    return [];
  }
}

const CARD_SELECT = {
  id: true,
  title: true,
  pic_list: true,
  tags_id: true,
  tag: true,
  copy_count: true,
  icons: true,
  buildings: true,
  purpose: true,
  area_width: true,
  area_height: true,
  area_count: true,
  no_layout: true,
  user: {
    select: {
      id: true,
      username: true,
      avatar: true,
    },
  },
  blueprint_product: {
    select: {
      item_id: true,
      count: true,
      role: true,
      rate: true,
    },
  },
} satisfies Prisma.blueprintSelect;

type SelectedBlueprint = Prisma.blueprintGetPayload<{
  select: typeof CARD_SELECT;
}>;

function orderByForSort(
  sort: ListQuery["sort"]
): Prisma.blueprintOrderByWithRelationInput[] {
  switch (sort) {
    case "like":
      return [{ blueprint_like: { _count: "desc" } }, { createtime: "desc" }];
    case "copy":
      return [{ copy_count: "desc" }, { createtime: "desc" }];
    case "collection":
      return [
        { blueprint_collection: { _count: "desc" } },
        { createtime: "desc" },
      ];
    case "title":
      return [{ title: "asc" }, { createtime: "desc" }];
    case "latest_update":
      return [{ updatetime: "desc" }, { createtime: "desc" }];
    default:
      return [{ createtime: "desc" }];
  }
}

export async function queryBlueprintPage(params: {
  where: Prisma.blueprintWhereInput;
  query: ListQuery;
  userId?: string | null;
  pageSize?: number;
}): Promise<BlueprintListResult> {
  const { where, query, userId = null, pageSize = PAGE_SIZE } = params;
  const skip = (query.page - 1) * pageSize;

  let rawList: SelectedBlueprint[] = [];
  let total = 0;

  if (query.sort === "product_sort" && query.items.length > 0) {
    // 按首个选中物品的有效产出降序排列；原料与中间余量不计入，无法计算排最后，总数与分页严格一致
    const primaryItemId = query.items[0];
    const matching = await prisma.blueprint.findMany({
      where,
      select: { id: true },
      orderBy: [{ createtime: "desc" }, { id: "desc" }],
    });
    total = matching.length;

    if (total > 0 && skip < total) {
      const matchingIds = matching.map((m) => m.id);
      const productRows = await prisma.blueprint_product.findMany({
        where: {
          item_id: primaryItemId,
          blueprint_id: { in: matchingIds },
          ...OUTPUT_PRODUCT_WHERE,
        },
        select: {
          blueprint_id: true,
          role: true,
          rate: true,
          count: true,
        },
      });

      const bestRate = new Map<string, number>();
      for (const row of productRows) {
        let amount: number | null = null;
        if (row.role === "main" || row.role === "byproduct") {
          amount =
            typeof row.rate === "number" && Number.isFinite(row.rate)
              ? row.rate
              : null;
        } else if (row.count > 0) {
          amount =
            typeof row.rate === "number" && Number.isFinite(row.rate)
              ? row.rate
              : row.count;
        }
        if (amount !== null) {
          const prev = bestRate.get(row.blueprint_id);
          if (prev === undefined || amount > prev) {
            bestRate.set(row.blueprint_id, amount);
          }
        }
      }

      const orderIndex = new Map<string, number>();
      matchingIds.forEach((id, idx) => orderIndex.set(id, idx));

      const sortedIds = [...matchingIds].sort((a, b) => {
        const ra = bestRate.get(a);
        const rb = bestRate.get(b);
        const aHas = ra !== undefined;
        const bHas = rb !== undefined;
        if (aHas && bHas && rb !== ra) return rb - ra;
        if (aHas !== bHas) return aHas ? -1 : 1;
        return (orderIndex.get(a) ?? 0) - (orderIndex.get(b) ?? 0);
      });

      const pageIds = sortedIds.slice(skip, skip + pageSize);
      if (pageIds.length > 0) {
        const fetched = await prisma.blueprint.findMany({
          where: { id: { in: pageIds } },
          select: CARD_SELECT,
        });
        const byId = new Map(fetched.map((bp) => [bp.id, bp]));
        rawList = pageIds
          .map((id) => byId.get(id))
          .filter((bp): bp is SelectedBlueprint => Boolean(bp));
      }
    }
  } else {
    total = await prisma.blueprint.count({ where });
    if (total > 0 && skip < total) {
      rawList = await prisma.blueprint.findMany({
        where,
        skip,
        take: pageSize,
        select: CARD_SELECT,
        orderBy: orderByForSort(query.sort),
      });
    }
  }

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const ids = rawList.map((bp) => bp.id);

  const [likeGroups, colGroups, visitorLikes, layoutMap, tagDefList, selectedTags] =
    await Promise.all([
      ids.length > 0
        ? prisma.blueprint_like.groupBy({
            by: ["blueprint_id"],
            where: { blueprint_id: { in: ids } },
            _count: { _all: true },
          })
        : Promise.resolve([]),
      ids.length > 0
        ? prisma.blueprint_collection.groupBy({
            by: ["blueprint_id"],
            where: { blueprint_id: { in: ids } },
            _count: { _all: true },
          })
        : Promise.resolve([]),
      ids.length > 0 && userId
        ? prisma.blueprint_like.findMany({
            where: { user_id: userId, blueprint_id: { in: ids } },
            select: { blueprint_id: true },
          })
        : Promise.resolve([]),
      ids.length > 0 ? layoutUrls(ids) : Promise.resolve(new Map<string, string | null>()),
      ids.length > 0
        ? resolveTagDefs(Array.from(new Set(rawList.flatMap((bp) => bp.tag || []))))
        : Promise.resolve([]),
      query.traits.length > 0 ? resolveTagDefs(query.traits) : Promise.resolve([]),
    ]);

  const likeCountMap = new Map(
    likeGroups.map((g) => [g.blueprint_id, g._count._all])
  );
  const colCountMap = new Map(
    colGroups.map((g) => [g.blueprint_id, g._count._all])
  );
  const likedSet = new Set(visitorLikes.map((l) => l.blueprint_id));
  const tagDefMap = new Map(tagDefList.map((d) => [d.key, d]));

  const list: BlueprintCardData[] = rawList.map((bp) => {
    const parsedBuildings = parseBuildingsSafe(bp.buildings);
    const buildingCount = parsedBuildings.reduce(
      (sum, b) => sum + (typeof b.count === "number" && b.count > 0 ? b.count : 0),
      0
    );
    const mainBuilding = pickMainBuildingFromList(parsedBuildings);
    const pics = (bp.pic_list || []).map((p) => ossFileUrl(p)).filter(Boolean);

    return {
      id: bp.id,
      title: bp.title,
      purpose: (bp.purpose as ListPurpose | null) ?? null,
      tag: bp.tag || [],
      tag_defs: (bp.tag || [])
        .map((k) => tagDefMap.get(k))
        .filter((d): d is TagDef => Boolean(d)),
      copy_count: bp.copy_count,
      like_count: likeCountMap.get(bp.id) ?? 0,
      collection_count: colCountMap.get(bp.id) ?? 0,
      liked: likedSet.has(bp.id),
      user: {
        id: bp.user.id,
        username: bp.user.username,
        avatar: bp.user.avatar ? ossFileUrl(bp.user.avatar) : null,
      },
      cover_sources: coverSources({
        pics,
        layoutUrl: layoutMap.get(bp.id) ?? null,
        noLayout: bp.no_layout ?? false,
        icons: bp.icons,
        buildings: parsedBuildings,
      }),
      products: bp.blueprint_product.map((p) => ({
        item_id: p.item_id,
        count: p.count,
        role: p.role ?? null,
        rate: p.rate ?? null,
      })),
      icon_ids: extractIconIds(bp.icons),
      main_building: mainBuilding,
      building_count: buildingCount,
      area_width: bp.area_width ?? null,
      area_height: bp.area_height ?? null,
      area_count: bp.area_count ?? null,
      tags_id: bp.tags_id || [],
    };
  });

  return {
    list,
    total,
    pageSize,
    currentPage: query.page,
    totalPages,
    query,
    sort: query.sort,
    keyword: query.keyword,
    view: query.view,
    selectedTags,
  };
}

export async function blueprintList(
  request: Request,
  options?: {
    user_id?: string;
    collection?: string;
    defaultSort?: string;
    scope?: ListScope;
    extraWhere?: Prisma.blueprintWhereInput;
  }
): Promise<BlueprintListResult> {
  const url = new URL(request.url);
  const scope: ListScope =
    options?.scope ??
    (options?.collection ? "collection" : options?.user_id ? "user" : "home");

  const query = parseListQuery(url.searchParams, scope);
  const where = listWhere(query, {
    userId: options?.user_id,
    collectionId: options?.collection,
    extraWhere: options?.extraWhere as Record<string, unknown> | undefined,
  }) as Prisma.blueprintWhereInput;

  const visitor = await authenticator.isAuthenticated(request);

  return queryBlueprintPage({
    where,
    query,
    userId: visitor?.id ?? null,
  });
}

export class BlueprintSvc {
  blueprint: blueprint;
  constructor(bp: blueprint) {
    this.blueprint = bp;
  }

  async getColletcion(userId?: string): Promise<Collection[]> {
    const collection = await prisma.collection.findMany({
      where: {
        user_id: userId,
        blueprint_collection: {
          some: {
            blueprint_id: this.blueprint.id,
          },
        },
      },
    });

    return collection.map((val) => ({
      id: val.id,
      name: val.title,
    }));
  }
}

export async function deleteBlueprintInTx(
  tx: Prisma.TransactionClient,
  bp: blueprint
) {
  await tx.blueprint_collection.deleteMany({
    where: {
      blueprint_id: bp.id,
    },
  });
  await tx.blueprint_product.deleteMany({
    where: {
      blueprint_id: bp.id,
    },
  });
  await tx.blueprint_comment.deleteMany({
    where: {
      blueprint_id: bp.id,
    },
  });
  await tx.blueprint_like.deleteMany({
    where: {
      blueprint_id: bp.id,
    },
  });
  await tx.blueprint.delete({
    where: {
      id: bp.id,
    },
  });
}

export async function deleteBlueprint(bp: blueprint): Promise<string[]> {
  const collectionIds = await prisma.$transaction(async (tx) => {
    const collections = await tx.blueprint_collection.findMany({
      where: {
        blueprint_id: bp.id,
      },
      select: {
        collection_id: true,
      },
    });
    await deleteBlueprintInTx(tx, bp);
    return collections.map((val) => val.collection_id);
  });
  // 事务提交成功后再删除布局图与队列任务，避免回滚时误删文件
  await removeCover(bp.id);
  return collectionIds;
}
