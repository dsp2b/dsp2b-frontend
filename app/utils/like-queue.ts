export type LikeState = { liked: boolean; count: number };

/**
 * 点赞的乐观更新与串行同步：点击立即改变显示，同一时间只有一个请求，
 * 请求途中又点了就在它返回后补发最终状态，不会因为乱序和显示不一致。
 * 一个队列只对应一个蓝图或蓝图集；换对象时要新建，否则会用新对象的状态去改旧对象。
 */
export function createLikeQueue(options: {
  liked: boolean;
  count: number;
  /** 返回 null 表示成功，否则返回失败原因（可以是空串） */
  send: (liked: boolean) => Promise<string | null>;
  onChange: (state: LikeState) => void;
}) {
  const { send, onChange } = options;
  let confirmed = options.liked;
  let desired = options.liked;
  // 除自己以外的点赞数
  let others = options.count - (options.liked ? 1 : 0);
  let flushing = false;

  const emit = () =>
    onChange({ liked: desired, count: others + (desired ? 1 : 0) });

  // 返回值同 send：失败时已恢复到服务端确认过的状态
  const set = async (target: boolean): Promise<string | null> => {
    desired = target;
    emit();
    if (flushing) return null;
    flushing = true;
    try {
      while (desired !== confirmed) {
        const sending = desired;
        const error = await send(sending);
        if (error !== null) {
          desired = confirmed;
          emit();
          return error;
        }
        confirmed = sending;
      }
      return null;
    } finally {
      flushing = false;
    }
  };

  return {
    toggle: () => set(!desired),
    /** 登录后继续点赞用：已经点过的保持不变，不会被取消 */
    like: () => (confirmed ? Promise.resolve(null) : set(true)),
    /** 页面数据刷新后对齐；还有请求没返回时以用户的点击为准 */
    sync(liked: boolean, count: number) {
      if (flushing) return;
      confirmed = liked;
      desired = liked;
      others = count - (liked ? 1 : 0);
      emit();
    },
  };
}
