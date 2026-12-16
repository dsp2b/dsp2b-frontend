import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { ErrBuleprint, ErrCollection, ErrUser } from "~/code/user";
import prisma from "~/db.server";
import { authenticator } from "~/services/auth.server";
import { deleteBlueprint, postLike } from "~/services/blueprint.server";
import { checkSameOrigin } from "~/utils/csrf.server";
import {
  errBadRequest,
  errInternalServer,
  errNotFound,
} from "~/utils/errcode";
import { json, success } from "~/utils/httputils";
import { jsonData, notifyCollectionUpdate } from "~/utils/utils.server";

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
          const resp = await fetch(
            process.env.RPC_URL + "/blueprint/" + id + "/replace",
            {
              method: "POST",
              body: JSON.stringify(data),
              headers: {
                "Content-Type": "application/json",
              },
            }
          );
          await prisma.blueprint.update({
            where: { id: blueprint.id },
            data: {
              copy_count: {
                increment: 1,
              },
            },
          });
          return resp;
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
      }
    }

    return errBadRequest(request, -1);
  } catch (e) {
    console.error(e);
    return errInternalServer(request, -2);
  }
}
