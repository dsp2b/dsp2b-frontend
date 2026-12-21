// 标签用的自定义 SVG 图标，沿用 app/utils/icon.tsx 的封装方式（antd Icon component）。
// 系统标签各自一个专属图形；用户标签没有专属图标，用通用标签图形。
// 全部 24×24 viewBox、currentColor 填充，跟着 Tag 的文字颜色走。

import Icon from "@ant-design/icons";
import type { CustomIconComponentProps } from "@ant-design/icons/lib/components/Icon";
import type { TagIcon as TagIconName } from "~/utils/blueprint-tag";

// 仙术：一道饱满的闪电 + 两颗星芒 —— 「法术 / 机制漏洞」的感觉
export function XianshuIcon(props: Partial<CustomIconComponentProps>) {
  return (
    <Icon
      component={() => (
        <svg
          fill="currentColor"
          {...props}
          style={{ height: "1.1em", width: "1.1em" }}
          viewBox="0 0 24 24"
        >
          <path d="M13.5 1L4 13.5h6L9 23l10-13h-6.5L13.5 1zm-1.2 3.6l-1 6.4h4.2l-4.6 6 1-6H7.6l4.7-6.4z" />
          <path d="M19.8 2.6l.6 1.8 1.8.6-1.8.6-.6 1.8-.6-1.8-1.8-.6 1.8-.6.6-1.8z" />
          <path d="M4 16l.5 1.5L6 18l-1.5.5L4 20l-.5-1.5L2 18l1.5-.5L4 16z" />
        </svg>
      )}
    />
  );
}

// 一塔一物：左边一座物流塔（粗塔身 + 顶盖 + 塔口），右边一个产物立方体 —— 「一个塔供料产一种东西」
export function YitaYiwuIcon(props: Partial<CustomIconComponentProps>) {
  return (
    <Icon
      component={() => (
        <svg
          fill="currentColor"
          {...props}
          style={{ height: "1.1em", width: "1.1em" }}
          viewBox="0 0 24 24"
        >
          {/* 塔顶盖 */}
          <path d="M6.5 1.5L11 5H2l4.5-3.5z" />
          {/* 塔身 */}
          <path d="M3 6h7v12H3V6zm2 2v8h3V8H5z" />
          {/* 塔底座 */}
          <path d="M1 19h11v2.5H1V19z" />
          {/* 产物立方体（等轴） */}
          <path d="M17.5 9.5l5.5 3v6l-5.5 3-5.5-3v-6l5.5-3zm0 2.3l-3.3 1.8 3.3 1.8 3.3-1.8-3.3-1.8zm-3.8 3.3v3l3 1.6v-3l-3-1.6zm7.6 0l-3 1.6v3l3-1.6v-3z" />
        </svg>
      )}
    />
  );
}

// 黑盒：一个等轴立方体盒子，内部左侧小方块（原料）→ 右侧大方块（成品），中间一支箭头
export function HeiheIcon(props: Partial<CustomIconComponentProps>) {
  return (
    <Icon
      component={() => (
        <svg
          fill="currentColor"
          {...props}
          style={{ height: "1.1em", width: "1.1em" }}
          viewBox="0 0 24 24"
        >
          {/* 盒子（等轴立方体，粗轮廓） */}
          <path d="M12 1.5L22 6.5v11L12 22.5 2 17.5v-11l10-5zm0 2.6L4.5 7.6 12 11.2l7.5-3.6L12 4.1zM4.3 9.5v7.3l6.7 3.3v-7.3L4.3 9.5zm15.4 0l-6.7 3.3v7.3l6.7-3.3V9.5z" />
          {/* 原料小方块 */}
          <path d="M6.8 13.4l1.8.9v1.8l-1.8-.9v-1.8z" />
          {/* 成品大方块 */}
          <path d="M14.6 12.8l3.4 1.7v3.4l-3.4 1.7-3.4-1.7v-3.4l3.4-1.7z" />
        </svg>
      )}
    />
  );
}

// 通用标签（用户标签）：标签轮廓 + 中心点
export function UserTagIcon(props: Partial<CustomIconComponentProps>) {
  return (
    <Icon
      component={() => (
        <svg
          fill="currentColor"
          {...props}
          style={{ height: "1.1em", width: "1.1em" }}
          viewBox="0 0 24 24"
        >
          <path d="M2 3h8.6a2 2 0 011.4.6l9.4 9.4a2 2 0 010 2.8l-5.6 5.6a2 2 0 01-2.8 0l-9.4-9.4A2 2 0 013 10.6V3h-1zm2 2v5.6l9.4 9.4 5.6-5.6L9.6 5H4z" />
          <path d="M7.5 9.5a1.5 1.5 0 100-3 1.5 1.5 0 000 3z" />
        </svg>
      )}
    />
  );
}

// 按标签定义里的 icon 名分发到对应 SVG
export function TagIcon({ icon, className }: { icon: TagIconName; className?: string }) {
  switch (icon) {
    case "xianshu":
      return <XianshuIcon className={className} />;
    case "yita_yiwu":
      return <YitaYiwuIcon className={className} />;
    case "heihe":
      return <HeiheIcon className={className} />;
    default:
      return <UserTagIcon className={className} />;
  }
}
