import {
  EditOutlined,
  LikeFilled,
  LikeOutlined,
  LoadingOutlined,
  ShareAltOutlined,
  StarFilled,
  StarOutlined,
} from "@ant-design/icons";
import debounce from "lodash/debounce";
import {
  blueprint_collection,
  blueprint_like,
  blueprint_product,
  collection,
  user,
} from "@prisma/client";
import { LinksFunction, LoaderFunction, MetaFunction } from "react-router";
import { Link, useLoaderData } from "react-router";
import {
  Avatar,
  Badge,
  Button,
  Card,
  Carousel,
  Checkbox,
  Descriptions,
  Divider,
  Dropdown,
  Input,
  Space,
  Tag,
  Typography,
  message,
  Image,
} from "antd";
import type { MenuProps } from "antd";
import dayjs from "dayjs";
import { useMemo, useState } from "react";
import CopyToClipboard from "~/components/CopyToClipboard";
import { useTranslation } from "react-i18next";
import { ErrBuleprint } from "~/code/user";
import { BlueprintItem } from "~/components/BlueprintList";
import DSPCover from "~/components/DSPCover";
import prisma from "~/db.server";
import { authenticator } from "~/services/auth.server";
import { listTagDefs, resolveTagDefs } from "~/services/tag.server";
import type { TagDef } from "~/utils/blueprint-tag";
import TagPickerPanel, { tagColor } from "~/components/TagPicker";
import { TagIcon } from "~/components/TagPicker/icons";
import {
  Building,
  blueprintBuildings,
  iconMap,
} from "~/services/blueprint.server";
import { useRequest } from "~/utils/api";
import { errNotFound } from "~/utils/errcode";
import { ossFileUrl } from "~/utils/utils.server";
import { json } from "~/utils/httputils";
import { getLocale, useLocale } from "~/utils/i18n";
import { formatDate } from "~/utils/utils";
import MarkdownView, { markdownViewLinks } from "~/components/MarkdownView";
import BuildingReplace from "~/components/BuildingReplace";
import { buildEditorUrl } from "~/utils/editor";

type ItemType = NonNullable<MenuProps["items"]>[number];

export const links: LinksFunction = () => {
  return markdownViewLinks();
};

export const loader: LoaderFunction = async ({ request, params }) => {
  const user = await authenticator.isAuthenticated(request);
  const id = params["id"];
  const blueprint = (await prisma.blueprint.findUnique({
    where: {
      id: id,
    },
    include: {
      user: {
        select: {
          id: true,
          username: true,
          avatar: true,
          description: true,
        },
      },
    },
  })) as BlueprintItem;
  if (!blueprint) {
    throw await errNotFound(request, ErrBuleprint.NotFound);
  }
  const products = await prisma.blueprint_product.findMany({
    where: {
      blueprint_id: blueprint.id,
    },
    orderBy: {
      count: "desc",
    },
  });

  products.forEach((val: any) => {
    val.name = iconMap.get(val.item_id)?.Name;
    val.icon_path = iconMap.get(val.item_id)?.IconPath;
  });

  blueprint.tags =
    blueprint.tags_id?.map((val: number) => {
      return {
        item_id: val,
        name: iconMap.get(val)?.Name,
        icon_path: iconMap.get(val)?.IconPath,
      };
    }) || [];
  // 文字标签（系统 + 用户）定义，给页面展示和作者编辑用
  const tag_defs = await resolveTagDefs(blueprint.tag ?? []);
  if (blueprint.pic_list) {
    blueprint.pic_list = blueprint.pic_list.map((val) => ossFileUrl(val));
  }

  const collections = await prisma.collection.findMany({
    where: {
      OR: [
        {
          user_id: user?.id,
          blueprint_collection: {
            some: {
              blueprint_id: blueprint.id,
            },
          },
        },
        {
          public: 1,
          blueprint_collection: {
            some: {
              blueprint_id: blueprint.id,
            },
          },
        },
      ],
    },
    orderBy: {
      collection_like: {
        _count: "desc",
      },
    },
    take: 4,
  });

  const like_count = await prisma.blueprint_like.count({
    where: {
      blueprint_id: blueprint.id,
    },
  });
  let is_like: blueprint_like | null = null;
  if (user) {
    is_like = await prisma.blueprint_like.findUnique({
      where: {
        user_id_blueprint_id: {
          blueprint_id: blueprint.id,
          user_id: user.id,
        },
      },
    });
  }

  let is_collect = false;
  if (user) {
    const result = await prisma.blueprint_collection.findFirst({
      where: {
        collection: {
          user_id: user.id,
        },
        blueprint_id: blueprint.id,
      },
      orderBy: {
        updatetime: "desc",
      },
    });
    if (result) {
      is_collect = true;
    }
  }
  const uLocale = "/" + getLocale(request);
  blueprint.user.avatar = ossFileUrl(blueprint.user.avatar);
  const buildings = blueprintBuildings(blueprint.buildings);
  const self = !!user && user.id == blueprint.user_id;
  return json({
    user,
    blueprint,
    buildings,
    products,
    collections,
    like_count,
    is_like: is_like ? true : false,
    self,
    href: process.env.APP_DOMAIN + uLocale + "/blueprint/" + blueprint.id,
    is_collect,
    tag_defs,
    tagPanel: self ? await listTagDefs() : undefined,
  });
};

