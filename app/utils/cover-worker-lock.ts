import crypto from "node:crypto";

// 只用到这一个方法，测试里可以换成假的
type RawCommandClient = {
  $runCommandRaw(command: Record<string, unknown>): Promise<unknown>;
};

const LOCK_ID = "cover-worker";
export const WORKER_LOCK_TTL_MS = 60_000;

/**
 * 布局图服务的单实例锁，记在 MongoDB 里。同时有两个在跑时，后启动的会把前一个正在画的任务
 * 当成崩溃遗留的重新排队。持有者定期 renew；进程崩溃后 TTL 到期，别的实例才能接手。
 */
export class CoverWorkerLock {
  readonly owner = crypto.randomUUID();
  private readonly client: RawCommandClient;
  private readonly now: () => number;

  constructor(client: RawCommandClient, now: () => number = Date.now) {
    this.client = client;
    this.now = now;
  }

  /** 取得或续期，被别的实例占着时返回 false */
  async acquire(): Promise<boolean> {
    const now = this.now();
    try {
      // 被占用时条件匹配不到，upsert 会插入同一个 _id，由主键冲突拒绝，整个判断是原子的
      const result = (await this.client.$runCommandRaw({
        update: "worker_lock",
        updates: [
          {
            q: { _id: LOCK_ID, $or: [{ owner: this.owner }, { expires_at: { $lt: now } }] },
            u: { $set: { owner: this.owner, expires_at: now + WORKER_LOCK_TTL_MS } },
            upsert: true,
          },
        ],
      })) as { n?: number; writeErrors?: { code?: number; errmsg?: string }[] };
      const error = result.writeErrors?.[0];
      if (error && error.code !== 11000) {
        throw new Error(`worker lock: ${error.errmsg}`);
      }
      return !error && result.n === 1;
    } catch (e) {
      if (/E11000|duplicate key/i.test(String((e as Error)?.message))) {
        return false;
      }
      throw e;
    }
  }

  async release(): Promise<void> {
    await this.client.$runCommandRaw({
      delete: "worker_lock",
      deletes: [{ q: { _id: LOCK_ID, owner: this.owner }, limit: 1 }],
    });
  }
}
