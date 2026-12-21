import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { ErrBuleprint, ErrCollection, ErrUser } from "~/code/user";
import prisma from "~/db.server";
import { authenticator } from "~/services/auth.server";
import { deleteBlueprint, postLike, blueprintBuildings } from "~/services/blueprint.server";
import {
  ensureSystemTagRows,
  recountTagUsage,
  resolveTagDefs,
  findUserTag,
} from "~/services/tag.server";
import { detectSystemTags, isValidUserTagName } from "~/utils/blueprint-tag";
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

export async function loader({ request, params }: LoaderFunctionArgs) {
  const id = params["id"];
  if (!id) {
    return errNotFound(request, ErrBuleprint.NotFound);
  }
  const url = new URL(request.url);
  const act = url.searchParams.get("action");

  const blueprint = await prisma.blueprint.findUnique({
    where: { id },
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
    const collection = await prisma.collection.findMany({
      where: {
        user_id: user.id,
        title: {
          contains: keyword,
        },
      },
      include: {
        blueprint_collection: {
          where: {
            blueprint_id: blueprint.id,
          },
          orderBy: {
            createtime: "asc",
          },
        },
      },
      take: 10,
    });
    return json({ collection });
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
    return json({ blueprint });
  }

  return errBadRequest(request, -1);
}

export async function action({ request, params }: ActionFunctionArgs) {
  const csrfError = checkSameOrigin(request);
  if (csrfError) {
    return csrfError;
  }
  const id = params["id"];
  if (!id) {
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
      await prisma.$transaction(async (tx) => {
        const collections = await tx.blueprint_collection.findMany({
          where: {
            blueprint_id: blueprint.id,
          },
        });
        collections.forEach((val) => {
          notifyCollectionUpdate(val.collection_id);
        });
        await deleteBlueprint(tx, blueprint);
      });
      return success();
    }

    if (request.method === "POST") {
      const data = await jsonData<{
        action: string;
        like: boolean;
        checked: "add" | "remove";
        collection_id: string;
      }>(request);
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
          return postLike(request, blueprint, data.like);
        case "collect": {
          const user = await authenticator.isAuthenticated(request);
          if (!user) {
            return errBadRequest(request, ErrUser.UserNotLogin);
          }
          const collection = await prisma.collection.findUnique({
            where: { id: data.collection_id },
          });
          if (!collection || collection.user_id != user.id) {
            return errBadRequest(request, ErrCollection.NotFound);
          }
          const count = await prisma.blueprint_collection.count({
            where: { collection_id: data.collection_id },
          });
          if (count > 100) {
            return errBadRequest(request, ErrBuleprint.CollectionCountLimit);
          }
          switch (data.checked) {
            case "add":
              await prisma.blueprint_collection.create({
                data: {
                  blueprint_id: blueprint.id,
                  collection_id: data.collection_id,
                },
              });
              break;
            case "remove":
              await prisma.blueprint_collection.deleteMany({
                where: {
                  blueprint_id: blueprint.id,
                  collection_id: data.collection_id,
                },
              });
              break;
          }
          notifyCollectionUpdate(data.collection_id, blueprint.id);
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
        // 作者本人修改蓝图的文字标签。只接受用户标签的名字列表；系统标签
        //（仙术 / 一塔一物）不接受前端传值，服务端按蓝图数据重新算，防止伪造。
        case "tag": {
          const user = await authenticator.isAuthenticated(request);
          if (!user) {
            return errBadRequest(request, ErrUser.UserNotLogin);
          }
          if (blueprint.user_id != user.id) {
            return errNotFound(request, ErrBuleprint.NotFound);
          }
          const data2 = data as unknown as { tags?: string[] };
          const names = Array.from(
            new Set((data2.tags || []).map((s) => (s || "").trim()).filter(Boolean))
          );
          if (names.length > 10) {
            return errBadRequest(request, ErrBuleprint.UserTagTooMany);
          }
          await ensureSystemTagRows();
          const userKeys: string[] = [];
          for (const name of names) {
            if (!isValidUserTagName(name)) {
              return errBadRequest(request, ErrBuleprint.UserTagInvalid);
            }
            // 只认已有的标签，不新建（UI 已去掉创建入口，这里挡住直接调接口）
            const key = await findUserTag(name);
            if (!key) {
              return errBadRequest(request, ErrBuleprint.UserTagInvalid);
            }
            userKeys.push(key);
          }
          let stack = null;
          try {
            stack = blueprint.stack ? JSON.parse(blueprint.stack) : null;
          } catch {
            stack = null;
          }
          const system = detectSystemTags({
            title: blueprint.title,
            description: blueprint.description,
            buildings: blueprintBuildings(blueprint.buildings),
            stack,
          });
          const next = [...system, ...userKeys];
          const old = blueprint.tag ?? [];
          await prisma.blueprint.update({
            where: { id: blueprint.id },
            data: { tag: next },
          });
          await recountTagUsage([...old, ...next]);
          // 前端 useRequest.success() 取的是响应体的 data 字段，要包一层
          return json({ code: 0, data: { tag_defs: await resolveTagDefs(next) } });
        }
      }
    }

    return errBadRequest(request, -1);
  } catch (e) {
    console.error(e);
    return errInternalServer(request, -2);
  }
}
