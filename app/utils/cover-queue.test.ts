import test from "node:test";
import assert from "node:assert/strict";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  claimNextPendingJob,
  defaultCoverQueueRoot,
  enqueueCover,
  estimateBuildingCoverage,
  getCoverQueueStatus,
  hashBlueprintCode,
  processCoverJob,
  readBackfillCursor,
  readFailureRecord,
  recoverProcessingJobs,
  removeCover,
  writeBackfillCursor,
  type CoverBlueprintState,
} from "./cover-queue.ts";
import { layoutKey, putObject, statObject } from "./storage.server.ts";

const ID_1 = "65f000000000000000000001";
const ID_2 = "65f000000000000000000002";

async function makeTempEnv() {
  const base = await fsp.mkdtemp(path.join(os.tmpdir(), "dsp2b-cover-queue-"));
  const queueRoot = path.join(base, "cover-jobs");
  const storageRoot = path.join(base, "data");
  return {
    base,
    queueRoot,
    storageRoot,
    cleanup: () => fsp.rm(base, { recursive: true, force: true }),
  };
}

test("enqueueCover：原子写入单文件，新任务覆盖同蓝图旧任务，异常不向外抛错", async () => {
  const env = await makeTempEnv();
  try {
    await enqueueCover(ID_1, "BLUEPRINT:v1", { root: env.queueRoot, now: () => 1000 });
    await enqueueCover(ID_1, "BLUEPRINT:v2", { root: env.queueRoot, now: () => 2000 });

    const pendingDir = path.join(env.queueRoot, "pending");
    const files = await fsp.readdir(pendingDir);
    assert.deepEqual(files, [`${ID_1}.json`]);

    const claimed = await claimNextPendingJob(env.queueRoot, 3000);
    assert.ok(claimed.job);
    assert.equal(claimed.job.id, ID_1);
    assert.equal(claimed.job.codeHash, hashBlueprintCode("BLUEPRINT:v2"));

    // 传入已哈希的 codeHash 保持幂等
    const preHashed = hashBlueprintCode("BLUEPRINT:v3");
    await enqueueCover(ID_2, preHashed, { root: env.queueRoot, now: () => 3000 });
    const claimed2 = await claimNextPendingJob(env.queueRoot, 3000);
    assert.equal(claimed2.job?.codeHash, preHashed);

    // 非法 ID 或不可写目录均不抛错
    await assert.doesNotReject(() => enqueueCover("not-an-object-id", "BLUEPRINT:x", { root: env.queueRoot }));
    const blockedRoot = path.join(env.base, "file-not-dir");
    await fsp.writeFile(blockedRoot, "x");
    await assert.doesNotReject(() => enqueueCover(ID_1, "BLUEPRINT:x", { root: blockedRoot }));
  } finally {
    await env.cleanup();
  }
});

