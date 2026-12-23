import type { ReactNode } from "react";
import { cn } from "cn";

/**
 * 桌面端左侧筛选栏，父元素必须是 flex。不单独滚动：Mac 默认隐藏滚动条，藏在里面的筛选没人知道。
 * 比窗口高时跟着整页滚，滚到自己的底部就停住（靠底部对齐的 sticky）；
 * 比窗口矮时由最小高度撑到页头下沿，效果是一直贴在页头下面。
 */
export function FilterSidebar({
  label,
  className,
  children,
}: {
  label: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <aside
      aria-label={label}
      className={cn(
        "sticky bottom-0 hidden min-h-[calc(100dvh-5rem)] shrink-0 flex-col gap-6 self-end pb-6 min-[75rem]:flex",
        className
      )}
    >
      {children}
    </aside>
  );
}
