import { useTranslation } from "react-i18next";
import { useFetcher, useLoaderData, useNavigate } from "react-router";
import { useEffect, useRef, useState } from "react";
import { APIDataResponse } from "~/services/api";
import { ActionFunction, LoaderFunction, MetaFunction, redirect } from "react-router";
import { errBadRequest, errNotFound } from "~/utils/errcode";
import { ErrCollection, ErrUser } from "~/code/user";
import { authenticator } from "~/services/auth.server";
import prisma from "~/db.server";
import { success, json } from "~/utils/httputils";
import {
  formData,
  jsonData,
  notifyCollectionUpdate,
} from "~/utils/utils.server";
import { LimitSvc } from "~/services/limit.server";
import { collection } from "@prisma/client";
import { UserAuth } from "~/services/user.server.ts";
import type { TreeSelectProps } from "antd";
import {
  Button,
  Card,
  Checkbox,
  Form,
  Input,
  Modal,
  TreeSelect,
  Typography,
  message,
} from "antd";
import { getLocale, useLocale } from "~/utils/i18n";
import { useRequest } from "~/utils/api";
import i18next from "~/i18next.server";
import { ExclamationCircleFilled } from "@ant-design/icons";

import { collectionTree } from "~/services/collection.server";
import {
  type CollectionTree,
  buildSelectTree,
  expandedTreeKey,
} from "~/utils/collection-tree";
import {
  type CollectionInputError,
  parseCollectionInput,
} from "~/utils/collection-input";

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
  const user = await authenticator.isAuthenticated(request);
  if (!user) {
    return redirect("/login");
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
    if (!oldCollection || user.id != oldCollection.user_id) {
      return errNotFound(request, ErrCollection.NotFound);
    }
  }
  const [result, err] = await LimitSvc.limit(
    request,
    user.id,
    "create_collection",
    "",
    LimitSvc.second(60),
    5,
    async () => {
      const body = await jsonData<Record<string, unknown>>(request);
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

export const meta: MetaFunction = ({ loaderData: rawData }) => {
  const loaderData = rawData as any;
  return [
    {
      title: (loaderData?.i18n?.title || "") + " - DSP2B",
    },
  ];
};

export const loader: LoaderFunction = async ({ request, params }) => {
  const uLocale = "/" + getLocale(request);
  const user = await authenticator.isAuthenticated(request, {
    failureRedirect: uLocale + "/login",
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
    if (!collection || collection.user_id !== user.id) {
      throw await errNotFound(request, ErrCollection.NotFound);
    }
  }
  const t = await i18next.getFixedT(request);
  return json({
    tree: await collectionTree(user),
    collection,
    i18n: {
      title: collection
        ? t("update_collection") + " - " + collection.title
        : t("create_collection"),
    },
  });
};

export default function CreateCollection() {
  const { tree, collection } = useLoaderData<{
    tree: CollectionTree[];
    collection?: collection;
  }>();
  const fetcher = useFetcher<APIDataResponse<string>>({ key: "create" });
  const { t } = useTranslation();
  const [form] = Form.useForm();
  const [publicOverride, setPublicOverride] = useState<{
    id?: string;
    value: 1 | 2;
  } | null>(null);
  const publicCollection: 1 | 2 =
    publicOverride && publicOverride.id === collection?.id
      ? publicOverride.value
      : collection?.public === 2
      ? 2
      : 1;
  const uLocale = "/" + useLocale();
  const request = useRequest("/web-api/collection/:id");
  const [deleteRelatedBlueprint, setDeleteRelatedBlueprint] = useState(false);
  const [showConfirmDelete, setShowConfirmDelete] = useState(false);

  useEffect(() => {
    if (fetcher.state == "idle" && fetcher.data) {
      if (fetcher.data.code) {
        message.warning(fetcher.data.msg);
      } else {
        message.success(
          t(
            collection
              ? "collection_update_success"
              : "collection_create_success"
          )
        );
        location.href = uLocale + "/collection/" + fetcher.data.data;
      }
    }
  }, [fetcher]);

  return (
    <Card title={t("create_collection")}>
      <Form
        layout="vertical"
        form={form}
        initialValues={{
          title: collection?.title,
          description: collection?.description,
          parent: collection?.parent_id,
          public: collection?.public === 2 ? 2 : 1,
        }}
        onFinish={() => {
          const data = form.getFieldsValue();
          if (collection?.id) {
            data.id = collection.id;
          }
          data.public = publicCollection;
          fetcher.submit(data, {
            method: "POST",
            encType: "application/json",
          });
          return false;
        }}
      >
        <Form.Item
          name="title"
          label={t("title")}
          rules={[{ required: true }, { type: "string", min: 2, max: 40 }]}
        >
          <Input />
        </Form.Item>
        <Form.Item name="parent" label={t("parent_collection")}>
          <TreeSelect
            allowClear
            treeData={buildSelectTree(tree as unknown as CollectionTree[])}
            treeDefaultExpandedKeys={expandedTreeKey(
              tree as unknown as CollectionTree[],
              1
            )}
            onTreeExpand={(keys) => {
              localStorage.setItem("expandedTreeKey", JSON.stringify(keys));
            }}
          />
        </Form.Item>
        <Form.Item
          name="description"
          label={t("description")}
          rules={[{ type: "string", max: 102400 }]}
        >
          <Input.TextArea rows={4} />
        </Form.Item>
        <Form.Item name="public" label={t("public_collection")}>
          <Checkbox
            checked={publicCollection === 1}
            onChange={(e) => {
              setPublicOverride({
                id: collection?.id,
                value: e.target.checked ? 1 : 2,
              });
            }}
          >
            <Typography.Text>
              {publicCollection === 1
                ? t("public")
                : publicCollection === 2
                ? t("private")
                : "---"}
            </Typography.Text>
          </Checkbox>
        </Form.Item>
        <div className="flex flex-row-reverse gap-2">
          <Button
            loading={fetcher.state != "idle"}
            htmlType="submit"
            type="primary"
          >
            {collection ? t("update") : t("submit")}
          </Button>
          {collection && (
            <>
              <Button
                type="default"
                danger
                loading={request.loading}
                onClick={() => {
                  setShowConfirmDelete(true);
                }}
              >
                {t("delete")}
              </Button>
              <Modal
                width="416px"
                title={
                  <div className="flex flex-row gap-2 items-center">
                    <ExclamationCircleFilled
                      style={{
                        fontSize: "24px",
                        color: "#faad14",
                      }}
                    />{" "}
                    {t("delete_collection")}
                  </div>
                }
                open={showConfirmDelete}
                onOk={() => {
                  request
                    .submit({
                      method: "DELETE",
                      params: {
                        id: collection.id,
                      },
                      search: deleteRelatedBlueprint
                        ? "delete_blueprint=true"
                        : "",
                    })
                    .success(() => {
                      message.success(t("delete_collection_success"));
                      location.href = uLocale + "/collection";
                    });
                  setShowConfirmDelete(false);
                }}
                onCancel={() => {
                  setShowConfirmDelete(false);
                }}
              >
                <div className="flex flex-col items-end">
                  <Typography.Text>
                    {t("delete_collection_confirm")}
                  </Typography.Text>
                  <div>
                    <Checkbox
                      value={deleteRelatedBlueprint}
                      defaultChecked={deleteRelatedBlueprint}
                      onClick={(e) => {
                        console.log("cclccc");
                        setDeleteRelatedBlueprint(!deleteRelatedBlueprint);
                      }}
                    >
                      {t("delete_collection_related_blueprint")}
                    </Checkbox>
                  </div>
                </div>
              </Modal>
            </>
          )}
        </div>
      </Form>
    </Card>
  );
}