test("最多重试 3 次且间隔递增，第 3 次失败后落盘可读失败记录且不再重复", async () => {
  const env = await makeTempEnv();
  try {
    let now = 10_000;
    const delays = [5_000, 15_000];
    await enqueueCover(ID_1, "BLUEPRINT:fail", { root: env.queueRoot, now: () => now });

    const bp: CoverBlueprintState = { id: ID_1, blueprint: "BLUEPRINT:fail", no_layout: false };
    const failingRender = async () => {
      throw new Error("editor timeout");
    };

    // 第 1 次失败 -> 等待 5_000ms
    const c1 = await claimNextPendingJob(env.queueRoot, now);
    assert.ok(c1.job);
    const o1 = await processCoverJob(c1.job, {
      getBlueprint: async () => bp,
      render: failingRender,
      root: env.queueRoot,
      storageRoot: env.storageRoot,
      now: () => now,
      retryDelaysMs: delays,
    });
    assert.equal(o1.status, "retry");
    assert.equal(o1.attempts, 1);
    assert.equal(o1.nextAttemptAt, 15_000);

    // 间隔未到时不会被领走
    const tooEarly = await claimNextPendingJob(env.queueRoot, 14_999);
    assert.equal(tooEarly.job, null);
    assert.equal(tooEarly.nextReadyAt, 15_000);

    // 第 2 次失败 -> 等待 15_000ms（大于第一次的 5_000ms）
    now = 15_000;
    const c2 = await claimNextPendingJob(env.queueRoot, now);
    assert.ok(c2.job);
    const o2 = await processCoverJob(c2.job, {
      getBlueprint: async () => bp,
      render: failingRender,
      root: env.queueRoot,
      storageRoot: env.storageRoot,
      now: () => now,
      retryDelaysMs: delays,
    });
    assert.equal(o2.status, "retry");
    assert.equal(o2.attempts, 2);
    assert.equal(o2.nextAttemptAt, 30_000);
    assert.ok(o2.nextAttemptAt - 15_000 > o1.nextAttemptAt - 10_000);

    // 第 3 次失败 -> 进入 failed
    now = 30_000;
    const c3 = await claimNextPendingJob(env.queueRoot, now);
    assert.ok(c3.job);
    const o3 = await processCoverJob(c3.job, {
      getBlueprint: async () => bp,
      render: failingRender,
      root: env.queueRoot,
      storageRoot: env.storageRoot,
      now: () => now,
      retryDelaysMs: delays,
    });
    assert.equal(o3.status, "failed");
    assert.equal(o3.attempts, 3);

    const record = await readFailureRecord(ID_1, env.queueRoot);
    assert.ok(record);
    assert.equal(record.id, ID_1);
    assert.equal(record.attempts, 3);
    assert.match(record.reason, /editor timeout/);
    assert.equal(record.failedAt, 30_000);

    // 不再有待处理任务
    const c4 = await claimNextPendingJob(env.queueRoot, 1_000_000);
    assert.equal(c4.job, null);

    const status = await getCoverQueueStatus(env.queueRoot);
    assert.equal(status.pending, 0);
    assert.equal(status.processing, 0);
    assert.equal(status.failed, 1);
    assert.equal(status.lastFailures[0]?.id, ID_1);
  } finally {
    await env.cleanup();
  }
});

test("重启恢复：崩溃遗留的 processing 任务会被重新领走；已完成任务不会重复", async () => {
  const env = await makeTempEnv();
  try {
    await enqueueCover(ID_1, "BLUEPRINT:crashed", { root: env.queueRoot, now: () => 1000 });
    await enqueueCover(ID_2, "BLUEPRINT:done", { root: env.queueRoot, now: () => 1001 });

    // 领走 ID_1 模拟崩溃（留在 processing）
    const c1 = await claimNextPendingJob(env.queueRoot, 2000);
    assert.equal(c1.job?.id, ID_1);

    // 领走 ID_2 并正常完成
    const c2 = await claimNextPendingJob(env.queueRoot, 2000);
    assert.equal(c2.job?.id, ID_2);
    const doneRes = await processCoverJob(c2.job!, {
      getBlueprint: async () => ({ id: ID_2, blueprint: "BLUEPRINT:done", no_layout: false }),
      render: async () => ({ buffer: Buffer.from("webp-bytes"), coverage: 0.12 }),
      root: env.queueRoot,
      storageRoot: env.storageRoot,
      now: () => 2500,
    });
    assert.equal(doneRes.status, "stored");
    assert.ok(await statObject(layoutKey(ID_2), env.storageRoot));

    // 重启恢复
    const recovered = await recoverProcessingJobs(env.queueRoot, 2500);
    assert.equal(recovered, 1);

    // 只有 ID_1 被重新领走，已完成的 ID_2 不再出现
    const after1 = await claimNextPendingJob(env.queueRoot, 3000);
    assert.equal(after1.job?.id, ID_1);
    const after2 = await claimNextPendingJob(env.queueRoot, 3000);
    assert.equal(after2.job, null);
  } finally {
    await env.cleanup();
  }
});

