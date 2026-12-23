import test from "node:test";
import assert from "node:assert/strict";
import { CoverWorkerLock, WORKER_LOCK_TTL_MS } from "./cover-worker-lock.ts";

const DB_URL = process.env.DSP2B_TEST_DATABASE_URL;

test(
  "布局图服务的单实例锁（真实 MongoDB）：同时只有一个持有，释放或到期后别人才能接手",
  { skip: !DB_URL && "未设置 DSP2B_TEST_DATABASE_URL" },
  async (t) => {
    const { PrismaClient } = await import("@prisma/client");
    const prisma = new PrismaClient({ datasourceUrl: DB_URL });
    const clear = () => prisma.$runCommandRaw({ delete: "worker_lock", deletes: [{ q: {}, limit: 0 }] });
    t.after(async () => {
      await clear();
      await prisma.$disconnect();
    });
    await clear();

    let now = 1_000_000;
    const locks = Array.from({ length: 5 }, () => new CoverWorkerLock(prisma as never, () => now));
    const results = await Promise.all(locks.map((lock) => lock.acquire()));
    assert.equal(results.filter(Boolean).length, 1, "同时抢只有一个成功");
    const holder = locks[results.indexOf(true)];
    const other = locks[results.indexOf(false)];

    // 持有者续期后，按续期的时间算到期
    now += WORKER_LOCK_TTL_MS - 1;
    assert.equal(await holder.acquire(), true);
    now += WORKER_LOCK_TTL_MS;
    assert.equal(await other.acquire(), false);

    // 崩溃：不再续期，到期后被接手，原来的持有者拿不回去，也不能误删别人的锁
    now += 1;
    assert.equal(await other.acquire(), true);
    assert.equal(await holder.acquire(), false);
    await holder.release();
    assert.equal(await holder.acquire(), false);

    // 正常退出：立刻能接手
    await other.release();
    assert.equal(await holder.acquire(), true);
  }
);
