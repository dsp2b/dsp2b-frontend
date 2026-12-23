import { useContext, useEffect, useState } from "react";
import { usePendingAction, useRequireLogin } from "~/components/auth";
import { notify } from "~/components/layout/notify";
import { UserContext } from "~/context-manager";
import { createLikeQueue } from "~/utils/like-queue";
import { sendJson } from "~/utils/send-json";

/** 点赞逻辑，详情页按钮和列表卡片共用。所在组件必须按 id 写 key，换对象时重建 */
export function useLike({
  kind,
  id,
  liked,
  count,
  failedText,
}: {
  kind: "blueprint" | "collection";
  id: string;
  liked: boolean;
  count: number;
  failedText: string;
}) {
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
          `/web-api/${kind}/${encodeURIComponent(id)}`,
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
      notify.error(error || failedText);
    }
  };

  // 同一页可能有几十个点赞按钮，登录后要继续的操作按对象区分
  const pendingKind = `like:${kind}:${id}`;
  usePendingAction(pendingKind, () => {
    void queue.like().then(report);
  });

  const toggle = () => {
    if (!user) {
      requireLogin({ kind: pendingKind }, { preset: "like" });
      return;
    }
    void queue.toggle().then(report);
  };

  return { state, toggle };
}
