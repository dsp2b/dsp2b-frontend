import { useContext, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ThumbsUpIcon } from "lucide-react";
import { cn } from "cn";
import { usePendingAction, useRequireLogin } from "~/components/auth";
import { notify } from "~/components/layout/notify";
import { Button } from "~/components/ui/button";
import { UserContext } from "~/context-manager";
import { formatCount } from "~/utils/card-summary";
import { useLocale } from "~/utils/i18n";
import { createLikeQueue } from "~/utils/like-queue";
import { sendJson } from "~/utils/send-json";

// 两个页面各自的接口、登录后要继续的操作、文字和样式
const TARGETS = {
  blueprint: {
    path: "/web-api/blueprint/",
    pendingKind: "detail_like",
    idKey: "blueprintId",
    namespace: "detail",
    className: "px-2",
    likedClassName: "border-primary bg-primary/15 text-primary",
  },
  collection: {
    path: "/web-api/collection/",
    pendingKind: "collection_like",
    idKey: "collectionId",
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
  const { user } = useContext(UserContext);
  const requireLogin = useRequireLogin();

  const [state, setState] = useState({ liked, count });
  const [queue] = useState(() =>
    createLikeQueue({
      liked,
      count,
      onChange: setState,
      send: async (like) => {
        const reply = await sendJson<{ code?: number; msg?: string }>(
          target.path + encodeURIComponent(id),
          "POST",
          { action: "like", like }
        );
        return reply?.code === 0 ? null : (reply?.msg ?? "");
      },
    })
  );
  useEffect(() => queue.sync(liked, count), [queue, liked, count]);

  const report = (error: string | null) => {
    if (error !== null) {
      notify.error(error || t("like_failed"));
    }
  };

  const handleClick = () => {
    if (!user) {
      requireLogin(
        { kind: target.pendingKind, payload: { [target.idKey]: id } },
        { preset: "like" }
      );
      return;
    }
    void queue.toggle().then(report);
  };

  usePendingAction<Record<string, string>>(target.pendingKind, (payload) => {
    if (payload?.[target.idKey] !== id) return;
    void queue.like().then(report);
  });

  return (
    <Button
      type="button"
      variant="outline"
      aria-pressed={state.liked}
      aria-label={state.liked ? t("liked") : t("like")}
      onClick={handleClick}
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
