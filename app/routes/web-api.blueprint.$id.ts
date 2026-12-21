import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { ErrBuleprint, ErrCollection, ErrUser } from "~/code/user";
import prisma from "~/db.server";
import { authenticator } from "~/services/auth.server";
import { deleteBlueprint, postLike } from "~/services/blueprint.server";
import { isValidBlueprintId } from "~/utils/cors";
import {
  buildCollectionTree,
  flattenTree,
  searchCollections,
} from "~/utils/collection-tree";
import { checkSameOrigin } from "~/utils/csrf.server";
import {
  errBadRequest,
  errInternalServer,
  errNotFound,
} from "~/utils/errcode";
import { json, success } from "~/utils/httputils";
import { jsonData, notifyCollectionUpdate } from "~/utils/utils.server";
import i18next from "~/i18next.server";
import { validateReplaceBody } from "~/utils/replace";

const MAX_BLUEPRINTS_PER_COLLECTION = 100;

class CollectionFullError extends Error {}
class CollectionMissingError extends Error {}

/**
 * 一次保存全部勾选变化；任何一个蓝图集超过上限就全部不生效并返回 "full"。
 * 库里没有唯一索引，所以先占住蓝图集这条记录：同时收藏到同一个蓝图集的请求会写冲突（P2034）并重跑，
 * 不会插入重复行，也不会一起越过上限。
 */
async function saveCollect(
  blueprintId: string,
  addIds: string[],
  removeIds: string[]
): Promise<"ok" | "full" | "missing"> {
  for (let attempt = 1; ; attempt++) {
    try {
      await prisma.$transaction(async (tx) => {
        for (const cid of addIds) {
          // 先改成别的值再改回去：写入相同的值不算修改，占不住这条记录
          const col = await tx.collection.findUnique({
            where: { id: cid },
            select: { updatetime: true },
          });
          if (!col) {
            throw new CollectionMissingError();
          }
          for (const value of [new Date(0), col.updatetime]) {
            await tx.collection.update({
              where: { id: cid },
              data: { updatetime: value },
              select: { id: true },
            });
          }
          const existing = await tx.blueprint_collection.findFirst({
            where: { blueprint_id: blueprintId, collection_id: cid },
            select: { id: true },
          });
          if (existing) continue;
          const count = await tx.blueprint_collection.count({
            where: { collection_id: cid },
          });
          if (count >= MAX_BLUEPRINTS_PER_COLLECTION) {
            throw new CollectionFullError();
          }
          await tx.blueprint_collection.create({
            data: { blueprint_id: blueprintId, collection_id: cid },
          });
        }
        if (removeIds.length > 0) {
          await tx.blueprint_collection.deleteMany({
            where: {
              blueprint_id: blueprintId,
              collection_id: { in: removeIds },
            },
          });
        }
      });
      return "ok";
    } catch (err) {
      if (err instanceof CollectionFullError) return "full";
      if (err instanceof CollectionMissingError) return "missing";
      if ((err as { code?: unknown } | null)?.code !== "P2034" || attempt >= 10) {
        throw err;
      }
      // 加随机量错开，否则几个请求会一起重跑、一起再冲突
      await new Promise((resolve) =>
        setTimeout(resolve, attempt * 20 * (0.5 + Math.random()))
      );
    }
  }
}

export async function loader({ request, params }: LoaderFunctionArgs) {
  const id = params["id"];
  if (!isValidBlueprintId(id)) {
    return errNotFound(request, ErrBuleprint.NotFound);
  }
  const url = new URL(request.url);
  const act = url.searchParams.get("action");

  const blueprint = await prisma.blueprint.findUnique({
    where: { id },
    select: {
      id: true,
      blueprint: act === "copy",
    },
  });
  if (!blueprint) {
    return errNotFound(request, ErrBuleprint.NotFound);
  }

  if (act === "collect") {
    const user = await authenticator.isAuthenticated(request);
    if (!user) {
      return errBadRequest(request, ErrUser.UserNotLogin);
    }
    const keyword = url.searchParams.get("keyword") || "";
    const [allCollections, links] = await Promise.all([
      prisma.collection.findMany({
        where: { user_id: user.id },
        orderBy: { createtime: "desc" },
      }),
      prisma.blueprint_collection.findMany({
        where: {
          blueprint_id: blueprint.id,
          collection: { user_id: user.id },
        },
        select: { collection_id: true },
      }),
    ]);

    const checkedSet = new Set(links.map((l) => l.collection_id));
    const flat = flattenTree(buildCollectionTree(allCollections));
    const filtered = keyword ? searchCollections(flat, keyword) : flat;

    return json({
      collection: filtered.map((item) => ({
        id: item.id,
        title: item.title,
        path: item.path,
        checked: checkedSet.has(item.id),
      })),
    });
  }

  if (act === "copy") {
    await prisma.blueprint.update({
      where: { id: blueprint.id },
      data: {
        copy_count: {
          increment: 1,
        },
      },
    });
    // 兼容已打开的旧页面（读取 data.blueprint.blueprint），但仅返回蓝图代码
    return json({ blueprint: { blueprint: blueprint.blueprint } });
  }

  return errBadRequest(request, -1);
}

