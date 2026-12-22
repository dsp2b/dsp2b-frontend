import { startTransition, useEffect, useId, useRef, useState } from "react";
import { planetAvatar } from "~/utils/planet-avatar";

export type UserAvatarProps = {
  id: string;
  src?: string | null;
  size?: number;
  className?: string;
  label?: string;
};

type PlanetProps = {
  id: string;
  clipId: string;
  size: number;
  className?: string;
  label?: string;
};

function PlanetAvatar({ id, clipId, size, className, label }: PlanetProps) {
  const p = planetAvatar(id);
  const [main, dark, light] = p.colors;
  const { y } = p;
  const bodies = [
    <>
      <path d={`M0 ${26 + y}h100v11H0zM0 ${50 + y}h100v7H0z`} fill={dark} />
      <path d={`M0 ${40 + y}h100v5H0z`} fill={light} />
    </>,
    <>
      <circle cx={40 + y} cy={40} r={7} fill={dark} />
      <circle cx={60} cy={56 - y} r={5} fill={dark} />
      <circle cx={44} cy={62} r={4} fill={dark} />
      <circle cx={64 - y} cy={38} r={3} fill={light} />
    </>,
    <>
      <path d={`M10 ${44 + y}q20-14 40 0t40 0v50H10z`} fill={dark} />
      <path d={`M10 ${58 + y}q20-10 40 0t40 0v40H10z`} fill={light} />
    </>,
    <>
      <circle cx={62 - y} cy={42} r={21} fill={light} />
      <circle cx={66 - y} cy={38} r={12} fill={main} />
    </>,
  ];

  return (
    <svg
      viewBox="0 0 100 100"
      width={size}
      height={size}
      className={[
        "block shrink-0 overflow-hidden rounded-full",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
      style={{ width: size, height: size }}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <defs>
        <clipPath id={clipId}>
          <circle cx="50" cy="50" r={p.clipRadius} />
        </clipPath>
      </defs>
      <rect width="100" height="100" fill={p.background} />
      <g transform={`rotate(${p.rotate} 50 50)`}>
        {p.ring ? (
          <ellipse
            cx="50"
            cy="50"
            rx="42"
            ry="12"
            fill="none"
            stroke={light}
            strokeWidth="5"
          />
        ) : null}
        <g clipPath={`url(#${clipId})`}>
          <rect width="100" height="100" fill={main} />
          {bodies[p.texture]}
        </g>
        {p.ring ? (
          <path
            d="M8 50a42 12 0 0084 0"
            fill="none"
            stroke={light}
            strokeWidth="5"
          />
        ) : (
          <circle cx="87" cy="38" r="5" fill={light} />
        )}
      </g>
    </svg>
  );
}

type UploadedProps = {
  id: string;
  src: string;
  clipId: string;
  size: number;
  className?: string;
  label?: string;
};

function UploadedAvatar({
  id,
  src,
  clipId,
  size,
  className,
  label,
}: UploadedProps) {
  const [failed, setFailed] = useState(false);
  const imgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    // 图片可能在 hydration 前就已加载失败，此时不会再触发 error；
    // 用 startTransition 延后到提交后切换，避免在水合提交期同步触发布局回流。
    const img = imgRef.current;
    if (img && img.complete && img.naturalWidth === 0) {
      startTransition(() => setFailed(true));
    }
  }, [src]);

  if (failed) {
    return (
      <PlanetAvatar
        id={id}
        clipId={clipId}
        size={size}
        className={className}
        label={label}
      />
    );
  }

  return (
    <img
      ref={imgRef}
      src={src}
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
      className={["block shrink-0 rounded-full object-cover", className]
        .filter(Boolean)
        .join(" ")}
      style={{ width: size, height: size }}
      alt={label ?? ""}
      aria-hidden={label ? undefined : true}
      onError={() => startTransition(() => setFailed(true))}
    />
  );
}

export function UserAvatar({
  id,
  src,
  size = 34,
  className,
  label,
}: UserAvatarProps) {
  const rawId = useId();
  // 冒号等字符在 url(#id) 里不可靠，转成合法且仍唯一的 id
  const clipId = `planet-avatar-${rawId.replace(/[^a-zA-Z0-9_-]/g, "_")}`;

  if (src) {
    // key 让 src 变化时重置失败状态，重新尝试上传图
    return (
      <UploadedAvatar
        key={src}
        id={id}
        src={src}
        clipId={clipId}
        size={size}
        className={className}
        label={label}
      />
    );
  }

  return (
    <PlanetAvatar
      id={id}
      clipId={clipId}
      size={size}
      className={className}
      label={label}
    />
  );
}