test("入库前校验：渲染期间代码变更/删除/no_layout 时旧渲染结果不写入", async () => {
  const env = await makeTempEnv();
  try {
    // 1. 渲染期间代码变更，旧图不能覆盖新图
    await putObject(layoutKey(ID_1), Buffer.from("existing-new-img"), env.storageRoot);
    await enqueueCover(ID_1, "BLUEPRINT:old", { root: env.queueRoot, now: () => 1000 });
    const c1 = await claimNextPendingJob(env.queueRoot, 1000);
    assert.ok(c1.job);

    let currentCode = "BLUEPRINT:old";
    const o1 = await processCoverJob(c1.job, {
      getBlueprint: async () => ({ id: ID_1, blueprint: currentCode, no_layout: false }),
      render: async () => {
        // 模拟渲染期间用户更新了蓝图代码
        currentCode = "BLUEPRINT:new";
        return { buffer: Buffer.from("stale-old-img"), coverage: 0.2 };
      },
      root: env.queueRoot,
      storageRoot: env.storageRoot,
    });
    assert.equal(o1.status, "skipped");
    assert.equal(o1.reason, "stale");
    const saved = await fsp.readFile(path.join(env.storageRoot, "dsp2b", layoutKey(ID_1)), "utf8");
    assert.equal(saved, "existing-new-img");

    // 2. 渲染期间蓝图被删除，不写入
    await enqueueCover(ID_2, "BLUEPRINT:del", { root: env.queueRoot, now: () => 1000 });
    const c2 = await claimNextPendingJob(env.queueRoot, 1000);
    let exists = true;
    const o2 = await processCoverJob(c2.job!, {
      getBlueprint: async () => (exists ? { id: ID_2, blueprint: "BLUEPRINT:del", no_layout: false } : null),
      render: async () => {
        exists = false;
        return { buffer: Buffer.from("ghost-img"), coverage: 0.2 };
      },
      root: env.queueRoot,
      storageRoot: env.storageRoot,
    });
    assert.equal(o2.status, "skipped");
    assert.equal(o2.reason, "deleted");
    assert.equal(await statObject(layoutKey(ID_2), env.storageRoot), null);

    // 3. 渲染期间 no_layout 设为 true，不写入且清理旧图
    await putObject(layoutKey(ID_2), Buffer.from("old-img"), env.storageRoot);
    await enqueueCover(ID_2, "BLUEPRINT:nl", { root: env.queueRoot, now: () => 2000 });
    const c3 = await claimNextPendingJob(env.queueRoot, 2000);
    let noLayout = false;
    const o3 = await processCoverJob(c3.job!, {
      getBlueprint: async () => ({ id: ID_2, blueprint: "BLUEPRINT:nl", no_layout: noLayout }),
      render: async () => {
        noLayout = true;
        return { buffer: Buffer.from("should-not-save"), coverage: 0.2 };
      },
      root: env.queueRoot,
      storageRoot: env.storageRoot,
    });
    assert.equal(o3.status, "skipped");
    assert.equal(o3.reason, "no_layout");
    assert.equal(await statObject(layoutKey(ID_2), env.storageRoot), null);
  } finally {
    await env.cleanup();
  }
});

test("过于稀疏（< 1%）：记为 too sparse、不存图，并删除旧代码的旧图", async () => {
  const env = await makeTempEnv();
  try {
    await putObject(layoutKey(ID_1), Buffer.from("older-code-img"), env.storageRoot);
    await enqueueCover(ID_1, "BLUEPRINT:sparse", { root: env.queueRoot, now: () => 1000 });
    const c = await claimNextPendingJob(env.queueRoot, 1000);
    assert.ok(c.job);

    const outcome = await processCoverJob(c.job, {
      getBlueprint: async () => ({ id: ID_1, blueprint: "BLUEPRINT:sparse", no_layout: false }),
      render: async () => ({ buffer: Buffer.from("sparse-img"), coverage: 0.002 }),
      root: env.queueRoot,
      storageRoot: env.storageRoot,
      now: () => 5000,
    });
    assert.equal(outcome.status, "too_sparse");
    assert.equal(await statObject(layoutKey(ID_1), env.storageRoot), null);

    const record = await readFailureRecord(ID_1, env.queueRoot);
    assert.ok(record);
    assert.equal(record.reason, "too sparse");
    assert.equal(record.failedAt, 5000);

    // 不再重试
    const next = await claimNextPendingJob(env.queueRoot, 999_999);
    assert.equal(next.job, null);
  } finally {
    await env.cleanup();
  }
});

