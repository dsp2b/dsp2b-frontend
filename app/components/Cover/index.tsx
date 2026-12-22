import { type CSSProperties, startTransition, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CoverIcons, CoverSource } from "~/utils/cover";
import { BUILDING_ICON_PATHS } from "./buildingIcons";
import { ICON_LAYOUTS, type IconSlotIndex, type IconSlotSpec } from "./iconLayouts";

// 封面在深浅色主题下均使用深色底，蓝图图标封面沿用游戏蓝色底
const PICTURE_COVER_BG = "#0b1220";
const ICON_COVER_BG = "#246cb9";
// 图标原图为 80px，详情页限制绘制尺寸避免放大到模糊
const DETAIL_ICON_MAX_PX = 80;
const DETAIL_ICON_STAGE_MAX_PX = 160;

export type CoverSize = "card" | "detail" | "thumb";

export interface CoverProps {
  sources: readonly CoverSource[];
  title: string;
  className?: string;
  size?: CoverSize;
  decorative?: boolean;
  priority?: boolean;
}

const SLOT_KEYS: readonly (`Icon${IconSlotIndex}`)[] = [
  "Icon0",
  "Icon1",
  "Icon2",
  "Icon3",
  "Icon4",
  "Icon5",
];

function getIconPath(icons: CoverIcons, slot: IconSlotIndex): string | undefined {
  return icons[SLOT_KEYS[slot]]?.IconPath || undefined;
}

function getBuildingIconPath(source: Extract<CoverSource, { kind: "building" }>): string | undefined {
  return source.icon_path || BUILDING_ICON_PATHS[source.item_id];
}

function isRenderableSource(source: CoverSource): boolean {
  if (source.kind === "image") {
    return source.url.length > 0;
  }
  if (source.kind === "icons") {
    const layout = ICON_LAYOUTS[source.icons.Layout];
    if (!layout) {
      return false;
    }
    return layout.some((spec) => Boolean(getIconPath(source.icons, spec.slot)));
  }
  if (source.kind === "building") {
    return Boolean(getBuildingIconPath(source));
  }
  return true;
}

function computeSourcesKey(sources: readonly CoverSource[]): string {
  return sources
    .map((s) => {
      if (s.kind === "image") return `img:${s.source}:${s.url}`;
      if (s.kind === "icons") {
        const paths = SLOT_KEYS.map((k) => s.icons[k]?.IconPath ?? "").join(",");
        return `icons:${s.icons.Layout}:${paths}`;
      }
      if (s.kind === "building") return `bld:${s.item_id}:${s.icon_path ?? ""}`;
      return "empty";
    })
    .join("|");
}

function slotStyle(spec: IconSlotSpec, capPx: boolean): CSSProperties {
  const style: CSSProperties = {
    position: "absolute",
    width: `${spec.width}%`,
    height: "auto",
  };
  if (capPx) {
    style.maxWidth = `${DETAIL_ICON_MAX_PX}px`;
  }
  const tx = spec.centerX !== undefined ? "-50%" : "0";
  const ty = spec.centerY !== undefined ? "-50%" : "0";
  if (spec.centerX !== undefined) {
    style.left = `${spec.centerX}%`;
  } else if (spec.left !== undefined) {
    style.left = `${spec.left}%`;
  } else if (spec.right !== undefined) {
    style.right = `${spec.right}%`;
  }

  if (spec.centerY !== undefined) {
    style.top = `${spec.centerY}%`;
  } else if (spec.top !== undefined) {
    style.top = `${spec.top}%`;
  } else if (spec.bottom !== undefined) {
    style.bottom = `${spec.bottom}%`;
  }

  if (tx !== "0" || ty !== "0") {
    style.transform = `translate(${tx}, ${ty})`;
  }
  return style;
}

function CoverIconsView({
  icons,
  size,
  priority,
  onAllFailed,
}: {
  icons: CoverIcons;
  size: CoverSize;
  priority: boolean;
  onAllFailed: () => void;
}) {
  const entries = useMemo(() => {
    const specs = ICON_LAYOUTS[icons.Layout] ?? [];
    return specs
      .map((spec, idx) => ({
        key: `${spec.slot}-${idx}`,
        spec,
        iconPath: getIconPath(icons, spec.slot),
      }))
      .filter((entry): entry is { key: string; spec: IconSlotSpec; iconPath: string } =>
        Boolean(entry.iconPath)
      );
  }, [icons]);

  const [failedKeys, setFailedKeys] = useState<ReadonlySet<string>>(() => new Set());
  const imgRefs = useRef<Record<string, HTMLImageElement | null>>({});

  function markFailed(key: string) {
    setFailedKeys((prev) => {
      if (prev.has(key)) return prev;
      const next = new Set(prev);
      next.add(key);
      return next;
    });
  }

  // 处理水合前就已加载失败的图标
  useEffect(() => {
    const broken: string[] = [];
    for (const entry of entries) {
      const img = imgRefs.current[entry.key];
      if (img && img.complete && img.naturalWidth === 0) {
        broken.push(entry.key);
      }
    }
    if (broken.length > 0) {
      startTransition(() => {
        for (const key of broken) markFailed(key);
      });
    }
  }, [entries]);

  useEffect(() => {
    if (entries.length > 0 && failedKeys.size >= entries.length) {
      onAllFailed();
    }
  }, [entries.length, failedKeys.size, onAllFailed]);

  const isDetail = size === "detail";

  return (
    <div
      className="flex h-full w-full items-center justify-center"
      style={{ backgroundColor: ICON_COVER_BG }}
    >
      <div
        className="relative aspect-[3/2] w-full"
        style={isDetail ? { maxWidth: `${DETAIL_ICON_STAGE_MAX_PX}px` } : undefined}
      >
        {entries.map((entry) => {
          if (failedKeys.has(entry.key)) {
            return null;
          }
          return (
            <img
              key={entry.key}
              ref={(el) => {
                imgRefs.current[entry.key] = el;
              }}
              src={`/images/${entry.iconPath}.png`}
              alt=""
              loading={priority ? "eager" : "lazy"}
              fetchPriority={priority ? "high" : undefined}
              decoding="async"
              className="block select-none object-contain"
              style={slotStyle(entry.spec, isDetail)}
              onError={() => markFailed(entry.key)}
            />
          );
        })}
      </div>
    </div>
  );
}

