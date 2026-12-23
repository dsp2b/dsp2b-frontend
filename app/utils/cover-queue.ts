import crypto from "node:crypto";
import fsp from "node:fs/promises";
import path from "node:path";
import { isLayoutTooSparse } from "./cover.ts";
import { layoutKey, putObject, removeObject } from "./storage.server.ts";

const OBJECT_ID_RE = /^[0-9a-fA-F]{24}$/;
const SHA256_HEX_RE = /^[0-9a-f]{64}$/;

export const MAX_COVER_ATTEMPTS = 3;
// 代码更长的蓝图不画，用图标封面。300 KB 的已经要占约 1.8 GB 内存，600 KB 的会把 2 GB 上限
// 挤满，整个服务卡住。线上 3064 张里有 111 张超过
export const MAX_RENDER_CODE_LENGTH = 300 * 1024;
// 重试间隔递增：第 1 次失败后等 10s，第 2 次失败后等 30s，第 3 次失败写入失败记录
export const DEFAULT_RETRY_DELAYS_MS: readonly number[] = [10_000, 30_000];

export function defaultStorageRoot(): string {
  return process.env.STORAGE_ROOT || "/data";
}

export function defaultCoverQueueRoot(): string {
  return process.env.COVER_JOBS_DIR || path.join(defaultStorageRoot(), "cover-jobs");
}

export type CoverJob = {
  id: string;
  codeHash: string;
  attempts: number;
  createdAt: number;
  updatedAt: number;
  nextAttemptAt: number;
  lastError?: string;
  /** 发布者，用来在多人之间轮流 */
  owner?: string;
  /** 给旧蓝图补图的任务，排在所有新发布的后面 */
  backfill?: boolean;
};

export type CoverFailureRecord = {
  id: string;
  codeHash: string;
  reason: string;
  attempts: number;
  failedAt: number;
  createdAt: number;
  coverage?: number;
};

export type CoverQueueStatus = {
  pending: number;
  processing: number;
  failed: number;
  lastFailures: CoverFailureRecord[];
};

export type CoverBlueprintState = {
  id: string;
  blueprint: string;
  no_layout?: boolean | null;
  pic_list?: readonly string[] | null;
};

export type CoverRenderResult = {
  buffer: Buffer;
  coverage: number;
};

export type ProcessCoverJobOutcome =
  | { status: "stored"; id: string; coverage: number }
  | { status: "skipped"; id: string; reason: "deleted" | "no_layout" | "uploaded" | "stale" }
  | { status: "too_large"; id: string }
  | { status: "too_sparse"; id: string; coverage: number }
  | { status: "retry"; id: string; attempts: number; nextAttemptAt: number; reason: string }
  | { status: "failed"; id: string; attempts: number; reason: string };

export function hashBlueprintCode(code: string): string {
  return crypto.createHash("sha256").update(code, "utf8").digest("hex");
}

function normalizeCodeHash(codeOrHash: string): string {
  return SHA256_HEX_RE.test(codeOrHash) ? codeOrHash : hashBlueprintCode(codeOrHash);
}

function pendingDir(root: string): string {
  return path.join(root, "pending");
}

function processingDir(root: string): string {
  return path.join(root, "processing");
}

function failedDir(root: string): string {
  return path.join(root, "failed");
}

function cursorFile(root: string): string {
  return path.join(root, "backfill-cursor.json");
}

async function writeJsonAtomic(filePath: string, data: unknown): Promise<void> {
  const dir = path.dirname(filePath);
  await fsp.mkdir(dir, { recursive: true });
  const tmp = `${filePath}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  await fsp.writeFile(tmp, JSON.stringify(data), "utf8");
  await fsp.rename(tmp, filePath);
}

/** 文件已存在时不覆盖：硬链接在目标存在时会失败，检查和写入之间没有空隙 */
async function writeJsonIfAbsent(filePath: string, data: unknown): Promise<void> {
  const tmp = `${filePath}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  await fsp.mkdir(path.dirname(filePath), { recursive: true });
  await fsp.writeFile(tmp, JSON.stringify(data), "utf8");
  try {
    await fsp.link(tmp, filePath);
  } catch (e: unknown) {
    if ((e as { code?: string } | null)?.code !== "EEXIST") {
      throw e;
    }
  } finally {
    await unlinkIfExists(tmp);
  }
}