export const meta: MetaFunction = ({ loaderData: rawData }) => {
  const loaderData = rawData as any;
  return [
    {
      title: (loaderData?.blueprint?.title || "") + " - DSP2B",
    },
  ];
};

type productItem = blueprint_product & { name: string; icon_path: string };

type collectItem = collection & {
  blueprint_collection: blueprint_collection[];
};

export default function Blueprint() {
  const loader = useLoaderData<{
    user: user;
    blueprint: BlueprintItem;
    buildings: Building[];
    collections: collection[];
    products: productItem[];
    like_count: number;
    is_like: boolean;
    self: boolean;
    href: string;
    is_collect: boolean;
    tag_defs: TagDef[];
    tagPanel?: { system: TagDef[]; user: TagDef[] };
  }>();
  const { t } = useTranslation();
  const [likeCount, setLikeCount] = useState(loader.like_count);
  const [isLike, setIsLike] = useState(loader.is_like);
  const likeReq = useRequest("/web-api/blueprint/:id");
  // 文字标签：作者本人可改用户标签（系统标签只读，由识别逻辑决定）
  const [tagDefs, setTagDefs] = useState<TagDef[]>(loader.tag_defs ?? []);
  const [editingTags, setEditingTags] = useState(false);
  const tagReq = useRequest<{ tag_defs: TagDef[] }>("/web-api/blueprint/:id");
  // 作者编辑后保存：只传用户标签的名字，系统标签服务端重算
  const saveTags = async (nextUser: TagDef[]) => {
    await tagReq
      .submit({
        method: "POST",
        body: { action: "tag", tags: nextUser.map((d) => d.name) },
        params: { id: loader.blueprint.id },
      })
      .success((data) => {
        setTagDefs(data.tag_defs);
        setEditingTags(false);
        message.success(t("tag_saved"));
      });
  };
  const collections = (loader.collections ?? []).slice(0, 2);
  const buildings = loader.buildings;
  const reqSelfCollection = useRequest<collectItem[]>("/web-api/blueprint/:id");
  const uLocale = "/" + useLocale();
  const [openReplacePanel, setOpenReplacePanel] = useState(false);

  const debounceTimeout = 300;
  const debounceFetcher = useMemo(() => {
    const loadOptions = (value: string) => {
      if (!loader.user) {
        message.warning(t("login_first"));
        return;
      }
      reqSelfCollection
        .submit({
          params: {
            id: loader.blueprint.id,
          },
          search: "action=collect&keyword=" + encodeURIComponent(value),
          method: "GET",
        })
        .then(async (resp) => {
          if (resp.status !== 200) {
            message.error(t("data_load_failed"));
            return;
          }
          const data = (await resp.json()) as { collection: collectItem[] };
          reqSelfCollection.setData(data.collection);
        });
    };

    return debounce(loadOptions, debounceTimeout);
  }, [debounceTimeout]);

  return (
    <div className="flex flex-row justify-between gap-3">
      <Card
        style={{ width: "75%" }}
        cover={
          loader.blueprint.pic_list && loader.blueprint.pic_list.length > 0 ? (
            <Image.PreviewGroup items={loader.blueprint.pic_list}>
              <Carousel style={{ width: "100%", height: "300px" }} autoplay>
                {loader.blueprint.pic_list.map((pic) => (
                  <div>
                    <div
                      className="flex justify-center"
                      style={{ width: "100%", height: "300px" }}
                    >
                      <Image
                        rootClassName="!flex"
                        style={{
                          maxHeight: "300px",
                          borderRadius: 0,
                          objectFit: "contain",
                        }}
                        src={pic}
                      />
                    </div>
                  </div>
                ))}
              </Carousel>
            </Image.PreviewGroup>
          ) : (
            <div className="!flex justify-center" style={{ width: "100%" }}>
              <DSPCover
                tags={loader.blueprint.tags}
                icons={loader.blueprint.icons}
                style={{
                  width: "100%",
                  maxWidth: "400px",
                }}
              />
            </div>
          )
        }
        bodyStyle={{
          padding: "10px",
        }}
      >
        <div>
          <div className="flex flex-row justify-between">
            <Typography.Title level={4}>
              {loader.blueprint.title}
            </Typography.Title>
            <div className="flex flex-row gap-2">
            <CopyToClipboard
              text={loader.blueprint.blueprint}
              onCopy={() => {
                message.success(t("copy_success"));
                likeReq.submit({
                  params: { id: loader.blueprint.id },
                  body: { action: "copy" },
                });
              }}
            >
              <Dropdown.Button
                className="!w-auto"
                type="primary"
                menu={{
                  items: [
                    {
                      key: "replace",
                      label: "建筑和配方替换复制",
                    },
                  ],
                  onClick: (item) => {
                    if (item.key == "replace") {
                      setOpenReplacePanel(true);
                    }
                  },
                }}
              >
                {t("copy_blueprint_code")}
              </Dropdown.Button>
            </CopyToClipboard>
            <Button
              href={buildEditorUrl(loader.blueprint.id)}
              target="_blank"
              rel="noopener noreferrer"
            >
              {t("preview_3d")}
            </Button>
            </div>
            <BuildingReplace
              open={openReplacePanel}
              blueprintId={loader.blueprint.id}
              onClose={() => setOpenReplacePanel(false)}
            />
          </div>
          {/* 文字标签：系统标签（仙术 / 一塔一物）+ 用户标签。点标签跳列表筛选；
              作者本人可编辑用户标签，系统标签只读（由识别逻辑决定） */}
          <div className="flex flex-row flex-wrap items-center gap-1 mt-2">
            <Typography.Text type="secondary" className="mr-1 text-sm">
              {t("blueprint_tags_text")}:
            </Typography.Text>
            {tagDefs.length === 0 && !editingTags && (
              <Typography.Text type="secondary" className="text-sm">
                -
              </Typography.Text>
            )}
            {tagDefs.map((d) => (
              <Link
                key={d.key}
                to={{ pathname: uLocale + "/", search: "tag=" + encodeURIComponent(d.key) }}
              >
                <Tag icon={<TagIcon icon={d.icon} />} color={tagColor(d)} className="!mr-0">
                  {t("tag_" + d.key, { defaultValue: d.name })}
                </Tag>
              </Link>
            ))}
            {loader.self && !editingTags && (
              <Button
                size="small"
                type="link"
                icon={<EditOutlined />}
                onClick={() => setEditingTags(true)}
              >
                {t("edit_tags")}
              </Button>
            )}
          </div>
          {editingTags && loader.self && (
            <div className="mt-2 p-3 border rounded flex flex-col gap-2">
              <TagPickerPanel
                value={tagDefs}
                systemLocked
                allowCreate
                style={{ width: "100%", maxWidth: "none" }}
                onChange={(next) => {
                  // 增删即保存（去掉确认步骤，和主流标签编辑体验一致）；系统标签 locked 不会出现在变更里
                  saveTags(next.filter((d) => d.kind !== "system"));
                }}
                onCreate={async (name) => {
                  // 面板里「创建」只负责把名字变成一个临时定义塞进 value，真正落库在 saveTags
                  const key = "u:" + name.normalize("NFKC").toLowerCase().replace(/\s+/g, "");
                  return { key, name, color: "", kind: "user", icon: "tag" as const };
                }}
              />
              <div className="flex flex-row justify-end">
                <Button size="small" onClick={() => setEditingTags(false)}>
                  {t("close")}
                </Button>
              </div>
            </div>
          )}
          <Divider />
          <div>
            <MarkdownView
              id="description"
              content={loader.blueprint.description || "-"}
            />
          </div>
          <Divider />
          <div className="flex flex-col gap-2">
            <Input.TextArea value={loader.blueprint.blueprint} rows={4} />
            <div className="flex flex-row w-full overflow-x-auto">
              {loader.blueprint &&
                loader.blueprint.tags.map((val) => (
                  <Tag
                    icon={
                      <Avatar
                        shape="square"
                        size="small"
                        src={"/images/" + val.icon_path + ".png"}
                      />
                    }
                    className="mr-2"
                  >
                    {val.name}
                  </Tag>
                ))}
            </div>
          </div>
          <Divider />
          {/* <div className="flex flex-col gap-3">
            <div className="flex flex-row gap-2 items-center">
              <Typography.Title level={5} className="!m-0">
                评论
              </Typography.Title>
              <Typography.Text type="secondary">22</Typography.Text>
              <div className="flex flex-row gap-2 items-center ml-4">
                <Typography.Text>最热</Typography.Text>
                <Divider
                  type="vertical"
                  style={{
                    borderColor: token.colorBorder,
                  }}
                />
                <Typography.Text type="secondary">最新</Typography.Text>
              </div>
            </div>
            <div className="flex flex-row gap-2 items-end p-3">
              <Input.TextArea
                placeholder="来发一条评论吧"
                rows={2}
                style={{
                  resize: "none",
                }}
              ></Input.TextArea>
              <Button type="primary">发布</Button>
            </div>
            <div className="flex flex-col gap-2 p-3">
              <div className="flex flex-col gap-2">
                <div className="flex flex-row gap-2">
                  <Typography.Text>王一之</Typography.Text>
                  <Tag color="volcano">置顶</Tag>
                </div>
                <Typography.Text>ggnb</Typography.Text>
                <div className="flex flex-row gap-2">
                  <Typography.Text type="secondary">
                    2024-01-02 12:23:34
                  </Typography.Text>
                  <LikeOutlined />
                  <Typography.Text type="secondary">回复</Typography.Text>
                </div>
              </div>
              <Divider style={{ margin: "0px 4px" }} />
              <div className="flex flex-col gap-2">
                <div className="flex flex-row gap-2">
                  <Typography.Text>王一之</Typography.Text>
                </div>
                <Typography.Text>ggnb</Typography.Text>
                <div className="flex flex-row gap-2">
                  <Typography.Text type="secondary">
                    2024-01-02 12:23:34
                  </Typography.Text>
                  <LikeOutlined />
                  <Typography.Text type="secondary">回复</Typography.Text>
                </div>
                <div className="flex flex-col gap-2 pl-4">
                  <div className="flex flex-col gap-2">
                    <div className="flex flex-row gap-2">
                      <Typography.Text>王一之 : gg也nb</Typography.Text>
                    </div>
                    <div className="flex flex-row gap-2">
                      <Typography.Text type="secondary">
                        2024-01-02 12:23:34
                      </Typography.Text>
                      <LikeOutlined />
                      <Typography.Text type="secondary">回复</Typography.Text>
                    </div>
                  </div>
                  <div>
                    <div className="flex flex-row flex-wrap gap-2">
                      <Typography.Text>
                        maxzhang 回复
                        <Link to={"/user/1"}> @王一之 </Link>:
                        哈哈哈哈哈哈哈哈哈哈哈哈哈哈哈哈哈哈哈哈哈哈哈哈哈哈哈哈哈哈
                      </Typography.Text>
                    </div>
                    <div className="flex flex-row gap-2">
                      <Typography.Text type="secondary">
                        2024-01-02 12:23:34
                      </Typography.Text>
                      <LikeOutlined />
                      <Typography.Text type="secondary">回复</Typography.Text>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div> */}
        </div>
      </Card>
      <div className="flex flex-col gap-3" style={{ maxWidth: "25%" }}>
        <Card bodyStyle={{ padding: "10px" }}>
          <div className="flex flex-col gap-1 text-center items-center">
            <Link to={uLocale + "/user/" + loader.blueprint.user.id}>
              <Avatar size="large" src={loader.blueprint.user.avatar}>
                {loader.blueprint.user.username.substring(0, 2)}
              </Avatar>
            </Link>
            <Typography.Text>
              <Link to={uLocale + "/user/" + loader.blueprint.user.id}>
                {loader.blueprint.user.username}
              </Link>
            </Typography.Text>
            <Typography.Text type="secondary">
              {loader.blueprint.user.description}
            </Typography.Text>
          </div>
        </Card>
        <Badge.Ribbon
          text={t("original")}
          style={{
            display: loader.blueprint.original == 1 ? undefined : "none",
          }}
        >
          <Card bodyStyle={{ padding: "10px" }}>
            <Descriptions
              className="blueprint-description"
              items={[
                {
                  label: t("create_time"),
                  children: dayjs(loader.blueprint.createtime).format(
                    "YYYY-MM-DD"
                  ),
                },
                {
                  label: t("latest_update"),
                  children: formatDate(new Date(loader.blueprint.updatetime)),
                },
                {
                  label: t("game_version"),
                  children: loader.blueprint.game_version,
                },
                {
                  label: t("copy_count"),
                  children: loader.blueprint.copy_count,
                },
                {
                  label: t("collection"),
                  children: (
                    <div>
                      <Space>
                        {loader.collections && loader.collections.length > 0 ? (
                          collections.map((val) => (
                            <Link to={uLocale + "/collection/" + val.id}>
                              {val.title}
                            </Link>
                          ))
                        ) : (
                          <Typography.Text type="secondary">
                            {t("empty_data")}
                          </Typography.Text>
                        )}
                        {loader.collections.length > 2 && (
                          <Link
                            to={
                              uLocale +
                              "/collection?blueprint=" +
                              loader.blueprint.id
                            }
                          >
                            {t("more...")}
                          </Link>
                        )}
                      </Space>
                    </div>
                  ),
                },
                {
                  children: (
                    <div className="flex flex-row justify-end items-center w-full">
                      <CopyToClipboard
                        text={loader.blueprint.title + "\n" + loader.href}
                        onCopy={() => {
                          message.success(t("copy_success"));
                        }}
                      >
                        <Button
                          icon={<ShareAltOutlined />}
                          type="text"
                          size="small"
                        >
                          {t("share")}
                        </Button>
                      </CopyToClipboard>
                      <Button
                        type="text"
                        icon={isLike ? <LikeFilled /> : <LikeOutlined />}
                        size="small"
                        loading={likeReq.loading}
                        onClick={() => {
                          likeReq
                            .submit({
                              params: { id: loader.blueprint.id },
                              body: { like: !isLike, action: "like" },
                            })
                            .then(async (resp) => {
                              if (resp.status == 200) {
                                setIsLike(!isLike);
                                if (isLike) {
                                  setLikeCount(likeCount - 1);
                                } else {
                                  setLikeCount(likeCount + 1);
                                }
                              } else {
                                const data = await resp.json();
                                message.error(data.msg);
                              }
                            });
                        }}
                      >
                        {likeCount.toString()}
                      </Button>
                      <Dropdown
                        onOpenChange={(open) => {
                          if (!reqSelfCollection.data) {
                            debounceFetcher("");
                          }
                        }}
                        placement="bottom"
                        autoAdjustOverflow={false}
                        menu={{
                          items: [
                            {
                              type: "group",
                              label: (
                                <Input
                                  onChange={(val) =>
                                    debounceFetcher(val.target.value)
                                  }
                                />
                              ),
                            },
                            ...((reqSelfCollection.loading
                              ? [
                                  {
                                    type: "group",
                                    label: (
                                      <div className="w-full text-center">
                                        <LoadingOutlined />
                                      </div>
                                    ),
                                  },
                                ]
                              : []) as ItemType[]),
                            ...((reqSelfCollection.data || []).map((item) => {
                              return {
                                type: "group",
                                label: (
                                  <Checkbox
                                    checked={
                                      item.blueprint_collection &&
                                      item.blueprint_collection.length > 0
                                    }
                                    onChange={(val) => {
                                      reqSelfCollection
                                        .submit({
                                          params: {
                                            id: loader.blueprint.id,
                                          },
                                          search: "action=collect",
                                          method: "POST",
                                          body: {
                                            collection_id: item.id,
                                            blueprint_id: loader.blueprint.id,
                                            action: "collect",
                                            checked: val.target.checked
                                              ? "add"
                                              : "remove",
                                          },
                                        })
                                        .then((resp) => {
                                          if (resp.status == 200) {
                                            message.success(t("success"));
                                            reqSelfCollection.setData((val) => {
                                              if (!val) {
                                                return null;
                                              }
                                              return val.map((val) => {
                                                if (val.id == item.id) {
                                                  val.blueprint_collection = [
                                                    {} as any,
                                                  ];
                                                }
                                                return val;
                                              });
                                            });
                                          } else {
                                            message.error(t("failed"));
                                          }
                                        });
                                    }}
                                  >
                                    {item.title}
                                  </Checkbox>
                                ),
                              };
                            }) as ItemType[]),
                          ],
                        }}
                      >
                        <Button
                          size="small"
                          type="text"
                          icon={
                            loader.is_collect ? (
                              <StarFilled className="!text-yellow-500" />
                            ) : (
                              <StarOutlined />
                            )
                          }
                        >
                          {t("collect")}
                        </Button>
                      </Dropdown>
                      {loader.self && (
                        <Link
                          to={
                            uLocale + "/create/blueprint/" + loader.blueprint.id
                          }
                        >
                          <Button
                            icon={<EditOutlined />}
                            type="text"
                            size="small"
                          >
                            {t("edit")}
                          </Button>
                        </Link>
                      )}
                    </div>
                  ),
                },
              ]}
              size="small"
              column={1}
            />
          </Card>
        </Badge.Ribbon>
        <Card
          bodyStyle={{ padding: "16px 10px" }}
          title={t("buildings")}
          headStyle={{ padding: "8px", minHeight: "auto" }}
        >
          <div className="flex flex-row flex-wrap gap-3">
            {buildings.map((val) => (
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
            ))}
          </div>
        </Card>
        <Card
          bodyStyle={{ padding: "16px 10px" }}
          title={t("products")}
          headStyle={{ padding: "8px", minHeight: "auto" }}
        >
          <div className="flex flex-row flex-wrap gap-3">
            {loader.products.map((val) => (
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
                <Typography.Text>{val.count}/min</Typography.Text>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}
