import type { ActionFunctionArgs } from "react-router";
import { ErrCollection, ErrUser } from "~/code/user";
import prisma from "~/db.server";
import { authenticator } from "~/services/auth.server";
import { deleteBlueprintInTx, removeCover } from "~/services/blueprint.server";
import { collectionLike } from "~/services/collection.server";
import { checkSameOrigin } from "~/utils/csrf.server";
import { errBadRequest, errNotFound } from "~/utils/errcode";
import { success } from "~/utils/httputils";
import { jsonData, notifyCollectionUpdate } from "~/utils/utils.server";

const OBJECT_ID_RE = /^[0-9a-fA-F]{24}$/;

export async function action({ request, params }: ActionFunctionArgs) {
  const csrfError = checkSameOrigin(request);
  if (csrfError) {
    return csrfError;
  }
  const id = params["id"];
  if (!id || !OBJECT_ID_RE.test(id)) {
    return errNotFound(request, ErrCollection.NotFound);
  }
  const user = await authenticator.isAuthenticated(request);

  if (request.method === "DELETE") {
    if (!user) {
      return errBadRequest(request, ErrUser.UserNotLogin);
    }
    const oldCollection = await prisma.collection.findUnique({
      where: { id },
    });
    if (!oldCollection || oldCollection.status !== 1 || user.id != oldCollection.user_id) {
      return errNotFound(request, ErrCollection.NotFound);
    }
    const url = new URL(request.url);
    const deletedBlueprintIds: string[] = [];
    await prisma.$transaction(
      async (tx) => {
        if (url.searchParams.get("delete_blueprint") == "true") {
          const list = await tx.blueprint_collection.findMany({
            where: {
              collection_id: id,
              blueprint: {
                user_id: user.id,
              },
            },
            include: {
              blueprint: true,
            },
          });
          await Promise.all(
            list.map((val) => {
              deletedBlueprintIds.push(val.blueprint.id);
              return deleteBlueprintInTx(tx, val.blueprint).then(() => true);
            })
          );
        }
        await tx.blueprint_collection.deleteMany({
          where: { collection_id: id },
        });
        await tx.collection_like.deleteMany({
          where: { collection_id: id },
        });
        await tx.collection.updateMany({
          where: { parent_id: id },
          data: { parent_id: null },
        });
        await tx.collection.delete({
          where: { id },
        });
      },
      {
        timeout: 10000,
        maxWait: 10000,
      }
    );
    if (deletedBlueprintIds.length > 0) {
      await Promise.all(deletedBlueprintIds.map((bid) => removeCover(bid)));
    }
    // 删除后通知原上级重建下载包
    if (oldCollection.parent_id) {
      notifyCollectionUpdate(oldCollection.parent_id);
    }
    return success();
  }

  if (request.method === "POST") {
    let data: { action?: string; like?: boolean };
    try {
      const raw = await jsonData<unknown>(request);
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
        return errBadRequest(request, -1);
      }
      data = raw as { action?: string; like?: boolean };
    } catch {
      return errBadRequest(request, -1);
    }
    const collection = await prisma.collection.findUnique({
      where: { id },
    });
    if (!collection || collection.status !== 1) {
      return errNotFound(request, ErrCollection.NotFound);
    }
    const self = user && user.id == collection.user_id;
    if (!self && collection.public !== 1) {
      return errBadRequest(request, ErrCollection.NotFound);
    }
    switch (data.action) {
      case "like":
        return collectionLike(request, collection, Boolean(data.like));
    }
  }

  return errBadRequest(request, -1);
}