export async function action({ request, params }: ActionFunctionArgs) {
  const csrfError = checkSameOrigin(request);
  if (csrfError) {
    return csrfError;
  }
  const id = params["id"];
  if (!isValidBlueprintId(id)) {
    return errNotFound(request, ErrBuleprint.NotFound);
  }

  try {
    if (request.method === "DELETE") {
      const user = await authenticator.isAuthenticated(request);
      if (!user) {
        return errBadRequest(request, ErrUser.UserNotLogin);
      }
      const blueprint = await prisma.blueprint.findUnique({
        where: { id },
      });
      if (!blueprint || blueprint.user_id != user.id) {
        return errNotFound(request, ErrBuleprint.NotFound);
      }
      const collectionIds = await deleteBlueprint(blueprint);
      collectionIds.forEach((cid) => {
        notifyCollectionUpdate(cid);
      });
      return success();
    }

    if (request.method === "POST") {
      let data: {
        action?: string;
        like?: boolean;
        checked?: "add" | "remove";
        collection_id?: string;
        add?: unknown;
        remove?: unknown;
      };
      try {
        const raw = await jsonData<unknown>(request);
        if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
          return errBadRequest(request, -1);
        }
        data = raw as typeof data;
      } catch {
        return errBadRequest(request, -1);
      }
      const blueprint = await prisma.blueprint.findUnique({
        where: { id },
      });
      if (!blueprint) {
        return errNotFound(request, ErrBuleprint.NotFound);
      }
      switch (data.action) {
        case "replace": {
          const t = await i18next.getFixedT(request, "replace");
          const validation = validateReplaceBody(data);
          if (!validation.ok) {
            return json(
              { code: 400, msg: t("error_invalid_body") },
              { status: 400 }
            );
          }
          let resp: Response;
          try {
            resp = await fetch(
              process.env.RPC_URL + "/blueprint/" + id + "/replace",
              {
                method: "POST",
                body: JSON.stringify({
                  building: validation.building,
                  recipe: validation.recipe,
                }),
                headers: {
                  "Content-Type": "application/json",
                },
              }
            );
          } catch (e) {
            console.error(e);
            return json(
              { code: 502, msg: t("error_service_unreachable") },
              { status: 502 }
            );
          }
          let body: unknown = null;
          try {
            body = await resp.json();
          } catch {
            body = null;
          }
          const result =
            body && typeof body === "object"
              ? (body as { code?: unknown; data?: unknown })
              : null;
          const payload =
            result?.data && typeof result.data === "object"
              ? (result.data as { blueprint?: unknown })
              : null;
          const code = payload?.blueprint;
          if (
            resp.status !== 200 ||
            result?.code !== 0 ||
            typeof code !== "string" ||
            code.length === 0
          ) {
            return json(
              { code: 502, msg: t("error_service_failed") },
              { status: 502 }
            );
          }
          await prisma.blueprint.update({
            where: { id: blueprint.id },
            data: {
              copy_count: {
                increment: 1,
              },
            },
          });
          return json({
            code: 0,
            msg: "success",
            data: { blueprint: code },
          });
        }
        case "like":
          return postLike(request, blueprint, Boolean(data.like));
        case "collect": {
          const user = await authenticator.isAuthenticated(request);
          if (!user) {
            return errBadRequest(request, ErrUser.UserNotLogin);
          }

          // 支持批量保存（add / remove 数组）以及单个切换（collection_id + checked）
          const addIds = new Set<string>();
          const removeIds = new Set<string>();
          if (data.add !== undefined || data.remove !== undefined) {
            if (
              (data.add !== undefined && !Array.isArray(data.add)) ||
              (data.remove !== undefined && !Array.isArray(data.remove))
            ) {
              return errBadRequest(request, -1);
            }
            for (const cid of (data.add as unknown[]) ?? []) {
              if (typeof cid === "string") addIds.add(cid);
            }
            for (const cid of (data.remove as unknown[]) ?? []) {
              if (typeof cid === "string") {
                removeIds.add(cid);
                addIds.delete(cid);
              }
            }
          } else if (data.collection_id) {
            if (data.checked === "add") {
              addIds.add(data.collection_id);
            } else if (data.checked === "remove") {
              removeIds.add(data.collection_id);
            } else {
              return errBadRequest(request, -1);
            }
          } else {
            return errBadRequest(request, ErrCollection.NotFound);
          }

          const allTargetIds = Array.from(new Set([...addIds, ...removeIds]));
          if (allTargetIds.length === 0) {
            return success();
          }
          if (allTargetIds.some((cid) => !isValidBlueprintId(cid))) {
            return errBadRequest(request, ErrCollection.NotFound);
          }

          const ownedCollections = await prisma.collection.findMany({
            where: {
              id: { in: allTargetIds },
              user_id: user.id,
            },
            select: { id: true },
          });
          if (ownedCollections.length !== allTargetIds.length) {
            return errBadRequest(request, ErrCollection.NotFound);
          }

          const saveStatus = await saveCollect(
            blueprint.id,
            Array.from(addIds),
            Array.from(removeIds)
          );
          if (saveStatus === "full") {
            return errBadRequest(request, ErrBuleprint.CollectionCountLimit);
          }
          if (saveStatus === "missing") {
            return errBadRequest(request, ErrCollection.NotFound);
          }

          for (const cid of allTargetIds) {
            notifyCollectionUpdate(cid, blueprint.id);
          }
          return success();
        }
        case "copy":
          await prisma.blueprint.update({
            where: { id: blueprint.id },
            data: {
              copy_count: {
                increment: 1,
              },
            },
          });
          return success();
      }
    }

    return errBadRequest(request, -1);
  } catch (e) {
    console.error(e);
    return errInternalServer(request, -2);
  }
}