test("removeCover：同时删除布局图与各状态任务文件", async () => {
  const env = await makeTempEnv();
  try {
    await putObject(layoutKey(ID_1), Buffer.from("img"), env.storageRoot);
    await enqueueCover(ID_1, "BLUEPRINT:x", { root: env.queueRoot });

    await removeCover(ID_1, { root: env.queueRoot, storageRoot: env.storageRoot });

    assert.equal(await statObject(layoutKey(ID_1), env.storageRoot), null);
    const status = await getCoverQueueStatus(env.queueRoot);
    assert.equal(status.pending, 0);
    assert.equal(status.processing, 0);
    assert.equal(status.failed, 0);

    // 重复删除不报错
    await assert.doesNotReject(() =>
      removeCover(ID_1, { root: env.queueRoot, storageRoot: env.storageRoot })
    );
  } finally {
    await env.cleanup();
  }
});

test("backfill cursor 读写与清空", async () => {
  const env = await makeTempEnv();
  try {
    assert.equal(await readBackfillCursor(env.queueRoot), null);
    await writeBackfillCursor(ID_1, env.queueRoot);
    assert.equal(await readBackfillCursor(env.queueRoot), ID_1);
    await writeBackfillCursor(null, env.queueRoot);
    assert.equal(await readBackfillCursor(env.queueRoot), null);
  } finally {
    await env.cleanup();
  }
});

test("estimateBuildingCoverage：区分纯背景与建筑像素", () => {
  const w = 20;
  const h = 10;
  const rgba = new Uint8ClampedArray(w * h * 4);
  // 全透明宇宙背景 + 星球背光暗缘 (#121c2a) + 星球受光面 (#2d445f)
  for (let i = 0; i < w * h; i++) {
    if (i < 50) {
      rgba[i * 4 + 3] = 0;
    } else if (i < 100) {
      rgba[i * 4] = 18;
      rgba[i * 4 + 1] = 28;
      rgba[i * 4 + 2] = 42;
      rgba[i * 4 + 3] = 255;
    } else {
      rgba[i * 4] = 45;
      rgba[i * 4 + 1] = 68;
      rgba[i * 4 + 2] = 95;
      rgba[i * 4 + 3] = 255;
    }
  }
  assert.equal(estimateBuildingCoverage(rgba, w, h), 0);

  // 放 10 个明显建筑像素（占 10/200 = 5%）
  for (let i = 100; i < 110; i++) {
    rgba[i * 4] = 230;
    rgba[i * 4 + 1] = 170;
    rgba[i * 4 + 2] = 60;
    rgba[i * 4 + 3] = 255;
  }
  assert.equal(estimateBuildingCoverage(rgba, w, h), 0.05);
});

test("总让进程崩溃的任务：恢复时计入次数，第 3 次后写失败记录，不无限重试", async () => {
  const env = await makeTempEnv();
  try {
    await enqueueCover(ID_1, "BLUEPRINT:crash", { root: env.queueRoot, now: () => 1000 });
    for (const expected of [1, 1, 0]) {
      const c = await claimNextPendingJob(env.queueRoot, 2000);
      assert.ok(c.job);
      assert.equal(await recoverProcessingJobs(env.queueRoot, 2000), expected);
    }
    assert.equal((await claimNextPendingJob(env.queueRoot, 9e9)).job, null);
    const rec = await readFailureRecord(ID_1, env.queueRoot);
    assert.equal(rec?.attempts, 3);
    assert.equal(rec?.reason, "worker interrupted");
  } finally {
    await env.cleanup();
  }
});

test("defaultCoverQueueRoot 在未设 COVER_JOBS_DIR 时跟随 STORAGE_ROOT", () => {
  const prevJobs = process.env.COVER_JOBS_DIR;
  const prevStorage = process.env.STORAGE_ROOT;
  delete process.env.COVER_JOBS_DIR;
  process.env.STORAGE_ROOT = "/custom/vol";
  try {
    assert.equal(defaultCoverQueueRoot(), "/custom/vol/cover-jobs");
  } finally {
    if (prevJobs === undefined) delete process.env.COVER_JOBS_DIR;
    else process.env.COVER_JOBS_DIR = prevJobs;
    if (prevStorage === undefined) delete process.env.STORAGE_ROOT;
    else process.env.STORAGE_ROOT = prevStorage;
  }
});