export function Cover({
  sources,
  title,
  className = "",
  size = "card",
  decorative = false,
  priority = false,
}: CoverProps) {
  const effectiveSources: readonly CoverSource[] =
    sources.length > 0 ? sources : [{ kind: "empty" }];
  const sourcesKey = computeSourcesKey(effectiveSources);

  const [state, setState] = useState<{ key: string; index: number }>({
    key: sourcesKey,
    index: 0,
  });
  const startIndex = state.key === sourcesKey ? state.index : 0;

  let activeIndex = startIndex;
  while (
    activeIndex < effectiveSources.length - 1 &&
    !isRenderableSource(effectiveSources[activeIndex])
  ) {
    activeIndex += 1;
  }
  const current = effectiveSources[activeIndex] ?? { kind: "empty" as const };
  const imgRef = useRef<HTMLImageElement | null>(null);

  const advance = useCallback(() => {
    setState((prev) => {
      const currentIdx = prev.key === sourcesKey ? prev.index : 0;
      const nextIdx = Math.min(Math.max(currentIdx, activeIndex) + 1, effectiveSources.length - 1);
      if (prev.key === sourcesKey && nextIdx === prev.index) {
        return prev;
      }
      return { key: sourcesKey, index: nextIdx };
    });
  }, [sourcesKey, activeIndex, effectiveSources.length]);

  // 图片在 React 水合完成前就加载失败时不会再触发 onError，挂载后补检一次
  useEffect(() => {
    const img = imgRef.current;
    if (img && img.complete && img.naturalWidth === 0) {
      startTransition(() => {
        advance();
      });
    }
  }, [sourcesKey, activeIndex, advance]);

  const containerClass = `relative aspect-[3/2] w-full overflow-hidden ${className}`.trim();
  const isDetail = size === "detail";

  if (current.kind === "image") {
    return (
      <div className={containerClass} style={{ backgroundColor: PICTURE_COVER_BG }}>
        <img
          key={`${sourcesKey}:${activeIndex}`}
          ref={imgRef}
          src={current.url}
          alt={decorative ? "" : title}
          loading={priority ? "eager" : "lazy"}
          fetchPriority={priority ? "high" : undefined}
          decoding="async"
          className="block h-full w-full object-cover"
          onError={advance}
        />
      </div>
    );
  }

  if (current.kind === "icons") {
    return (
      <div
        className={containerClass}
        style={{ backgroundColor: ICON_COVER_BG }}
        role={decorative ? undefined : "img"}
        aria-label={decorative ? undefined : title}
        aria-hidden={decorative ? true : undefined}
      >
        <CoverIconsView
          key={`${sourcesKey}:${activeIndex}`}
          icons={current.icons}
          size={size}
          priority={priority}
          onAllFailed={advance}
        />
      </div>
    );
  }

  if (current.kind === "building") {
    const iconPath = getBuildingIconPath(current);
    if (iconPath) {
      return (
        <div
          className={`${containerClass} flex items-center justify-center`}
          style={{ backgroundColor: PICTURE_COVER_BG }}
        >
          <img
            key={`${sourcesKey}:${activeIndex}`}
            ref={imgRef}
            src={`/images/${iconPath}.png`}
            alt={decorative ? "" : title}
            loading={priority ? "eager" : "lazy"}
            fetchPriority={priority ? "high" : undefined}
            decoding="async"
            className="block h-auto w-[42%] select-none object-contain"
            style={isDetail ? { maxWidth: `${DETAIL_ICON_MAX_PX}px` } : undefined}
            onError={advance}
          />
        </div>
      );
    }
  }

  return (
    <div
      className={`${containerClass} flex items-center justify-center`}
      style={{ backgroundColor: PICTURE_COVER_BG }}
      role={decorative ? undefined : "img"}
      aria-label={decorative ? undefined : title}
      aria-hidden={decorative ? true : undefined}
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        aria-hidden="true"
        className={
          size === "thumb"
            ? "h-5 w-5 text-white/25"
            : "h-10 w-10 text-white/25"
        }
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M12 3 4 7.5v9L12 21l8-4.5v-9L12 3Z"
        />
        <path strokeLinecap="round" strokeLinejoin="round" d="M12 12 4 7.5M12 12l8-4.5M12 12v9" />
      </svg>
    </div>
  );
}

export default Cover;
