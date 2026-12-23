import type { collection } from "@prisma/client";
import { ErrCollection, ErrUser } from "~/code/user";
import prisma from "~/db.server";
import { authenticator } from "~/services/auth.server";
import { LimitSvc } from "~/services/limit.server";
import {
  type CollectionInputError,
  parseCollectionInput,
} from "~/utils/collection-input";
import { errBadRequest, errNotFound } from "~/utils/errcode";
import { success } from "~/utils/httputils";
import { jsonData, notifyCollectionUpdate } from "~/utils/utils.server";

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

/** 新建（不带 id）或修改蓝图集；成功时 data 是蓝图集 id。调用方先检查同源 */
export async function saveCollection(
  request: Request,
  id?: string
): Promise<Response> {
  const user = await authenticator.isAuthenticated(request);
  if (!user) {
    return errBadRequest(request, ErrUser.UserNotLogin);
  }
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
  return result!;
}
