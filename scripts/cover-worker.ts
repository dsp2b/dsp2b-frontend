import fs from "node:fs";
import { PrismaClient } from "@prisma/client";
import { chromium, type Browser } from "playwright-core";
import {
  claimNextPendingJob,
  defaultCoverQueueRoot,
  defaultStorageRoot,
  DEFAULT_RETRY_DELAYS_MS,
  estimateBuildingCoverage,
  getCoverQueueStatus,
  hashBlueprintCode,
  processCoverJob,
  readBackfillCursor,
  recoverProcessingJobs,
  startJob,
  writeBackfillCursor,
  type CoverBlueprintState,
  type CoverJob,
  type CoverRenderResult,
} from "../app/utils/cover-queue.ts";
import { layoutKey, statObject } from "../app/utils/storage.server.ts";

const DEFAULT_EDITOR_URL = "https://dsp2b.github.io/dsp_blueprint_editor/";
const WIDTH = 720;
const HEIGHT = 480;
const MAX_WEBP_BYTES = 120 * 1024;
const DEFAULT_RENDER_TIMEOUT_MS = 240_000;
const DEFAULT_BROWSER_RESTART_AFTER = 30;
const DEFAULT_BACKFILL_PAUSE_MS = 1500;
const IDLE_POLL_MS = 2000;

type WorkerOptions = {
  once: boolean;
  backfill: boolean;
  limit: number | null;
  status: boolean;
  editorUrl: string;
  queueRoot: string;
  storageRoot: string;
  renderTimeoutMs: number;
  browserRestartAfter: number;
  backfillPauseMs: number;
  retryDelaysMs: readonly number[];
};

function parseRetryDelays(): readonly number[] {
  const raw = process.env.COVER_RETRY_DELAYS_MS;
  if (!raw) {
    return DEFAULT_RETRY_DELAYS_MS;
  }
  const parsed = raw
    .split(",")
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isFinite(n) && n >= 0);
  return parsed.length > 0 ? parsed : DEFAULT_RETRY_DELAYS_MS;
}

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : fallback;
}

function parseArgs(argv: string[]): WorkerOptions {
  let once = false;
  let backfill = false;
  let limit: number | null = null;
  let status = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--once") {
      once = true;
    } else if (arg === "--backfill") {
      backfill = true;
    } else if (arg === "--status") {
      status = true;
    } else if (arg === "--limit") {
      const next = argv[i + 1];
      if (!next || !/^\d+$/.test(next) || Number(next) <= 0) {
        throw new Error("--limit requires a positive integer");
      }
      limit = Number(next);
      i += 1;
    } else if (arg.startsWith("--limit=")) {
      const val = arg.slice("--limit=".length);
      if (!/^\d+$/.test(val) || Number(val) <= 0) {
        throw new Error("--limit requires a positive integer");
      }
      limit = Number(val);
    } else if (arg === "--help" || arg === "-h") {
      console.log(
        "Usage: node scripts/cover-worker.ts [--once] [--backfill] [--limit N] [--status]"
      );
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return {
    once,
    backfill,
    limit,
    status,
    editorUrl: process.env.EDITOR_URL || DEFAULT_EDITOR_URL,
    queueRoot: defaultCoverQueueRoot(),
    storageRoot: defaultStorageRoot(),
    renderTimeoutMs: parsePositiveInt(process.env.COVER_RENDER_TIMEOUT_MS, DEFAULT_RENDER_TIMEOUT_MS),
    browserRestartAfter: parsePositiveInt(
      process.env.COVER_BROWSER_RESTART_AFTER,
      DEFAULT_BROWSER_RESTART_AFTER
    ),
    backfillPauseMs: parsePositiveInt(process.env.COVER_BACKFILL_PAUSE_MS, DEFAULT_BACKFILL_PAUSE_MS),
    retryDelaysMs: parseRetryDelays(),
  };
}

function buildEditorTargetUrl(baseUrl: string, id: string): string {
  const url = new URL(baseUrl);
  url.searchParams.set("id", id);
  return url.toString();
}

function resolveChromiumPath(): string | undefined {
  if (process.env.CHROMIUM_PATH) {
    return process.env.CHROMIUM_PATH;
  }
  if (fs.existsSync("/usr/bin/chromium")) {
    return "/usr/bin/chromium";
  }
  if (fs.existsSync("/usr/bin/chromium-browser")) {
    return "/usr/bin/chromium-browser";
  }
  return undefined;
}

class CoverRenderer {
  private browser: Browser | null = null;
  private renderedSinceLaunch = 0;
  private readonly editorUrl: string;
  private readonly timeoutMs: number;
  private readonly restartAfter: number;

  constructor(editorUrl: string, timeoutMs: number, restartAfter: number) {
    this.editorUrl = editorUrl;
    this.timeoutMs = timeoutMs;
    this.restartAfter = restartAfter;
  }