async function unlinkIfExists(filePath: string): Promise<void> {
  try {
    await fsp.unlink(filePath);
  } catch (e: unknown) {
    const code = (e as { code?: string } | null)?.code;
    if (code === "ENOENT" || code === "ENOTDIR") {
      return;
    }
    throw e;
  }
}

async function fileExists(filePath: string): Promise<boolean> {
  try {
    await fsp.access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function listJsonFiles(dir: string): Promise<string[]> {
  try {
    const entries = await fsp.readdir(dir);
    return entries.filter((name) => name.endsWith(".json") && !name.includes(".tmp-"));
  } catch (e: unknown) {
    const code = (e as { code?: string } | null)?.code;
    if (code === "ENOENT" || code === "ENOTDIR") {
      return [];
    }
    throw e;
  }
}

async function readJsonSafe<T>(filePath: string): Promise<T | null> {
  try {
    const raw = await fsp.readFile(filePath, "utf8");
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

/**
 * 投递布局图渲染任务：每个蓝图一个文件，原子覆盖旧任务；永不向上抛错以免影响蓝图保存。
 */
export async function enqueueCover(
  id: string,
  codeOrHash: string,
  options?: { root?: string; now?: () => number; owner?: string }
): Promise<void> {
  try {
    if (!OBJECT_ID_RE.test(id) || typeof codeOrHash !== "string" || codeOrHash.length === 0) {
      return;
    }
    const root = options?.root ?? defaultCoverQueueRoot();
    const ts = (options?.now ?? Date.now)();
    const job: CoverJob = {
      id,
      codeHash: normalizeCodeHash(codeOrHash),
      attempts: 0,
      createdAt: ts,
      updatedAt: ts,
      nextAttemptAt: ts,
      ...(options?.owner ? { owner: options.owner } : {}),
    };
    await writeJsonAtomic(path.join(pendingDir(root), `${id}.json`), job);
    await unlinkIfExists(path.join(failedDir(root), `${id}.json`));
  } catch (e) {
    console.error("[cover-queue] enqueueCover failed:", e);
  }
}

/**
 * 删除蓝图时清理布局图文件与各状态的渲染任务。
 */
export async function removeCover(
  id: string,
  options?: { root?: string; storageRoot?: string }
): Promise<void> {
  if (!OBJECT_ID_RE.test(id)) {
    return;
  }
  const root = options?.root ?? defaultCoverQueueRoot();
  const storageRoot = options?.storageRoot ?? defaultStorageRoot();
  await Promise.all([
    removeObject(layoutKey(id), storageRoot).catch((e) => {
      console.error("[cover-queue] removeObject failed:", e);
    }),
    unlinkIfExists(path.join(pendingDir(root), `${id}.json`)).catch(() => {}),
    unlinkIfExists(path.join(processingDir(root), `${id}.json`)).catch(() => {}),
    unlinkIfExists(path.join(failedDir(root), `${id}.json`)).catch(() => {}),
  ]);
}

/**
 * 直接登记为处理中（批量补图用）：进程崩溃后能像普通任务一样恢复并计入次数。
 */
export async function startJob(
  job: CoverJob,
  root: string = defaultCoverQueueRoot()
): Promise<void> {
  await writeJsonAtomic(path.join(processingDir(root), `${job.id}.json`), job);
}

/**
 * 记一次失败：没到上限就放回 pending 等待重试，到了上限写入失败记录。
 */
async function recordFailedAttempt(
  job: CoverJob,
  reason: string,
  options: {
    root: string;
    ts: number;
    maxAttempts: number;
    delayFor: (attempts: number) => number;
  }
): Promise<ProcessCoverJobOutcome> {
  const { root, ts, maxAttempts, delayFor } = options;
  const attempts = job.attempts + 1;
  const procPath = path.join(processingDir(root), `${job.id}.json`);
  const pendPath = path.join(pendingDir(root), `${job.id}.json`);
  // 渲染期间同一蓝图又有新任务时，旧任务的结果不再重要
  const superseded = await fileExists(pendPath);

  if (attempts >= maxAttempts) {
    if (!superseded) {
      const record: CoverFailureRecord = {
        id: job.id,
        codeHash: job.codeHash,
        reason,
        attempts,
        failedAt: ts,
        createdAt: job.createdAt,
      };
      await writeJsonAtomic(path.join(failedDir(root), `${job.id}.json`), record);
    }
    await unlinkIfExists(procPath);
    return { status: "failed", id: job.id, attempts, reason };
  }

  const nextAttemptAt = ts + delayFor(attempts);
  await writeJsonIfAbsent(pendPath, {
    ...job,
    attempts,
    updatedAt: ts,
    nextAttemptAt,
    lastError: reason,
  });
  await unlinkIfExists(procPath);
  return { status: "retry", id: job.id, attempts, nextAttemptAt, reason };
}

/**
 * Worker 启动时恢复崩溃遗留的 processing 任务。崩溃也算一次尝试，
 * 否则一张总能让进程崩溃的蓝图会被无限重试。
 */
export async function recoverProcessingJobs(
  root: string = defaultCoverQueueRoot(),
  nowMs: number = Date.now()
): Promise<number> {
  let recovered = 0;
  for (const file of await listJsonFiles(processingDir(root))) {
    const src = path.join(processingDir(root), file);
    const job = await readJsonSafe<CoverJob>(src);
    if (!job || !OBJECT_ID_RE.test(job.id) || typeof job.codeHash !== "string") {
      await unlinkIfExists(src);
      continue;
    }
    const outcome = await recordFailedAttempt(job, "worker interrupted", {
      root,
      ts: nowMs,
      maxAttempts: MAX_COVER_ATTEMPTS,
      delayFor: () => 0,
    });
    if (outcome.status === "retry") {
      recovered += 1;
    }
  }
  return recovered;
}

/**
 * 领取一个已到执行时间的待处理任务，原子移动到 processing/。
 * 顺序：新发布的先于补旧图的；发布者之间轮流（最久没轮到的先来），有人一次发布上千张也不会
 * 堵住别人；同一个人按入队时间。served 记录每个发布者上次轮到的时间，由调用方保存。
 */
export async function claimNextPendingJob(
  root: string = defaultCoverQueueRoot(),
  nowMs: number = Date.now(),
  served: Map<string, number> = new Map()
): Promise<{ job: CoverJob | null; nextReadyAt: number | null }> {
  const pendDir = pendingDir(root);
  const procDir = processingDir(root);
  const files = await listJsonFiles(pendDir);
  if (files.length === 0) {
    return { job: null, nextReadyAt: null };
  }

  const ready: { file: string; job: CoverJob }[] = [];
  let nextReadyAt: number | null = null;

  const jobs = await Promise.all(
    files.map((file) => readJsonSafe<CoverJob>(path.join(pendDir, file)))
  );
  for (const [i, file] of files.entries()) {
    const job = jobs[i];
    if (!job || !OBJECT_ID_RE.test(job.id) || typeof job.codeHash !== "string") {
      await unlinkIfExists(path.join(pendDir, file));
      continue;
    }
    if (job.nextAttemptAt <= nowMs) {
      ready.push({ file, job });
    } else if (nextReadyAt === null || job.nextAttemptAt < nextReadyAt) {
      nextReadyAt = job.nextAttemptAt;
    }
  }

  if (ready.length === 0) {
    return { job: null, nextReadyAt };
  }

  const lastServed = (job: CoverJob) => (job.owner && served.get(job.owner)) || 0;
  ready.sort(
    (a, b) =>
      Number(a.job.backfill ?? false) - Number(b.job.backfill ?? false) ||
      lastServed(a.job) - lastServed(b.job) ||
      a.job.createdAt - b.job.createdAt ||
      a.job.id.localeCompare(b.job.id)
  );
  await fsp.mkdir(procDir, { recursive: true });

  for (const item of ready) {
    const src = path.join(pendDir, item.file);
    const dst = path.join(procDir, item.file);
    try {
      await fsp.rename(src, dst);
      if (item.job.owner) {
        served.set(item.job.owner, nowMs);
      }
      // 读取之后、移动之前可能又保存过一次，以移动过来的内容为准
      return { job: (await readJsonSafe<CoverJob>(dst)) ?? item.job, nextReadyAt };
    } catch (e: unknown) {
      if ((e as { code?: string } | null)?.code === "ENOENT") {
        continue;
      }
      throw e;
    }
  }

  return { job: null, nextReadyAt };
}

export async function processCoverJob(
  job: CoverJob,
  deps: {
    getBlueprint: (id: string) => Promise<CoverBlueprintState | null>;
    render: (bp: CoverBlueprintState) => Promise<CoverRenderResult>;
    root?: string;
    storageRoot?: string;
    now?: () => number;
    maxAttempts?: number;
    retryDelaysMs?: readonly number[];
  }
): Promise<ProcessCoverJobOutcome> {
  const root = deps.root ?? defaultCoverQueueRoot();
  const storageRoot = deps.storageRoot ?? defaultStorageRoot();
  const nowFn = deps.now ?? Date.now;
  const maxAttempts = deps.maxAttempts ?? MAX_COVER_ATTEMPTS;
  const retryDelays = deps.retryDelaysMs ?? DEFAULT_RETRY_DELAYS_MS;
  const procPath = path.join(processingDir(root), `${job.id}.json`);
  const failPath = path.join(failedDir(root), `${job.id}.json`);

  /** 不需要布局图时返回原因；停用布局图的顺便删掉旧图 */
  const skipReason = async (bp: CoverBlueprintState | null) => {
    if (!bp) return "deleted";
    if (bp.no_layout === true) {
      await removeObject(layoutKey(job.id), storageRoot);
      return "no_layout";
    }
    // 有上传图时用不到布局图。已有的不删：代码没变，删完上传图后还能直接用
    return bp.pic_list?.length ? "uploaded" : null;
  };

  // 渲染前校验，避免为用不到布局图的蓝图白费渲染时间
  const before = await deps.getBlueprint(job.id);
  const skipBefore = await skipReason(before);
  if (!before || skipBefore) {
    await unlinkIfExists(procPath);
    return { status: "skipped", id: job.id, reason: skipBefore ?? "deleted" };
  }
  const codeHash = hashBlueprintCode(before.blueprint);
  // 代码又改过：新任务还在排队就让它来画；没有新任务时直接画现在的代码，不能丢下不管
  if (
    codeHash !== job.codeHash &&
    (await fileExists(path.join(pendingDir(root), `${job.id}.json`)))
  ) {
    await unlinkIfExists(procPath);
    return { status: "skipped", id: job.id, reason: "stale" };
  }

  const recordFailure = (reason: string, coverage?: number) =>
    writeJsonAtomic(failPath, {
      id: job.id,
      codeHash,
      reason,
      attempts: job.attempts + 1,
      failedAt: nowFn(),
      createdAt: job.createdAt,
      ...(coverage === undefined ? {} : { coverage }),
    } satisfies CoverFailureRecord);

  if (before.blueprint.length > MAX_RENDER_CODE_LENGTH) {
    await recordFailure("too large");
    await unlinkIfExists(procPath);
    return { status: "too_large", id: job.id };
  }

  let result: CoverRenderResult;
  try {
    result = await deps.render(before);
  } catch (err: unknown) {
    const reason = err instanceof Error ? err.message : String(err);
    return recordFailedAttempt(job, reason, {
      root,
      ts: nowFn(),
      maxAttempts,
      delayFor: (n) => retryDelays[Math.min(n - 1, retryDelays.length - 1)] ?? 10_000,
    });
  }

  // 写入图片前再次校验数据库状态，确保旧代码渲染结果不会覆盖新代码
  const after = await deps.getBlueprint(job.id);
  const skipAfter = await skipReason(after);
  if (!after || skipAfter) {
    await unlinkIfExists(procPath);
    return { status: "skipped", id: job.id, reason: skipAfter ?? "deleted" };
  }
  if (hashBlueprintCode(after.blueprint) !== codeHash) {
    await unlinkIfExists(procPath);
    return { status: "skipped", id: job.id, reason: "stale" };
  }

  if (isLayoutTooSparse(result.coverage)) {
    // 过于稀疏时不存图，并清除旧代码遗留的旧布局图
    await removeObject(layoutKey(job.id), storageRoot);
    await recordFailure("too sparse", result.coverage);
    await unlinkIfExists(procPath);
    return { status: "too_sparse", id: job.id, coverage: result.coverage };
  }

  await putObject(layoutKey(job.id), result.buffer, storageRoot);
  await unlinkIfExists(procPath);
  return { status: "stored", id: job.id, coverage: result.coverage };
}

export async function readFailureRecord(
  id: string,
  root: string = defaultCoverQueueRoot()
): Promise<CoverFailureRecord | null> {
  if (!OBJECT_ID_RE.test(id)) {
    return null;
  }
  return readJsonSafe<CoverFailureRecord>(path.join(failedDir(root), `${id}.json`));
}

export async function getCoverQueueStatus(
  root: string = defaultCoverQueueRoot(),
  limit: number = 20
): Promise<CoverQueueStatus> {
  const [pendFiles, procFiles, failFiles] = await Promise.all([
    listJsonFiles(pendingDir(root)),
    listJsonFiles(processingDir(root)),
    listJsonFiles(failedDir(root)),
  ]);

  const failures: CoverFailureRecord[] = [];
  for (const file of failFiles) {
    const rec = await readJsonSafe<CoverFailureRecord>(path.join(failedDir(root), file));
    if (rec) {
      failures.push(rec);
    }
  }
  failures.sort((a, b) => b.failedAt - a.failedAt);

  return {
    pending: pendFiles.length,
    processing: procFiles.length,
    failed: failFiles.length,
    lastFailures: failures.slice(0, Math.max(0, limit)),
  };
}

export async function readBackfillCursor(
  root: string = defaultCoverQueueRoot()
): Promise<string | null> {
  const data = await readJsonSafe<{ cursor?: string | null }>(cursorFile(root));
  return typeof data?.cursor === "string" && OBJECT_ID_RE.test(data.cursor) ? data.cursor : null;
}

export async function writeBackfillCursor(
  cursor: string | null,
  root: string = defaultCoverQueueRoot()
): Promise<void> {
  if (!cursor) {
    await unlinkIfExists(cursorFile(root));
    return;
  }
  await writeJsonAtomic(cursorFile(root), { cursor, updatedAt: Date.now() });
}

/**
 * 估算建筑像素占画面总像素的比例。
 * 预览器关闭网格与标记后，WebGL 画布背景只有透明宇宙（alpha < 128）和暗蓝灰星球表面（0x223349 漫反射）。
 */
export function estimateBuildingCoverage(
  rgba: Uint8ClampedArray,
  width: number,
  height: number
): number {
  const total = width * height;
  if (total <= 0 || rgba.length < total * 4) {
    return 0;
  }
  let buildingPixels = 0;
  for (let i = 0; i < total; i++) {
    const o = i * 4;
    const a = rgba[o + 3];
    // 透明宇宙区域
    if (a < 128) {
      continue;
    }
    const r = rgba[o];
    const g = rgba[o + 1];
    const b = rgba[o + 2];
    // 星球表面为 0x223349 的无高光漫反射球面：背光暗缘呈极暗蓝灰，受光面呈 R < G < B 的蓝灰色带
    const gr = g - r;
    const bg = b - g;
    const isDarkLimb =
      r <= g && g <= b && r <= 28 && g <= 42 && b <= 62 && b - r <= 36;
    const isLitPlanet =
      r >= 8 &&
      r <= 110 &&
      g >= 16 &&
      g <= 150 &&
      b >= 26 &&
      b <= 195 &&
      gr >= 4 &&
      gr <= 48 &&
      bg >= 6 &&
      bg <= 58 &&
      b > 0 &&
      r / b >= 0.25 &&
      r / b <= 0.68 &&
      g / b >= 0.56 &&
      g / b <= 0.86;
    if (!isDarkLimb && !isLitPlanet) {
      buildingPixels += 1;
    }
  }
  return buildingPixels / total;
}
