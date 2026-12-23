import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { ErrBuleprint, ErrCollection, ErrUser } from "~/code/user";
import prisma from "~/db.server";
import { authenticator } from "~/services/auth.server";
import { deleteBlueprint, postLike } from "~/services/blueprint.server";
import { handleSaveBlueprint } from "~/services/blueprint-save.server";
import { saveCollect } from "~/services/collection-lock.server";
import { MAX_CODE_BYTES } from "~/utils/blueprint-input";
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
  errTooLarge,
} from "~/utils/errcode";
import { json, success } from "~/utils/httputils";
import { notifyCollectionUpdate } from "~/utils/utils.server";
import i18next from "~/i18next.server";
import { readJsonObject } from "~/utils/read-json";
import { validateReplaceBody } from "~/utils/replace";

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
      status: true,
      blueprint: act === "copy",
    },
  });
  if (!blueprint || blueprint.status !== 1) {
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
        where: { user_id: user.id, status: 1 },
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

  if (request.method === "PUT") {
    return handleSaveBlueprint(request, id);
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
      if (!blueprint || blueprint.status !== 1 || blueprint.user_id != user.id) {
        return errNotFound(request, ErrBuleprint.NotFound);
      }
      const collectionIds = await deleteBlueprint(blueprint);
      collectionIds.forEach((cid) => {
        notifyCollectionUpdate(cid);
      });
      return success();
    }

    if (request.method === "POST") {
      const raw = await readJsonObject(request, MAX_CODE_BYTES);
      if (!raw.ok) {
        return raw.reason === "too_large"
          ? errTooLarge(request, ErrBuleprint.BlueprintTooLarge)
          : errBadRequest(request, -1);
      }
      const data = raw.value as {
        action?: string;
        like?: boolean;
        checked?: "add" | "remove";
        collection_id?: string;
        add?: unknown;
        remove?: unknown;
      };
      const blueprint = await prisma.blueprint.findUnique({
        where: { id },
      });
      if (!blueprint || blueprint.status !== 1) {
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
              status: 1,
            },
            select: { id: true },
          });
          if (ownedCollections.length !== allTargetIds.length) {
            return errBadRequest(request, ErrCollection.NotFound);
          }

          const saveStatus = await saveCollect(
            prisma,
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