  private async ensureBrowser(): Promise<Browser> {
    if (
      this.browser &&
      this.browser.isConnected() &&
      this.renderedSinceLaunch < this.restartAfter
    ) {
      return this.browser;
    }
    await this.close();
    const executablePath = resolveChromiumPath();
    const args = [
      "--no-sandbox",
      "--disable-setuid-sandbox",
      "--disable-dev-shm-usage",
      "--ignore-gpu-blocklist",
      "--enable-unsafe-swiftshader",
    ];
    if (process.platform === "linux") {
      args.push("--use-gl=angle", "--use-angle=swiftshader");
    }
    this.browser = await chromium.launch({
      headless: true,
      executablePath,
      args,
    });
    this.renderedSinceLaunch = 0;
    return this.browser;
  }

  async close(): Promise<void> {
    if (this.browser) {
      const b = this.browser;
      this.browser = null;
      // 浏览器卡死时 close 也可能不返回，不能让它拖住整个队列
      await Promise.race([
        b.close().catch(() => {}),
        new Promise((resolve) => setTimeout(resolve, 5000).unref()),
      ]);
    }
  }

  /** 到时强制关掉浏览器：page.evaluate 没有自带超时，页面卡死时只能这样结束 */
  async render(bp: CoverBlueprintState): Promise<CoverRenderResult> {
    let timer: NodeJS.Timeout | undefined;
    const task = this.renderPage(bp);
    task.catch(() => {});
    try {
      return await Promise.race([
        task,
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error(`render timeout (${this.timeoutMs}ms)`)),
            this.timeoutMs
          );
        }),
      ]);
    } catch (e) {
      await this.close();
      throw e;
    } finally {
      clearTimeout(timer);
    }
  }

  private async renderPage(bp: CoverBlueprintState): Promise<CoverRenderResult> {
    const deadline = Date.now() + this.timeoutMs;
    const remaining = () => {
      const left = deadline - Date.now();
      if (left <= 0) {
        throw new Error(`render timeout (${this.timeoutMs}ms)`);
      }
      return left;
    };

    const browser = await this.ensureBrowser();
    const context = await browser.newContext({
      viewport: { width: WIDTH, height: HEIGHT },
      deviceScaleFactor: 1,
      reducedMotion: "reduce",
    });

    try {
      // 预先写入预览器设置：真实模型、关闭网格与配方标记及流向动画
      await context.addInitScript(() => {
        try {
          window.localStorage.setItem(
            "dsp-bp-settings",
            JSON.stringify({
              lang: "en",
              defaultMode: "model",
              viewMode: "model",
              grid: false,
              flow: false,
              badges: false,
            })
          );
        } catch {
          // ignore
        }
      });

      const targetUrl = buildEditorTargetUrl(this.editorUrl, bp.id);
      const editorOrigin = new URL(targetUrl).origin;

      await context.route("**/*", async (route) => {
        const reqUrl = route.request().url();
        // 拦截预览器请求 dsp2b 的蓝图代码接口，直接返回数据库里的代码，不走公网
        if (
          reqUrl.includes(`/open-api/blueprint/${bp.id}`) ||
          reqUrl.startsWith("https://www.dsp2b.com/open-api/blueprint/")
        ) {
          await route.fulfill({
            status: 200,
            contentType: "application/json; charset=utf-8",
            headers: { "access-control-allow-origin": "*" },
            body: JSON.stringify({ blueprint: bp.blueprint }),
          });
          return;
        }
        // 拦截统计脚本和其余外部域名，仅放行预览器自身静态资源与 data:/blob:
        if (
          reqUrl.startsWith(editorOrigin) ||
          reqUrl.startsWith("data:") ||
          reqUrl.startsWith("blob:")
        ) {
          await route.continue();
          return;
        }
        await route.abort();
      });

      const page = await context.newPage();
      const response = await page.goto(targetUrl, {
        waitUntil: "domcontentloaded",
        timeout: remaining(),
      });
      if (!response || response.status() >= 400) {
        throw new Error(`editor HTTP ${response ? response.status() : "no response"}`);
      }

      // 隐藏侧栏与浮层工具条，使 WebGL 画布铺满 720x480
      await page.addStyleTag({
        content: `
          html, body, #app, .app, .view, .editor-root {
            width: ${WIDTH}px !important;
            height: ${HEIGHT}px !important;
            margin: 0 !important;
            padding: 0 !important;
            overflow: hidden !important;
            background: #0E1726 !important;
          }
          .app > :not(.view),
          .view-tools,
          .tool-shot,
          .tool-compass,
          .legend,
          .hover-tip,
          .view-help,
          .float-settings,
          .model-pill {
            display: none !important;
          }
        `,
      });

      // 等待蓝图解析并渲染出画布；若出现解析错误则提前退出
      await page.waitForFunction(
        () => {
          if (document.querySelector(".app.loaded") && document.querySelector(".view-tools")) {
            return true;
          }
          const err = document.querySelector(".open-error, [role='alert']");
          if (err && err.textContent && err.textContent.trim().length > 0) {
            throw new Error(`editor parse error: ${err.textContent.trim()}`);
          }
          return false;
        },
        undefined,
        { timeout: remaining(), polling: 200 }
      );

      // 等真实模型加载完。加载失败时画面是方盒子，不能当封面，按失败重试
      await page.waitForFunction(
        () => {
          const pill = document.querySelector<HTMLElement>(".model-pill");
          if (pill?.classList.contains("failed")) {
            throw new Error("editor models failed to load");
          }
          return !pill || pill.hidden;
        },
        undefined,
        { timeout: remaining(), polling: 250 }
      );

      // 触发俯视（T）并等待若干帧稳定
      await page.evaluate(() => {
        const btn = document.querySelector<HTMLButtonElement>('[aria-keyshortcuts="T"]');
        if (btn) {
          btn.click();
        }
      });
      await page.evaluate(
        () =>
          new Promise<void>((resolve) => {
            requestAnimationFrame(() =>
              requestAnimationFrame(() =>
                requestAnimationFrame(() =>
                  requestAnimationFrame(() => setTimeout(resolve, 250))
                )
              )
            );
          })
      );

      // 确保仍在超时预算内
      remaining();

      const captured = await page.evaluate(
        ({ width, height, maxBytes }) => {
          const src = document.querySelector("canvas") as HTMLCanvasElement | null;
          if (!src || src.width === 0 || src.height === 0) {
            throw new Error("editor canvas missing or empty");
          }

          // 读取透明底 WebGL 画布像素用于估算建筑占比
          const rawCanvas = document.createElement("canvas");
          rawCanvas.width = width;
          rawCanvas.height = height;
          const rawCtx = rawCanvas.getContext("2d", { willReadFrequently: true });
          if (!rawCtx) {
            throw new Error("2d context unavailable");
          }
          rawCtx.clearRect(0, 0, width, height);
          rawCtx.drawImage(src, 0, 0, width, height);
          const imageData = rawCtx.getImageData(0, 0, width, height);

          // 叠加深色背景并编码为 WebP，尽量控制在 120 KB 以内
          const outCanvas = document.createElement("canvas");
          outCanvas.width = width;
          outCanvas.height = height;
          const outCtx = outCanvas.getContext("2d");
          if (!outCtx) {
            throw new Error("2d context unavailable");
          }
          outCtx.fillStyle = "#0E1726";
          outCtx.fillRect(0, 0, width, height);
          outCtx.drawImage(src, 0, 0, width, height);

          const qualities = [0.82, 0.72, 0.62, 0.52, 0.42];
          let chosenDataUrl = "";
          for (const q of qualities) {
            const url = outCanvas.toDataURL("image/webp", q);
            const comma = url.indexOf(",");
            const b64Len = comma >= 0 ? url.length - comma - 1 : url.length;
            const estBytes = Math.floor((b64Len * 3) / 4);
            chosenDataUrl = url;
            if (estBytes <= maxBytes) {
              break;
            }
          }
          if (!chosenDataUrl.startsWith("data:image/webp;base64,")) {
            throw new Error("browser failed to encode image/webp");
          }

          // 将原始 RGBA 采样/直接回传（720*480*4 约 1.3MB，在 Node 端复用同一套覆盖率函数）
          const bytes = imageData.data;
          let binary = "";
          const chunk = 0x8000;
          for (let i = 0; i < bytes.length; i += chunk) {
            binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
          }
          return {
            webpBase64: chosenDataUrl.slice("data:image/webp;base64,".length),
            rgbaBase64: btoa(binary),
          };
        },
        { width: WIDTH, height: HEIGHT, maxBytes: MAX_WEBP_BYTES }
      );

      const webpBuffer = Buffer.from(captured.webpBase64, "base64");
      const rgbaBuffer = Buffer.from(captured.rgbaBase64, "base64");
      const rgba = new Uint8ClampedArray(
        rgbaBuffer.buffer,
        rgbaBuffer.byteOffset,
        rgbaBuffer.byteLength
      );
      const coverage = estimateBuildingCoverage(rgba, WIDTH, HEIGHT);

      this.renderedSinceLaunch += 1;
      return { buffer: webpBuffer, coverage };
    } finally {
      await context.close().catch(() => {});
    }
  }
}

