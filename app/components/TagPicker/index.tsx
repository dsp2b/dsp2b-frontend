// 文字标签的选择面板：一列可选标签（带 icon）+ 搜索框 + 可选的「输入新名字创建」。
//
// 列表页搜索、详情页编辑都用这一个组件。
// 受控：value 是已选标签定义数组，onChange 回传新的定义数组。
// 「allowCreate」开了才显示自由输入创建（搜索场景不建新标签，只有编辑蓝图时才建）。
// 「systemLocked」开了系统标签只显示已选状态、不可切换（系统标签由识别逻辑决定）。
// 「showSystem」关掉不列系统标签。
// 颜色分两套：可勾选的 CheckableTag 选中态用实色（tagColor，深浅模式都一样）；
// 只读 Tag 用 antd 预设色（tagPreset），由 antd 按明暗算法配淡底同色字。

import { useRequest } from "~/utils/api";
import { Divider, Input, Tag, Typography, message, theme } from "antd";
import { SearchOutlined, PlusOutlined } from "@ant-design/icons";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  SYSTEM_TAGS,
  SYSTEM_TAG_KEYS,
  isValidUserTagName,
  type TagDef,
} from "~/utils/blueprint-tag";
import { TagIcon } from "./icons";

export type TagPanelData = {
  system: TagDef[];
  user: TagDef[];
};

// 标签显示颜色：有定义用定义的色，没有的用默认
export const tagColor = (d: Pick<TagDef, "color" | "kind">) =>
  d.color || (d.kind === "system" ? "#722ed1" : "default");

// 只读 Tag 用的 antd 预设色：系统标签有 preset 就用（antd 按明暗算法配色，深色模式下是淡底同色字，
// 不会像实色背景那样刺眼）；用户标签没 preset，回退到 color（可能为空 = 默认样式）
export const tagPreset = (d: Pick<TagDef, "color" | "preset" | "kind">) =>
  d.preset || d.color || "default";

type Props = {
  value: TagDef[];
  onChange: (next: TagDef[]) => void;
  // 新建用户标签：把名字变成定义（服务端 upsert 由调用方在提交时做，这里只管 UI 状态）
  onCreate?: (name: string) => Promise<TagDef | null>;
  allowCreate?: boolean;
  max?: number;
  systemLocked?: boolean;
  showSystem?: boolean;
  style?: React.CSSProperties;
};

const TagPickerPanel: React.FC<Props> = ({
  value,
  onChange,
  onCreate,
  allowCreate = false,
  max = 10,
  systemLocked = false,
  showSystem = true,
  style,
}) => {
  const { t } = useTranslation();
  const { token } = theme.useToken();
  const [keyword, setKeyword] = useState("");
  const [creating, setCreating] = useState(false);
  // 搜索面板数据走 web-api/blueprint? action=tag_panel（和 recipe_panel 同一个 resource route）。
  // 只在挂载时拉一次；useRequest 返回的对象每次 render 都是新引用，不放进依赖里。
  const panel = useRequest<TagPanelData>("/web-api/blueprint");
  useEffect(() => {
    panel
      .submit({ method: "GET", search: "action=tag_panel" })
      .success((data) => panel.setData(data));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const selectedKeys = useMemo(() => new Set(value.map((v) => v.key)), [value]);
  const full = value.length >= max;

  const toggle = (d: TagDef) => {
    if (selectedKeys.has(d.key)) {
      onChange(value.filter((v) => v.key !== d.key));
      return;
    }
    if (full) {
      message.warning(t("tag_limit", { max }));
      return;
    }
    onChange([...value, d]);
  };

  const kw = keyword.trim().toLowerCase();
  // 搜索时已选的始终保留可见（否则输个词已选的就不见了，像被取消了一样）
  const match = (d: TagDef) =>
    !kw ||
    selectedKeys.has(d.key) ||
    d.name.toLowerCase().includes(kw) ||
    d.key.toLowerCase().includes(kw);

  // 一个扁平列表，不分「系统 / 社区」两区：系统标签在前，用户标签在后。
  // systemLocked 时系统标签只列已选的（未选的反正不可选，列出来反而误导）。
  const userTags = panel.data?.user || [];
  const all = useMemo<TagDef[]>(() => {
    const sys = showSystem ? SYSTEM_TAG_KEYS.map((k) => SYSTEM_TAGS[k]) : [];
    const sysShown = systemLocked
      ? sys.filter((d) => selectedKeys.has(d.key))
      : sys;
    return [...sysShown, ...userTags].filter(match);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showSystem, systemLocked, userTags, kw, selectedKeys]);

  // 输入了关键词、列表里没有同名、且允许新建 → 显示「创建」
  const trimmed = keyword.trim();
  const exists = all.some((d) => d.name === trimmed);
  const canCreate =
    allowCreate && kw.length > 0 && isValidUserTagName(trimmed) && !exists;

  const create = async () => {
    if (!onCreate || !canCreate) return;
    setCreating(true);
    try {
      const d = await onCreate(trimmed);
      if (d) {
        setKeyword("");
        if (!selectedKeys.has(d.key) && !full) onChange([...value, d]);
      }
    } finally {
      setCreating(false);
    }
  };

  return (
    <div style={{ width: 420, maxWidth: "90vw", ...style }}>
      <Input
        size="small"
        prefix={<SearchOutlined />}
        placeholder={t("search_tag_placeholder")}
        value={keyword}
        onChange={(e) => setKeyword(e.target.value)}
        onPressEnter={create}
        suffix={
          canCreate ? (
            <Typography.Link onClick={create} disabled={creating}>
              <PlusOutlined /> {t("create_tag")}
            </Typography.Link>
          ) : null
        }
        allowClear
      />
      <div className="flex flex-row flex-wrap gap-1.5 mt-2">
        {all.map((d) => {
          const checked = selectedKeys.has(d.key);
          // 锁定的系统标签：只展示已选状态
          if (systemLocked && d.kind === "system") {
            return (
              <Tag key={d.key} color={tagPreset(d)} className="px-2 py-0.5 !mr-0">
                <TagIcon icon={d.icon} /> {d.name}
              </Tag>
            );
          }
          return (
            <Tag.CheckableTag
              key={d.key}
              checked={checked}
              onChange={() => toggle(d)}
              className="px-2 py-0.5 text-sm border"
              style={
                checked
                  ? { background: tagColor(d), color: "#fff", borderColor: tagColor(d) }
                  : // 未选中：边框/文字跟 antd 明暗 token 走，深色模式下有轮廓、不刺眼
                    { borderColor: token.colorBorder, color: token.colorText }
              }
            >
              <TagIcon icon={d.icon} /> {d.name}
            </Tag.CheckableTag>
          );
        })}
        {all.length === 0 && (
          <Typography.Text type="secondary" className="text-xs">
            {t("no_match_tag")}
          </Typography.Text>
        )}
      </div>
      {allowCreate && (
        <>
          <Divider className="!my-2" />
          <Typography.Text type="secondary" className="text-xs">
            {t("tag_create_hint")}
          </Typography.Text>
        </>
      )}
    </div>
  );
};

export default TagPickerPanel;
