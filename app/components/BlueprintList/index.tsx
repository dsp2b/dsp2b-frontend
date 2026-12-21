import type React from "react";
import { useLocation } from "react-router";
import type { blueprint, user } from "@prisma/client";
import type {
  BlueprintCardData,
  BlueprintListResult,
  Building,
  Collection,
  Product,
} from "~/services/blueprint.server";
import type { TagDef } from "~/utils/blueprint-tag";
import { parseListQuery, type ListScope, type ListSort } from "~/utils/list-query";
import { BlueprintResults } from "./BlueprintResults";
import { BlueprintCompareTable } from "./BlueprintCompareTable";

export { BlueprintResults, BlueprintCompareTable };
export type { BlueprintResultsProps } from "./BlueprintResults";

// 保留旧类型导出，避免尚未重构的详情/发布/蓝图集/用户页破坏类型检查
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
  tag_defs?: TagDef[];
} & {
  pic: string;
  src_pic_list?: string[];
  buildings?: Building[];
  products?: Product[];
  collections?: Collection[];
};

/**
 * 兼容旧蓝图集页和用户页的薄包装：接受原有 { loader, sortButton } 参数，
 * 内部转交给新的 <BlueprintResults>，让这两页即刻用上新卡片与对比视图。
 */
const BlueprintList: React.FC<{
  loader: Partial<BlueprintListResult> & {
    list: BlueprintCardData[] | BlueprintItem[];
    total: number;
  };
  sortButton?: React.ReactElement[];
}> = ({ loader, sortButton }) => {
  const location = useLocation();
  const hasTitleSort = Boolean(sortButton && sortButton.length > 0);
  const scope: ListScope = hasTitleSort ? "collection" : "user";

  const query =
    loader.query ?? parseListQuery(new URLSearchParams(location.search), scope);
  const pageSize = loader.pageSize ?? 40;
  const totalPages =
    loader.totalPages ?? Math.max(1, Math.ceil((loader.total || 0) / pageSize));

  const data: BlueprintListResult = {
    list: loader.list as BlueprintCardData[],
    total: loader.total ?? 0,
    pageSize,
    currentPage: loader.currentPage ?? query.page,
    totalPages,
    query,
    sort: query.sort,
    keyword: query.keyword,
    view: query.view,
    selectedTags: loader.selectedTags ?? [],
  };

  const sorts: ListSort[] | undefined = hasTitleSort
    ? [
        ...(query.items.length > 0 ? (["product_sort"] as ListSort[]) : []),
        "title",
        "latest",
        "latest_update",
        "copy",
        "like",
        "collection",
      ]
    : undefined;

  return (
    <div className="ui-root">
      <BlueprintResults data={data} scope={scope} sorts={sorts} />
    </div>
  );
};

export default BlueprintList;