async function sleep(ms: number, shouldStop: () => boolean): Promise<void> {
  const step = 250;
  let waited = 0;
  while (waited < ms && !shouldStop()) {
    const chunk = Math.min(step, ms - waited);
    await new Promise((resolve) => setTimeout(resolve, chunk));
    waited += chunk;
  }
}

async function nextBackfillCandidate(
  prisma: PrismaClient,
  queueRoot: string,
  storageRoot: string
): Promise<{ job: CoverJob; cursor: string } | null> {
  let cursor = await readBackfillCursor(queueRoot);
  const batchSize = 50;

  while (true) {
    const rows = await prisma.blueprint.findMany({
      where: cursor ? { id: { gt: cursor } } : undefined,
      orderBy: { id: "asc" },
      take: batchSize,
      select: {
        id: true,
        blueprint: true,
        no_layout: true,
      },
    });
    if (rows.length === 0) {
      return null;
    }

    for (const row of rows) {
      cursor = row.id;
      if (row.no_layout === true || !row.blueprint) {
        await writeBackfillCursor(cursor, queueRoot);
        continue;
      }
      const existing = await statObject(layoutKey(row.id), storageRoot);
      if (existing) {
        await writeBackfillCursor(cursor, queueRoot);
        continue;
      }
      const now = Date.now();
      return {
        cursor,
        job: {
          id: row.id,
          codeHash: hashBlueprintCode(row.blueprint),
          attempts: 0,
          createdAt: now,
          updatedAt: now,
          nextAttemptAt: now,
        },
      };
    }
  }
}

