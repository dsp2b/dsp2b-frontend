import { LazyLoadImage } from "react-lazy-load-image-component";
import {
  Avatar,
  Button,
  Card,
  ConfigProvider,
  Divider,
  type InputRef,
  Form,
  Input,
  List,
  Radio,
  Select,
  Tag,
  Typography,
  message,
  theme,
} from "antd";
import RecipePanel from "../RecipePanel";
import { useContext, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { blueprint, user } from "@prisma/client";
import { Link, useLocation, useNavigate } from "react-router";
import DSPCover, { DSPProduct } from "../DSPCover";
import { CopyOutlined, DownOutlined, LikeOutlined } from "@ant-design/icons";
import { Building, Collection, Product } from "~/services/blueprint.server";
import type { TagDef } from "~/utils/blueprint-tag";
import { tagColor, tagPreset } from "../TagPicker";
import { TagIcon } from "../TagPicker/icons";
import { ResponsePromise, replaceSearchParam, request } from "~/utils/api";
import { useLocale } from "~/utils/i18n";
import copy from "copy-to-clipboard";
import { icons } from "antd/es/image/PreviewGroup";
import { buildEditorUrl } from "~/utils/editor";
import { listTheme } from "~/utils/antd-theme";
import { UserContext } from "~/context-manager";

export type tag = {
  item_id: number;
  name?: string;
  icon_path?: string;
};
export type BlueprintItem = blueprint & {
  user: user;
  tags: tag[];
  like_count: number;
  collection_collect: number;
  // 文字标签定义（服务端解析好），key 在 blueprint.tag 上
  tag_defs?: TagDef[];
} & {
  pic: string;
  src_pic_list?: string[];
  buildings?: Building[];
  products?: Product[];
  collections?: Collection[];
};

const BlueprintList: React.FC<{
  loader: {
    list: BlueprintItem[];
    total: number;
    sort?: string;
    keyword?: string;
    currentPage?: number;
    tags?: tag[];
    // 当前选中的文字标签（定义）和搜索面板可选的标签
    selectedTags?: TagDef[];
    tagPanel?: { system: TagDef[]; user: TagDef[] };
    view?: "cover" | "tag_view" | "product_view" | "game_view";
  };
  sortButton?: React.ReactElement[];
}> = ({ loader, sortButton }) => {
  // 筛选行标签 chip 的未选中态要用根主题的明暗 token（这段在嵌套的 listConfig 之外）
  const { token } = theme.useToken();
  const [visibleTagPanel, setVisibleTagPanel] = useState(false);
  const [selectTags, setTags] = useState<tag[]>(loader.tags ? loader.tags : []);
  const [selectTextTags, setSelectTextTags] = useState<TagDef[]>(
    loader.selectedTags ? loader.selectedTags : []
  );
  // URL 里的 tag 变了（比如点卡片上的标签）要同步到本地选中状态，否则选择框还停在旧值。
  // loader 是服务端数据，客户端导航后才有新值。按 React 推荐做法在 render 期间
  // 对比上一次的值来调整 state，不用 effect。比较 key 序列而不是数组引用（每次 loader 都是新数组）。
  const loaderTagKeys = (loader.selectedTags ?? []).map((d) => d.key).join("\u0001");
  const [prevLoaderTagKeys, setPrevLoaderTagKeys] = useState(loaderTagKeys);
  if (prevLoaderTagKeys !== loaderTagKeys) {
    setPrevLoaderTagKeys(loaderTagKeys);
    setSelectTextTags(loader.selectedTags ?? []);
  }
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [form] = Form.useForm();
  const keywordInput = useRef<InputRef>(null);
  const locale = useLocale();
  const [expand, setExpand] = useState(false);
  const location = useLocation();
  const uLocale = "/" + locale;
  // 文字标签的选/取消：筛选行和选择面板共用。选完立刻搜。
  const toggleTextTag = (d: TagDef) => {
    const has = selectTextTags.some((x) => x.key === d.key);
    const next = has ? selectTextTags.filter((x) => x.key !== d.key) : [...selectTextTags, d];
    setSelectTextTags(next);
    navigate({
      search: replaceSearchParam(location.search, {
        keyword: keywordInput.current?.input?.value || "",
        tags: selectTags.map((v) => v.item_id),
        tag: next.map((x) => x.key).join(","),
        page: 1,
      }),
    });
  };
  // 三处搜索（回车 / 搜索按钮）统一走这里，参数口径一处维护
  const doSearch = () => {
    navigate({
      search: replaceSearchParam(location.search, {
        keyword: keywordInput.current?.input?.value || "",
        tags: selectTags.map((v) => v.item_id),
        tag: selectTextTags.map((d) => d.key).join(","),
        page: 1,
      }),
    });
  };
  const { darkMode } = useContext(UserContext);
  const listConfig = listTheme(darkMode == "dark");

  return (
    <div className="flex flex-col gap-3 flex-auto">
      <Card bodyStyle={{ padding: "10px" }}>
        <Form
          form={form}
          layout="horizontal"
          labelCol={{ span: 2 }}
          wrapperCol={{ span: 20 }}
          initialValues={{
            sort: loader.sort,
            keyword: loader.keyword,
            view: loader.view,
          }}
        >
          <Form.Item label={t("sort_by")} name="sort" className="!mb-2">
            <Radio.Group
              size="small"
              buttonStyle="solid"
              onChange={(val) => {
                navigate({
                  search: replaceSearchParam(location.search, {
                    sort: val.target.value,
                  }),
                });
              }}
            >
              {sortButton && sortButton}
              <Radio.Button value="latest">{t("latest")}</Radio.Button>
              {loader.tags && loader.tags.length && (
                <Radio.Button value="product_sort">
                  {t("product_sort")}
                </Radio.Button>
              )}
              <Radio.Button value="latest_update">
                {t("latest_update")}
              </Radio.Button>
              <Radio.Button value="copy">{t("most_copy")}</Radio.Button>
              <Radio.Button value="like">{t("most_like")}</Radio.Button>
              <Radio.Button value="collection">
                {t("most_collect")}
              </Radio.Button>
            </Radio.Group>
          </Form.Item>
          {/* 搜索行：关键字 + 产物/标签选择 + 搜索按钮。不能用 Form.Item 包整行——
              里面的 Radio/Select 的 value 会被 antd Form 当成 keyword 字段的值注入 */}
          <div className="flex flex-row items-start mb-2">
            <div
              className="shrink-0 text-right pr-2"
              style={{ width: "8.33%", lineHeight: "32px" }}
            >
              {t("search")}
            </div>
            <div className="flex flex-row gap-3 flex-1">
              <Input
                defaultValue={loader.keyword}
                placeholder={t("search_by_keyword")}
                className="!w-1/4"
                ref={keywordInput}
                onKeyUp={(e) => {
                  if (e.key === "Enter") {
                    doSearch();
                  }
                }}
              />
              {/* 产物筛选：点开游戏配方面板选产物。文字标签在下面「标签」行直接点，不在这里 */}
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
                  // 选完立刻搜
                  const next = selectTags.some((t) => t.item_id == val.item_id)
                    ? selectTags
                    : [...selectTags, val];
                  navigate({
                    search: replaceSearchParam(location.search, {
                      keyword: keywordInput.current?.input?.value || "",
                      tags: next.map((v) => v.item_id),
                      tag: selectTextTags.map((d) => d.key).join(","),
                      page: 1,
                    }),
                  });
                }}
              >
                <div className="w-1/2" onClick={() => setVisibleTagPanel(true)}>
                  <Select
                    className="w-full py-1"
                    mode="multiple"
                    placeholder={t("search_by_tags")}
                    open={false}
                    value={selectTags.map((tag) => tag.item_id)}
                    tagRender={(props) => {
                      const item = selectTags.find(
                        (tag) => tag.item_id == props.value
                      );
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
                          onClose={() => {
                            setTags((prevTags) => {
                              return prevTags.filter(
                                (tag) => tag.item_id != item.item_id
                              );
                            });
                            const next = selectTags.filter((t) => t.item_id != item.item_id);
                            navigate({
                              search: replaceSearchParam(location.search, {
                                tags: next.map((v) => v.item_id),
                                page: 1,
                              }),
                            });
                          }}
                        >
                          {item.name}
                        </Tag>
                      );
                    }}
                  />
                </div>
              </RecipePanel>
              <Button type="primary" onClick={doSearch}>
                {t("search")}
              </Button>
              <Button
                style={{ display: "none" }}
                type="link"
                onClick={() => {
                  setExpand(!expand);
                }}
                icon={<DownOutlined rotate={expand ? 180 : 0} />}
              >
                {t("expand")}
              </Button>
            </div>
          </div>
          <Form.Item name="view" label={t("view")} className="!mb-2">
            <Radio.Group
              size="small"
              buttonStyle="solid"
              onChange={(val) => {
                navigate({
                  search: replaceSearchParam(location.search, {
                    view: val.target.value,
                  }),
                });
              }}
            >
              <Radio.Button value="cover">{t("cover")}</Radio.Button>
              <Radio.Button value="tag_view">{t("tag_view")}</Radio.Button>
              {loader.tags && loader.tags.length && (
                <Radio.Button value="product_view">
                  {t("product_view")}
                </Radio.Button>
              )}
              <Radio.Button value="game_view">{t("game_view")}</Radio.Button>
            </Radio.Group>
          </Form.Item>
          {/* 标签筛选：直接铺在筛选表单最后一行，点一下就筛。两个标签不值得藏进下拉 */}
          <Form.Item label={t("blueprint_tags_text")} className="!mb-2">
            <div className="flex flex-row flex-wrap gap-2 items-center">
              {loader.tagPanel?.system.map((d) => {
                const checked = selectTextTags.some((x) => x.key === d.key);
                return (
                  <Tag.CheckableTag
                    key={d.key}
                    checked={checked}
                    onChange={() => toggleTextTag(d)}
                    className="px-3 py-0.5 text-sm border"
                    style={
                      checked
                        ? { background: tagColor(d), color: "#fff", borderColor: tagColor(d) }
                        : // 未选中：边框/文字跟 antd 明暗 token 走（原来硬编码浅色值，深色模式下黑底黑字）
                          { borderColor: token.colorBorder, color: token.colorText }
                    }
                  >
                    <TagIcon icon={d.icon} /> {t("tag_" + d.key, { defaultValue: d.name })}
                  </Tag.CheckableTag>
                );
              })}

            </div>
          </Form.Item>
        </Form>
      </Card>
      <Card>
        <ConfigProvider
          theme={listConfig}
        >
          <List
            className="blueprint-list"
            grid={{
              gutter: 16,
              column: 4,
              xs: 1,
              sm: 1,
              md: 2,
              lg: 2,
              xl: 4,
              xxl: 5,
            }}
            dataSource={loader.list}
            pagination={{
              total: loader.total,
              pageSize: 40,
              current: loader.currentPage,
              itemRender(page, type, element) {
                if (type === "page") {
                  return (
                    <Link
                      to={{
                        search: replaceSearchParam(location.search, { page }),
                      }}
                    >
                      {page}
                    </Link>
                  );
                }
                return element;
              },
            }}
            renderItem={(item) => {
              let view: any;
              if (loader.view === "tag_view") {
                view = (
                  <DSPCover
                    tags={item.tags}
                    style={{
                      width: "270px",
                      height: 200,
                    }}
                  />
                );
              } else if (loader.view === "game_view") {
                view = (
                  <DSPCover
                    icons={item.icons}
                    style={{
                      width: "270px",
                      height: 200,
                    }}
                  />
                );
              } else if (loader.view === "product_view") {
                view = (
                  <DSPProduct
                    item={item.products}
                    style={{
                      width: "270px",
                      height: 200,
                    }}
                  />
                );
              } else {
                if (item.pic) {
                  view = (
                    <LazyLoadImage
                      style={{
                        height: "200px",
                        borderRadius: 0,
                        objectFit: "contain",
                      }}
                      height={"200px"}
                      width={"100%"}
                      src={item.pic}
                    />
                  );
                } else {
                  view = (
                    <DSPCover
                      icons={item.icons}
                      tags={item.tags}
                      style={{
                        width: "270px",
                        height: 200,
                      }}
                    />
                  );
                }
              }
              return (
                <List.Item className="!flex !justify-center">
                  <Card
                    style={{ width: "270px", overflow: "hidden" }}
                    cover={
                      <div className="relative">
                        <Link to={uLocale + "/blueprint/" + item.id}>
                          {view}
                        </Link>
                        <Button
                          size="small"
                          className="!absolute right-2 top-2"
                          href={buildEditorUrl(item.id)}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {t("preview")}
                        </Button>
                      </div>
                    }
                    bodyStyle={{
                      padding: "12px",
                    }}
                  >
                    <List.Item.Meta
                      title={
                        <Link to={uLocale + "/blueprint/" + item.id}>
                          {item.title}
                        </Link>
                      }
                      description={
                        <Typography.Text type="secondary" ellipsis>
                          {item.description}
                        </Typography.Text>
                      }
                    />
                    {item.tag_defs && item.tag_defs.length > 0 && (
                      <div className="flex flex-row gap-1 mt-1 flex-wrap">
                        {item.tag_defs.map((d) => (
                          <Link
                            key={d.key}
                            to={{
                              search: replaceSearchParam(location.search, {
                                tag: d.key,
                                page: 1,
                              }),
                            }}
                          >
                            <Tag
                              icon={<TagIcon icon={d.icon} />}
                              color={tagPreset(d)}
                              className="!mr-0"
                            >
                              {t("tag_" + d.key, { defaultValue: d.name })}
                            </Tag>
                          </Link>
                        ))}
                      </div>
                    )}
                    <div className="flex flex-row justify-between mt-2">
                      <div>
                        <Link to={uLocale + "/user/" + item.user.id}>
                          <Typography.Text type="secondary">
                            {item.user.username}
                          </Typography.Text>
                        </Link>
                      </div>
                      <div>
                        <Typography.Text
                          type="secondary"
                          className="cursor-pointer"
                          onClick={async () => {
                            message.info(t("loading..."));
                            const resp = await request("/web-api/blueprint/:id", {
                              method: "GET",
                              search: "action=copy",
                              params: {
                                id: item.id,
                              },
                            });
                            if (resp.status != 200) {
                              message.error(t("error"));
                              return;
                            }
                            const data = (await resp.json()) as {
                              blueprint: blueprint;
                            };
                            copy(data.blueprint.blueprint);
                            message.success(t("copy_success"));
                          }}
                        >
                          <CopyOutlined /> {item.copy_count}
                        </Typography.Text>
                        <Divider type="vertical" />
                        <Typography.Text type="secondary">
                          <LikeOutlined /> {item.like_count}
                        </Typography.Text>
                      </div>
                    </div>
                  </Card>
                </List.Item>
              );
            }}
          />
        </ConfigProvider>
      </Card>
    </div>
  );
};

export default BlueprintList;
