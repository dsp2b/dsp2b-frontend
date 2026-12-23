import { useTranslation } from "react-i18next";
import { ThumbsUpIcon } from "lucide-react";
import { cn } from "cn";
import { Button } from "~/components/ui/button";
import { formatCount } from "~/utils/card-summary";
import { useLocale } from "~/utils/i18n";
import { useLike } from "./use-like";

// 两个页面各自的文字和样式
const TARGETS = {
  blueprint: {
    namespace: "detail",
    className: "px-2",
    likedClassName: "border-primary bg-primary/15 text-primary",
  },
  collection: {
    namespace: "collection",
    className: "min-h-11 flex-1 gap-1.5 md:min-h-9",
    likedClassName:
      "border-primary bg-secondary text-secondary-foreground hover:bg-secondary/80",
  },
} as const;

/** 点赞按钮。使用处必须写 key={id}：换对象时重建，上一个对象没完成的请求才不会串过来 */
export function LikeButton({
  kind,
  id,
  liked,
  count,
}: {
  kind: keyof typeof TARGETS;
  id: string;
  liked: boolean;
  count: number;
}) {
  const target = TARGETS[kind];
  const { t } = useTranslation(target.namespace);
  const locale = useLocale();
  const { state, toggle } = useLike({ kind, id, liked, count, failedText: t("like_failed") });

  return (
    <Button
      type="button"
      variant="outline"
      aria-pressed={state.liked}
      aria-label={state.liked ? t("liked") : t("like")}
      onClick={toggle}
      className={cn(target.className, state.liked && target.likedClassName)}
    >
      <ThumbsUpIcon
        data-icon="inline-start"
        className={cn(state.liked && "fill-current")}
        aria-hidden="true"
      />
      <span className="font-[family-name:var(--font-num)] font-bold tabular-nums">
        {formatCount(state.count, locale)}
      </span>
    </Button>
  );
}