async function main(): Promise<void> {
  const opts = parseArgs(process.argv.slice(2));

  if (opts.status) {
    const st = await getCoverQueueStatus(opts.queueRoot);
    console.log(JSON.stringify(st, null, 2));
    return;
  }

  let stopping = false;
  const onSignal = (sig: NodeJS.Signals) => {
    if (stopping) {
      console.error(`[cover-worker] received second ${sig}, exiting immediately`);
      process.exit(1);
    }
    stopping = true;
    console.log(`[cover-worker] received ${sig}, finishing current job cleanly...`);
  };
  process.on("SIGTERM", onSignal);
  process.on("SIGINT", onSignal);

  const recovered = await recoverProcessingJobs(opts.queueRoot);
  if (recovered > 0) {
    console.log(`[cover-worker] recovered ${recovered} interrupted job(s)`);
  }

  const prisma = new PrismaClient();
  const renderer = new CoverRenderer(
    opts.editorUrl,
    opts.renderTimeoutMs,
    opts.browserRestartAfter
  );

  const getBlueprint = async (id: string): Promise<CoverBlueprintState | null> => {
    const row = await prisma.blueprint.findUnique({
      where: { id },
      select: { id: true, blueprint: true, no_layout: true },
    });
    return row;
  };

  let processed = 0;
  let backfillExhausted = !opts.backfill;

  try {
    while (!stopping) {
      if (opts.limit !== null && processed >= opts.limit) {
        break;
      }

      // 新任务始终优先于回填任务
      const claimed = await claimNextPendingJob(opts.queueRoot, Date.now());
      if (claimed.job) {
        const outcome = await processCoverJob(claimed.job, {
          getBlueprint,
          render: (bp) => renderer.render(bp),
          root: opts.queueRoot,
          storageRoot: opts.storageRoot,
          retryDelaysMs: opts.retryDelaysMs,
        });
        processed += 1;
        console.log(`[cover-worker] job ${JSON.stringify(outcome)}`);
        continue;
      }

      if (opts.backfill && !backfillExhausted) {
        const candidate = await nextBackfillCandidate(prisma, opts.queueRoot, opts.storageRoot);
        if (!candidate) {
          backfillExhausted = true;
          console.log("[cover-worker] backfill complete");
          if (opts.once) {
            break;
          }
          continue;
        }
        // 先登记任务再推进游标，中途崩溃时由恢复流程接手，不会卡在同一张
        await startJob(candidate.job, opts.queueRoot);
        await writeBackfillCursor(candidate.cursor, opts.queueRoot);
        const outcome = await processCoverJob(candidate.job, {
          getBlueprint,
          render: (bp) => renderer.render(bp),
          root: opts.queueRoot,
          storageRoot: opts.storageRoot,
          retryDelaysMs: opts.retryDelaysMs,
        });
        processed += 1;
        console.log(`[cover-worker] backfill ${JSON.stringify(outcome)}`);
        if (!stopping && (opts.limit === null || processed < opts.limit)) {
          await sleep(opts.backfillPauseMs, () => stopping);
        }
        continue;
      }

      if (opts.once) {
        break;
      }

      const waitMs =
        claimed.nextReadyAt !== null
          ? Math.max(200, Math.min(IDLE_POLL_MS, claimed.nextReadyAt - Date.now()))
          : IDLE_POLL_MS;
      await sleep(waitMs, () => stopping);
    }
  } finally {
    await renderer.close();
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error("[cover-worker] fatal:", err);
  process.exit(1);
});
