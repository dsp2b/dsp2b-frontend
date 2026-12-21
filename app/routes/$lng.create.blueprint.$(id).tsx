import { ActionFunction, LoaderFunction, MetaFunction } from "react-router";
import { useFetcher, useLoaderData } from "react-router";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { PicCard } from "~/components/PicCard";
import RecipePanel from "~/components/RecipePanel";
import {
  Building,
  ParseBlueprintResponse,
  Product,
  RecipePanelItem,
  blueprintBuildings,
  blueprintPicList,
  blueprintProducts,
  BlueprintSvc,
  blueprintTags,
  normalizeBuildings,
  parseBlueprint,
  Icons,
  iconMap,
  ParseBlueprint,
} from "~/services/blueprint.server";
import { useRequest } from "~/utils/api";
import {
  CodeError,
  errBadRequest,
  errInternalServer,
  errNotFound,
} from "~/utils/errcode";
import { authenticator } from "~/services/auth.server";
import { collectionTree } from "~/services/collection.server";
import {
  type CollectionTree,
  buildSelectTree,
  expandedTreeKey,
} from "~/utils/collection-tree";
import { ErrBuleprint, ErrUser } from "~/code/user";
import prisma from "~/db.server";
import {
  Avatar,
  Badge,
  Button,
  Card,
  Checkbox,
  Divider,
  Form,
  Input,
  InputNumber,
  Modal,
  Popover,
  Select,
  Tag,
  TreeSelect,
  Typography,
  Upload,
  UploadFile,
  message,
  theme,
} from "antd";
import { DeleteOutlined, PlusOutlined } from "@ant-design/icons";
import {
  DndContext,
  DragEndEvent,
  PointerSensor,
  useSensor,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { blueprint } from "@prisma/client";
import { BlueprintItem } from "~/components/BlueprintList";
import { upload } from "~/utils/utils.client";
import {
  detectSystemTags,
  SYSTEM_TAG_KEYS,
  SYSTEM_TAGS,
  isValidUserTagName,
  type TagDef,
} from "~/utils/blueprint-tag";
import type { StackInfo } from "~/utils/blueprint-xianshu";
import { tagPreset } from "~/components/TagPicker";
import { TagIcon } from "~/components/TagPicker/icons";
import {
  ensureSystemTagRows,
  recountTagUsage,
  resolveTagDefs,
  findUserTag,
} from "~/services/tag.server";
import i18next from "~/i18next.server";
import { getLocale, useLocale } from "~/utils/i18n";
import { json } from "~/utils/httputils";
import { notifyCollectionUpdate } from "~/utils/utils.server";

export const loader: LoaderFunction = async ({ request, params }) => {
  const uLocale = "/" + getLocale(request);
  const user = await authenticator.isAuthenticated(request, {
    failureRedirect: uLocale + "/",
  });
  const id = params["id"];
  let blueprint: BlueprintItem | null = null;
  if (id) {
    blueprint = (await prisma.blueprint.findUnique({
      where: {
        id: id,
      },
    })) as BlueprintItem;
    if (!blueprint || user.id != blueprint.user_id) {
      throw await errNotFound(request, ErrBuleprint.NotFound);
    }
    const svc = new BlueprintSvc(blueprint);
    blueprint.tags = blueprintTags(blueprint.tags_id);
    blueprint.tag_defs = await resolveTagDefs(blueprint.tag ?? []);
    blueprint.src_pic_list = blueprint.pic_list;
    blueprint.pic_list = blueprintPicList(blueprint.pic_list);
    (blueprint as { buildings: unknown }).buildings = blueprintBuildings(
      blueprint.buildings
    );
    blueprint.products = await blueprintProducts(blueprint);
    blueprint.collections = await svc.getColletcion(user.id);
  }
  const t = await i18next.getFixedT(request);
  return json({
    tree: await collectionTree(user),
    blueprint,
    i18n: {
      title: blueprint
        ? t("update_blueprint") + " - " + blueprint.title
        : t("create_blueprint"),
    },
  });
};

export const meta: MetaFunction = ({ loaderData: rawData }) => {
  const loaderData = rawData as any;
  return [
    {
      title: (loaderData?.i18n?.title || "") + " - DSP2B",
    },
  ];
};

export const action: ActionFunction = async ({ request, params }) => {
  const uLocale = "/" + getLocale(request);
  try {
    if (request.method === "POST") {
      const user = await authenticator.isAuthenticated(request, {
        failureRedirect: uLocale + "/login",
      });
      if (!user) {
        return errBadRequest(request, ErrUser.UserNotLogin);
      }
      const id = params["id"];
      let oldBlueprint: blueprint | null = null;
      if (id) {
        oldBlueprint = await prisma.blueprint.findUnique({
          where: {
            id: id,
          },
        });
        if (!oldBlueprint || user.id != oldBlueprint.user_id) {
          return errNotFound(request, ErrBuleprint.NotFound);
        }
      }
      const data = (await request.json()) as {
        title: string;
        description: string;
        blueprint: string;
        pic_list?: string[];
        original?: boolean;
        tags?: Array<{ item_id: number }>;
        // 用户自建文字标签（名字数组），服务端按名字找/建 tag_def
        user_tags?: string[];
        products?: Product[];
        collections?: string[];
      };
      // 校验蓝图集
      if (data.collections) {
        const collections = await prisma.collection.findMany({
          where: {
            user_id: user.id,
            id: {
              in: data.collections,
            },
          },
        });
        if (collections.length != data.collections.length) {
          return errBadRequest(request, ErrBuleprint.CollectionInvalid);
        }
      }
      const resp = await parseBlueprint(data.blueprint);
      if (resp.status != 200) {
        return errBadRequest(request, ErrBuleprint.BlueprintInvalid);
      }
      const respData = (await resp.json()) as ParseBlueprintResponse;
      if (data.title.length > 40 || data.title.length < 1) {
        return errBadRequest(request, ErrBuleprint.TitleInvalid);
      }
      if (data.description.length > 1024 * 1024 * 100) {
        return errBadRequest(request, ErrBuleprint.DescriptionInvalid);
      }
      if (data.pic_list && data.pic_list.length > 10) {
        return errBadRequest(request, ErrBuleprint.PicListInvalid);
      }
      let icons: Icons | null;
      // 文字标签 = 系统标签（从标题、描述和建筑构成推断，服务端说了算，不接受前端覆盖）
      //          + 用户标签（前端传名字，服务端按名字找/建，去重、限数量）
      const stackJson = respData.data.stack
        ? JSON.stringify(respData.data.stack)
        : null;
      const systemTags = detectSystemTags({
        title: data.title,
        description: data.description,
        buildings: respData.data.buildings,
        stack: respData.data.stack,
      });
      const userTagNames = Array.from(
        new Set((data.user_tags || []).map((s) => (s || "").trim()).filter(Boolean))
      );
      if (userTagNames.length > 10) {
        return errBadRequest(request, ErrBuleprint.UserTagTooMany);
      }
      await ensureSystemTagRows();
      const userTagKeys: string[] = [];
      for (const name of userTagNames) {
        if (!isValidUserTagName(name)) {
          return errBadRequest(request, ErrBuleprint.UserTagInvalid);
        }
        // 只认已有的标签，不新建（发布页已去掉创建入口，这里挡住直接调接口）。
        // 老数据上已有的用户标签编辑时会原样传回来，照样能找到。
        const key = await findUserTag(name);
        if (!key) {
          return errBadRequest(request, ErrBuleprint.UserTagInvalid);
        }
        userTagKeys.push(key);
      }
      const tag = Array.from(new Set([...systemTags, ...userTagKeys]));
      if (respData.data.blueprint.Layout) {
        icons = {
          Layout: respData.data.blueprint.Layout,
          Icon0: iconMap.get(respData.data.blueprint.Icon0),
          Icon1: iconMap.get(respData.data.blueprint.Icon1),
          Icon2: iconMap.get(respData.data.blueprint.Icon2),
          Icon3: iconMap.get(respData.data.blueprint.Icon3),
          Icon4: iconMap.get(respData.data.blueprint.Icon4),
          Icon5: iconMap.get(respData.data.blueprint.Icon5),
        };
        if (
          !icons.Icon0 &&
          !icons.Icon1 &&
          !icons.Icon2 &&
          !icons.Icon3 &&
          !icons.Icon4 &&
          !icons.Icon5
        ) {
          icons = null;
        }
      }
      return prisma
        .$transaction(
          async (tx) => {
            const tags: Array<number> = [];
            data.tags &&
              data.tags.forEach((val) => {
                tags.push(val.item_id);
              });
            let blueprint: blueprint;
            if (!oldBlueprint) {
              blueprint = await tx.blueprint.create({
                data: {
                  title: data.title,
                  description: data.description,
                  blueprint: data.blueprint,
                  tags_id: tags,
                  tag,
                  pic_list: data.pic_list || [],
                  original: data.original ? 1 : 2,
                  user_id: user.id,
                  game_version: respData.data.blueprint.GameVersion,
                  buildings: JSON.stringify(
                    normalizeBuildings(respData.data.buildings)
                  ),
                  stack: stackJson,
                  icons: icons ? JSON.stringify(icons) : null,
                },
              });
            } else {
              // 清理老数据
              await tx.blueprint_collection.deleteMany({
                where: {
                  collection: {
                    user_id: user.id,
                  },
                  blueprint_id: oldBlueprint.id,
                },
              });
              await tx.blueprint_product.deleteMany({
                where: {
                  blueprint_id: oldBlueprint.id,
                },
              });
              blueprint = await tx.blueprint.update({
                where: {
                  id: oldBlueprint.id,
                },
                data: {
                  title: data.title,
                  description: data.description,
                  blueprint: data.blueprint,
                  tags_id: tags,
                  tag,
                  pic_list: data.pic_list,
                  original: data.original ? 1 : 2,
                  user_id: user.id,
                  game_version: respData.data.blueprint.GameVersion,
                  buildings: JSON.stringify(
                    normalizeBuildings(respData.data.buildings)
                  ),
                  stack: stackJson,
                  updatetime: new Date(),
                  icons: icons ? JSON.stringify(icons) : null,
                },
              });
            }
            if (data.products) {
              await Promise.all(
                data.products.map((val) => {
                  return tx.blueprint_product
                    .create({
                      data: {
                        blueprint_id: blueprint.id,
                        item_id: val.item_id,
                        count: val.count,
                      },
                    })
                    .then((p) => p.id);
                })
              );
            }
            // 关联蓝图集
            data.collections &&
              data.collections.length &&
              (await tx.blueprint_collection.createMany({
                data: data.collections.map((val) => {
                  // 通知更新
                  notifyCollectionUpdate(val, blueprint.id);
                  return {
                    blueprint_id: blueprint.id,
                    collection_id: val,
                  };
                }),
              }));

            return blueprint;
          },
          { timeout: 60 * 1000 }
        )
        .then(async (resp) => {
          // 热度计数在事务外重算（涉及 tag_def，不必和蓝图写入绑成一个事务）：
          // 旧标签和新标签都要算，否则改掉标签后旧标签的计数不降
          const oldTags = oldBlueprint?.tag ?? [];
          await recountTagUsage([...oldTags, ...tag]);
          return { id: resp.id };
        });
    }
    return errBadRequest(request, -1);
  } catch (e) {
    console.error(e);
    return errInternalServer(request, -2);
  }
};

export default function CreateBlueprint() {
  const { tree, blueprint } = useLoaderData<{
    tree: CollectionTree[];
    blueprint?: BlueprintItem;
  }>();
  const fetcher = useFetcher<CodeError>({ key: "create" });
  const parse = useRequest<ParseBlueprint>("/web-api/blueprint");
  const [formRef] = Form.useForm();
  const { t } = useTranslation();
  const [buildings, setBuildings] = useState<Building[]>(
    blueprint?.buildings || []
  );
  const [products, setProducts] = useState<Product[]>(
    blueprint?.products || []
  );
  const [visiblePanel, setVisiblePanel] = useState(false);
  const [visibleTagPanel, setVisibleTagPanel] = useState(false);
  // 标签预览区的边框/灰字跟 antd 明暗 token 走
  const { token } = theme.useToken();
  //@ts-ignore
  const [tags, setTags] = useState<RecipePanelItem[]>(blueprint?.tags || []);
  // 发布页的标签预览：解析蓝图后在前端跑一遍识别（和服务端同一套 detectSystemTags），
  // 把命中的系统标签亮出来给作者看。系统标签只由识别决定，作者不能选、也不能自建标签。
  const [previewTags, setPreviewTags] = useState<TagDef[]>([]);
  // 解析接口返回、识别要用的那部分（buildings + stack）
  const [parsed, setParsed] = useState<{
    buildings: Pick<Building, "item_id" | "count" | "recipe_ids">[];
    stack: StackInfo | null | undefined;
  } | null>(null);
  // 标题/描述改了要重算（仙术关键词看标题）；蓝图文本改了走 parse 成功回调
  const recomputeTags = (v: Record<string, unknown>) => {
    if (!parsed) return;
    const keys = detectSystemTags({
      title: String(v.title ?? ""),
      description: v.description as string | undefined,
      buildings: parsed.buildings,
      stack: parsed.stack,
    });
    setPreviewTags(keys.map((k) => SYSTEM_TAGS[k]));
  };
  // 老数据上已有的用户标签（发布页不再提供自建入口，但编辑时要把已有的原样传回，
  // 否则服务端合并 tag 时会把它们删掉）。系统标签由识别决定，不从这里传。
  const [userTags] = useState<TagDef[]>(
    (blueprint?.tag_defs || []).filter((d: TagDef) => d.kind !== "system")
  );
  const sensor = useSensor(PointerSensor, {
    activationConstraint: { distance: 10 },
  });
  const uLocale = "/" + useLocale();
  const request = useRequest("/web-api/blueprint/:id");

  useEffect(() => {
    if (fetcher.state == "idle" && fetcher.data) {
      if (fetcher.data.code) {
        message.warning(fetcher.data.msg);
      } else {
        message.success(
          t(blueprint ? "blueprint_update_success" : "blueprint_create_success")
        );
        window.location.href = uLocale + "/blueprint/" + fetcher.data.id;
      }
    }
  }, [fetcher]);

  const [picList, setPicList] = useState<UploadFile[]>(
    blueprint
      ? blueprint.pic_list?.map((val, index) => {
          return {
            response: { url: blueprint.src_pic_list![index] },
            uid: index.toString(),
            name: val,
            url: val,
            status: "done",
          };
        })
      : []
  );

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (active.id !== over?.id) {
      setPicList((prev) => {
        const activeIndex = prev.findIndex((i) => i.uid === active.id);
        const overIndex = prev.findIndex((i) => i.uid === over?.id);
        return arrayMove(prev, activeIndex, overIndex);
      });
    }
  };

  return (
    <Card title={t("create_blueprint")} size="small">
      <Form
        layout="vertical"
        form={formRef}
        initialValues={
          blueprint
            ? {
                blueprint: blueprint.blueprint,
                title: blueprint.title,
                description: blueprint.description,
                collections: blueprint.collections?.map((val) => val.id),
                original: blueprint.original == 1,
            }
          : undefined
        }
        onValuesChange={(_, all) => recomputeTags(all)}
      >
        <Form.Item
          name="blueprint"
          label={t("blueprint_data")}
          extra={
            <div className="flex flex-row justify-end py-2">
              <Button
                type="primary"
                size="small"
                onClick={() => {
                  formRef.setFieldValue("blueprint", "");
                  setTags([]);
                  formRef.setFieldValue("title", "");
                  setProducts([]);
                  setBuildings([]);
                  parse.setData(null);
                }}
              >
                {t("reset")}
              </Button>
            </div>
          }
        >
          <Input.TextArea
            rows={4}
            onBlur={() => {
              // 解析蓝图数据
              const blueprint = formRef.getFieldValue("blueprint");
              if (blueprint) {
                parse
                  .submit({
                    method: "POST",
                    search: "action=parse",
                    body: {
                      blueprint: blueprint,
                    },
                  })
                  .success((data) => {
                    parse.setData(data);
                    const title = formRef.getFieldValue("title");
                    if (!title) {
                      formRef.setFieldValue("title", data.blueprint.ShortDesc);
                    }
                    const description = formRef.getFieldValue("description");
                    if (!description) {
                      formRef.setFieldValue("description", data.blueprint.Desc);
                    }
                    // 存下识别要用的输入，标题/描述一改就能重算（标题可能刚从 ShortDesc 填进来）
                    const p = {
                      buildings: data.buildings,
                      stack: data.stack,
                    };
                    setParsed(p);
                    const keys = detectSystemTags({
                      title: title || data.blueprint.ShortDesc || "",
                      description: description || data.blueprint.Desc,
                      buildings: p.buildings,
                      stack: p.stack,
                    });
                    setPreviewTags(keys.map((k) => SYSTEM_TAGS[k]));
                    setBuildings(data.buildings);
                    if (!products.length) {
                      setProducts(data.products);
                    }
                    if (!tags.length) {
                      const tags: RecipePanelItem[] = [];
                      data.products.forEach((val) => {
                        if (val.count > 0) {
                          tags.push({
                            item_id: val.item_id,
                            name: val.name,
                            icon_path: val.icon_path,
                          });
                        }
                      });
                      setTags(tags);
                    }
                  });
              }
            }}
          />
        </Form.Item>
        <Form.Item name="collections" label={t("blueprint_collection")}>
          <TreeSelect
            className="w-full"
            treeData={buildSelectTree(tree as unknown as CollectionTree[])}
            treeDefaultExpandedKeys={expandedTreeKey(
              tree as unknown as CollectionTree[],
              1
            )}
            onTreeExpand={(keys) => {
              localStorage.setItem("expandedTreeKey", JSON.stringify(keys));
            }}
            multiple
          />
        </Form.Item>
        <Form.Item
          label={t("blueprint_tags")}
          extra={
            parse.data &&
            parse.data.products && (
              <div className="flex flex-row justify-end py-2">
                <Button
                  type="primary"
                  size="small"
                  onClick={() => {
                    // 判断产物中是否有建筑,有建筑只保留建筑
                    // 否则判断产量第一与第二之间的差值,差值大于50%剔除
                    if (parse.data!.products.find((val) => val.can_build)) {
                      setTags(
                        parse
                          .data!.products.filter((val) => val.can_build)
                          .map((val) => {
                            return {
                              item_id: val.item_id,
                              name: val.name,
                              icon_path: val.icon_path,
                            };
                          })
                      );
                    } else {
                      parse.data!.products.sort((a, b) => b.count - a.count);
                      // 如果后一个产量大于前一个产量的50%则保留
                      const tags: RecipePanelItem[] = [];
                      for (
                        let index = 0;
                        index < parse.data!.products.length;
                        index++
                      ) {
                        let val = parse.data!.products[index];
                        if (index == 0) {
                          tags.push({
                            item_id: val.item_id,
                            name: val.name,
                            icon_path: val.icon_path,
                          });
                        } else if (
                          val.count >
                          parse.data!.products[index - 1].count * 0.5
                        ) {
                          tags.push({
                            item_id: val.item_id,
                            name: val.name,
                            icon_path: val.icon_path,
                          });
                        } else {
                          break;
                        }
                      }
                      setTags(tags);
                    }
                  }}
                >
                  {t("generation_tag")}
                </Button>
              </div>
            )
          }
        >
          <RecipePanel
            visible={visibleTagPanel}
            onClickOutSide={() => {
              setVisibleTagPanel(false);
            }}
            onSelect={(val) => {
              setTags((prevTags) => {
                for (const tag of prevTags) {
                  if (tag.item_id == val.item_id) {
                    message.warning(t("tag_exist"));
                    return prevTags;
                  }
                }
                return [...prevTags, val];
              });
              setVisibleTagPanel(false);
            }}
          >
            <div
              onClick={() => {
                setVisibleTagPanel(true);
              }}
            >
              <Select
                className="w-full py-1"
                mode="multiple"
                allowClear
                value={tags.map((tag) => tag.name)}
                dropdownStyle={{ display: "none" }}
                dropdownRender={() => <></>}
                tagRender={(props) => {
                  const item = tags.find((tag) => tag.name == props.value);
                  // rc-select 也会为折叠的「+N」占位调用 tagRender（value 为空）
                  if (props.isMaxTag || !item) {
                    return <Tag className="mr-2">{props.label}</Tag>;
                  }
                  return (
                    <Tag
                      icon={
                        <Avatar
                          shape="square"
                          size="small"
                          src={"/images/" + item.icon_path + ".png"}
                        />
                      }
                      className="mr-2"
                      closable
                      onClose={(v) => {
                        setTags((prevTags) => {
                          return prevTags.filter(
                            (tag) => tag.name != props.value
                          );
                        });
                      }}
                    >
                      {props.value}
                    </Tag>
                  );
                }}
              />
            </div>
          </RecipePanel>
        </Form.Item>
        {/* 文字标签：仙术 / 一塔一物 / 黑盒 由系统自动识别，作者不能选、也不能自建标签。
            解析蓝图后先在前端跑一遍识别把结果亮出来（和服务端同一套逻辑），提交时服务端再算一次落库 */}
        <Form.Item
          label={t("blueprint_tags_text")}
          extra={
            <Typography.Text type="secondary" className="text-xs">
              {t("tag_auto_hint")}
            </Typography.Text>
          }
        >
          <div
            className="flex flex-row flex-wrap items-center gap-1.5"
            style={{
              width: "100%",
              padding: "8px 12px",
              border: `1px solid ${token.colorBorder}`,
              borderRadius: 6,
            }}
          >
            {SYSTEM_TAG_KEYS.map((k) => {
              const d = SYSTEM_TAGS[k];
              const hit = previewTags.some((p) => p.key === k);
              return hit ? (
                <Tag key={k} color={tagPreset(d)} className="px-2 py-0.5 !mr-0">
                  <TagIcon icon={d.icon} /> {t("tag_" + k, { defaultValue: d.name })}
                </Tag>
              ) : (
                <Tag
                  key={k}
                  className="px-2 py-0.5 !mr-0"
                  style={{ color: token.colorTextQuaternary, borderColor: token.colorBorder }}
                >
                  <TagIcon icon={d.icon} /> {t("tag_" + k, { defaultValue: d.name })}
                </Tag>
              );
            })}
            {!parsed && (
              <Typography.Text type="secondary" className="text-xs">
                {t("tag_preview_wait")}
              </Typography.Text>
            )}
          </div>
        </Form.Item>
        <Divider />
        <Form.Item
          name="title"
          label={t("title")}
          rules={[{ required: true }, { type: "string", min: 2, max: 40 }]}
        >
          <Input />
        </Form.Item>
        <Form.Item name="description" label={t("description")}>
          <Input.TextArea rows={4} />
        </Form.Item>
        <Form.Item
          label={t("please_upload_cover_picture")}
          valuePropName="fileList"
        >
          <DndContext sensors={[sensor]} onDragEnd={onDragEnd}>
            <SortableContext
              items={picList.map((i) => i.uid)}
              strategy={verticalListSortingStrategy}
            >
              <Upload
                maxCount={10}
                multiple
                fileList={picList}
                accept="image/*"
                listType="picture-card"
                onChange={({ fileList }) => {
                  setPicList(fileList);
                }}
                customRequest={(req) => {
                  if (!req) {
                    return;
                  }
                  // 直接上传文件，由服务端写入本地存储
                  upload("blueprint", req.file, t, req);
                }}
                itemRender={(originNode, file) => {
                  return <PicCard originNode={originNode} file={file} />;
                }}
              >
                <PlusOutlined className="text-xl" />
              </Upload>
            </SortableContext>
          </DndContext>
        </Form.Item>
        <Form.Item label={t("buildings")}>
          <div className="flex flex-row gap-5 bg-gray-500 dark:bg-gray-700 py-4 px-2 flex-wrap">
            {buildings.map((val) => {
              return (
                <Badge count={val.count} overflowCount={999} color="cyan">
                  <Avatar
                    shape="square"
                    src={"/images/" + val.icon_path + ".png"}
                    style={{
                      height: 40,
                      width: 40,
                    }}
                    alt={val.name}
                  >
                    {val.name}
                  </Avatar>
                </Badge>
              );
            })}
          </div>
        </Form.Item>
        <Form.Item label={t("products")}>
          <div className="flex flex-row gap-5 bg-gray-500 dark:bg-gray-700 py-4 px-2 flex-wrap items-center">
            {products
              .sort((a, b) => b.count - a.count)
              .map((val, index) => {
                return (
                  <Popover
                    key={val.item_id}
                    placement="rightTop"
                    content={
                      <Button
                        type="text"
                        icon={
                          <DeleteOutlined
                            color="red"
                            onClick={() => {
                              setProducts((produces) =>
                                produces.filter((_, i) => i != index)
                              );
                            }}
                            className="cursor-pointer"
                          />
                        }
                      >
                        {t("delete")}
                      </Button>
                    }
                  >
                    <div className="flex flex-col items-center gap-2">
                      <Badge
                        count={
                          val.count > 0
                            ? t("produce")
                            : val.count == 0
                            ? t("product_equal")
                            : t("consume")
                        }
                        color={val.count >= 0 ? "green" : "orange"}
                        className="border-0"
                      >
                        <Avatar
                          shape="square"
                          src={"/images/" + val.icon_path + ".png"}
                          style={{
                            height: 40,
                            width: 40,
                          }}
                          alt={val.name}
                        >
                          {val.name}
                        </Avatar>
                      </Badge>
                      <InputNumber
                        className="w-20"
                        value={val.count}
                        onChange={(value) => {
                          setProducts((p) => {
                            p[index].count = value as number;
                            return [...p];
                          });
                        }}
                      />
                    </div>
                  </Popover>
                );
              })}
            <RecipePanel
              visible={visiblePanel}
              onClickOutSide={() => {
                setVisiblePanel(false);
              }}
              onSelect={(val) => {
                setProducts((p) => {
                  const index = p.findIndex((v) => v.item_id == val.item_id);
                  if (index == -1) {
                    p.push({
                      item_id: val.item_id,
                      name: val.name,
                      icon_path: val.icon_path,
                      count: 0,
                    });
                  } else {
                    message.warning(t("product_exist"));
                  }
                  return [...p];
                });
                setVisiblePanel(false);
              }}
            >
              <PlusOutlined
                className="text-xl"
                style={{
                  cursor: "pointer",
                }}
                onClick={() => {
                  setVisiblePanel(true);
                }}
              />
            </RecipePanel>
          </div>
        </Form.Item>
        <Form.Item name="original" valuePropName="checked">
          <Checkbox>{t("original_desc")}</Checkbox>
        </Form.Item>
        <div className="flex flex-row-reverse mt-2 gap-2">
          <Button
            type="primary"
            loading={fetcher.state != "idle" || request.loading}
            onClick={() => {
              const data = formRef.getFieldsValue();
              if (blueprint?.id) {
                data.id = blueprint.id;
              }
              data.products = products;
              data.pic_list = [];
              picList.forEach((val) => {
                if (val.response) {
                  data.pic_list.push(val.response.url);
                }
              });
              data.tags = tags;
              data.user_tags = userTags.map((d) => d.name);
              fetcher.submit(data, {
                method: "POST",
                encType: "application/json",
              });
            }}
          >
            {blueprint ? t("update") : t("submit")}
          </Button>
          {blueprint && (
            <Button
              type="default"
              danger
              loading={request.loading}
              onClick={() => {
                Modal.confirm({
                  title: t("delete_blueprint"),
                  content: t("delete_blueprint_confirm"),
                  okText: t("confirm"),
                  cancelText: t("cancel"),
                  onOk: () => {
                    request
                      .submit({
                        method: "DELETE",
                        params: {
                          id: blueprint.id,
                        },
                      })
                      .success(() => {
                        message.success(t("delete_blueprint_success"));
                        location.href = uLocale + "/";
                      });
                  },
                });
              }}
            >
              {t("delete")}
            </Button>
          )}
        </div>
      </Form>
    </Card>
  );
}
