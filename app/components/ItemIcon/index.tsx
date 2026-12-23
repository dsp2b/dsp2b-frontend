import { startTransition, useEffect, useRef, useState } from "react";
import { cn } from "cn";
import { useLocale } from "~/utils/i18n";
import { itemIconPath, itemName } from "~/utils/item-name";

export interface ItemIconProps {
  id: number;
  size?: number;
  iconPath?: string;
  alt?: string;
  className?: string;
}

/**
 * 游戏物品图标：在浅色和深色主题下都带深色底板，保证浅色图标可见；
 * 缺少图片或加载失败时显示中性占位。
 */
export function ItemIcon({
  id,
  size = 24,
  iconPath,
  alt,
  className,
}: ItemIconProps) {
  const locale = useLocale();
  const resolvedPath = iconPath ?? itemIconPath(id);
  const src = resolvedPath ? `/images/${resolvedPath}.png` : undefined;
  const resolvedAlt = alt !== undefined ? alt : itemName(id, locale);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    // 图片可能在页面激活前就已加载失败，此时不会再触发 error；
    // 放进 startTransition，避免在水合提交期同步重绘。
    const img = imgRef.current;
    if (src && img?.complete && img.naturalWidth === 0) {
      startTransition(() => setFailedSrc(src));
    }
  }, [src]);

  const showPlaceholder = !src || failedSrc === src;

  return (
    <span
      data-slot="item-icon"
      data-item-id={id}
      data-placeholder={showPlaceholder || undefined}
      style={{ width: size, height: size }}
      className={cn("item-icon-box", className)}
    >
      {showPlaceholder ? (
        <span
          role={resolvedAlt ? "img" : undefined}
          aria-label={resolvedAlt || undefined}
          aria-hidden={resolvedAlt ? undefined : true}
          className="size-1/2 rounded-xs bg-muted-foreground/40"
        />
      ) : (
        <img
          ref={imgRef}
          src={src}
          alt={resolvedAlt}
          width={size}
          height={size}
          loading="lazy"
          decoding="async"
          onError={() => startTransition(() => setFailedSrc(src))}
          className="size-full object-contain select-none"
        />
      )}
    </span>
  );
}

export default ItemIcon;
