import fs from "node:fs";
import { PrismaClient } from "@prisma/client";
import { chromium, type Browser, type Page } from "playwright-core";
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
import { CoverWorkerLock, WORKER_LOCK_TTL_MS } from "../app/utils/cover-worker-lock.ts";
import { layoutKey, statObject } from "../app/utils/storage.server.ts";

const DEFAULT_EDITOR_URL = "https://dsp2b.github.io/dsp_blueprint_editor/";
const WIDTH = 720;
const HEIGHT = 480;
const MAX_WEBP_BYTES = 120 * 1024;
const DEFAULT_RENDER_TIMEOUT_MS = 240_000;
const DEFAULT_BROWSER_RESTART_AFTER = 30;
const DEFAULT_BACKFILL_PAUSE_MS = 1500;
const IDLE_POLL_MS = 2000;
// 没有任务时关掉浏览器，平时不占几百 MB 内存
const IDLE_CLOSE_MS = 60_000;
// 画完这么大的蓝图就换新页面，不留着它占的内存
const FRESH_PAGE_ABOVE = 200 * 1024;

const EDITOR_SETTINGS = JSON.stringify({
  lang: "en",
  defaultMode: "model",
  viewMode: "model",
  grid: false,
  flow: false,
  badges: false,
});

// 隐藏侧栏与浮层工具条，使 WebGL 画布铺满画面
const EDITOR_CSS = `
  html, body, #app, .app, .view, .editor-root {
    width: ${WIDTH}px !important;
    height: ${HEIGHT}px !important;
    margin: 0 !important;
    padding: 0 !important;
    overflow: hidden !important;
    background: #0E1726 !important;
  }
  .app > :not(.view), .view-tools, .tool-shot, .tool-compass, .legend, .hover-tip,
  .view-help, .float-settings, .model-pill {
    display: none !important;
  }
`;

type CoverWindow = Window & {
  /** 执行页面登记的动画回调一次 */
  __runFrame: () => void;
  /** 为 false 时跳过 WebGL 绘制 */
  __draw: boolean;
  /** 上一张蓝图的模型进度元素 */
  __previousPill: Element | null;
  /** 当前蓝图已经跑过一帧 */
  __built: boolean;
};

/**
 * 在预览器脚本之前执行。预览器每秒重画很多次，而服务器没有显卡，一帧要算几秒；
 * 这里接管动画帧，只在需要时跑一帧，等模型期间也不真的画。
 */
function installFrameControl({ settings, css }: { settings: string; css: string }): void {
  const w = window as unknown as CoverWindow;
  try {
    localStorage.setItem("dsp-bp-settings", settings);
  } catch {
    // 存不了设置时按默认显示
  }
  let callbacks = new Map<number, FrameRequestCallback>();
  let nextId = 0;
  window.requestAnimationFrame = (callback) => {
    callbacks.set(++nextId, callback);
    return nextId;
  };
  window.cancelAnimationFrame = (id) => void callbacks.delete(id);
  w.__runFrame = () => {
    const current = callbacks;
    callbacks = new Map();
    const now = performance.now();
    for (const callback of current.values()) callback(now);
  };
  w.__draw = false;
  w.__previousPill = null;
  w.__built = false;
  const gl = WebGL2RenderingContext.prototype as unknown as Record<
    string,
    (...args: unknown[]) => unknown
  >;
  for (const name of [
    "drawElements",
    "drawArrays",
    "drawElementsInstanced",
    "drawArraysInstanced",
  ]) {
    const original = gl[name];
    gl[name] = function (this: unknown, ...args: unknown[]) {
      return w.__draw ? original.apply(this, args) : undefined;
    };
  }
  document.addEventListener("DOMContentLoaded", () => {
    const style = document.createElement("style");
    style.textContent = css;
    document.head.append(style);
  });
}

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
  private page: Page | null = null;
  /** 正在画的蓝图代码，页面请求蓝图接口时返回它 */
  private code = "";
  private requestsInFlight = 0;
  private lastRequestAt = 0;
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
    this.page = null;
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

  private async openPage(): Promise<Page> {
    const browser = await this.ensureBrowser();
    const context = await browser.newContext({
      viewport: { width: WIDTH, height: HEIGHT },
      deviceScaleFactor: 1,
      reducedMotion: "reduce",
    });
    await context.addInitScript(installFrameControl, {
      settings: EDITOR_SETTINGS,
      css: EDITOR_CSS,
    });
    const editorOrigin = new URL(this.editorUrl).origin;
    await context.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      // 预览器请求 dsp2b 的蓝图代码接口时，直接返回数据库里的代码，不走公网
      if (url.pathname.startsWith("/open-api/blueprint/")) {
        await route.fulfill({
          status: 200,
          contentType: "application/json; charset=utf-8",
          headers: { "access-control-allow-origin": "*" },
          body: JSON.stringify({ blueprint: this.code }),
        });
        return;
      }
      // 只放行预览器自己的文件，统计脚本和其余外部域名都拦掉
      if (url.origin === editorOrigin || url.protocol === "data:" || url.protocol === "blob:") {
        await route.continue();
        return;
      }
      await route.abort();
    });
    const page = await context.newPage();
    this.requestsInFlight = 0;
    page.on("request", () => {
      this.requestsInFlight += 1;
    });
    const settled = () => {
      this.requestsInFlight -= 1;
      this.lastRequestAt = Date.now();
    };
    page.on("requestfinished", settled);
    page.on("requestfailed", settled);
    return page;
  }

  /** 让页面打开蓝图：第一张走 ?id=，之后在同一页面里粘贴，省掉重新加载预览器和模型 */
  private async openBlueprint(bp: CoverBlueprintState): Promise<Page> {
    this.code = bp.blueprint;
    if (this.browser && this.renderedSinceLaunch >= this.restartAfter) {
      await this.close();
    }
    if (this.page && !this.page.isClosed()) {
      await this.page.evaluate((code) => {
        const w = window as unknown as CoverWindow;
        w.__draw = false;
        w.__built = false;
        w.__previousPill = document.querySelector(".model-pill");
        const clipboardData = new DataTransfer();
        clipboardData.setData("text/plain", code);
        document.dispatchEvent(
          new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true })
        );
      }, bp.blueprint);
      return this.page;
    }
    const page = await this.openPage();
    this.page = page;
    const response = await page.goto(buildEditorTargetUrl(this.editorUrl, bp.id), {
      waitUntil: "domcontentloaded",
      timeout: this.timeoutMs,
    });
    if (!response || response.status() >= 400) {
      throw new Error(`editor HTTP ${response ? response.status() : "no response"}`);
    }
    return page;
  }

  /** 等蓝图和真实模型就绪。模型加载失败时画面是方盒子，不能当封面，按失败重试 */
  private async waitForModels(page: Page, deadline: number): Promise<void> {
    let builtAt = 0;
    for (;;) {
      if (Date.now() > deadline) {
        throw new Error(`render timeout (${this.timeoutMs}ms)`);
      }
      const state = await page.evaluate(
        ({ width, height }) => {
          const w = window as unknown as CoverWindow;
          const error = document.querySelector(".open-error")?.textContent?.trim();
          if (error) {
            throw new Error(`editor parse error: ${error}`);
          }
          const canvas = document.querySelector("canvas");
          if (canvas?.width !== width || canvas.height !== height) {
            return null;
          }
          // 蓝图搭好后跑一帧，预览器才开始加载模型
          if (!w.__built) w.__runFrame();
          const pill = Array.from(document.querySelectorAll<HTMLElement>(".model-pill")).pop();
          if (!pill || pill === w.__previousPill) {
            return null;
          }
          w.__built = true;
          if (pill.classList.contains("failed") && !pill.hidden) {
            throw new Error("editor models failed to load");
          }
          return { loading: !pill.hidden, started: !!pill.querySelector("span")?.textContent };
        },
        { width: WIDTH, height: HEIGHT }
      );
      if (state) {
        builtAt ||= Date.now();
        // 模型都在缓存里时进度提示可能一次也不出现，等 3 秒没有动静就算完成
        const done = state.started || Date.now() - builtAt > 3000;
        const quiet = this.requestsInFlight <= 0 && Date.now() - this.lastRequestAt >= 300;
        if (!state.loading && done && quiet) {
          return;
        }
      }
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
  }

  private async renderPage(bp: CoverBlueprintState): Promise<CoverRenderResult> {
    const deadline = Date.now() + this.timeoutMs;
    const page = await this.openBlueprint(bp);
    await this.waitForModels(page, deadline);

    const captured = await page.evaluate(
      ({ width, height, maxBytes }) => {
        const w = window as unknown as CoverWindow;
        const topView = document.querySelector<HTMLButtonElement>('[aria-keyshortcuts="T"]');
        const src = document.querySelector("canvas");
        if (!topView || !src) {
          throw new Error("editor view missing");
        }
        // 切到俯视并画一帧；画完立刻读，浏览器不会保留 WebGL 画布的内容
        topView.click();
        w.__draw = true;
        w.__runFrame();

        const copy = (background?: string) => {
          const canvas = document.createElement("canvas");
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext("2d", { willReadFrequently: !background });
          if (!ctx) {
            throw new Error("2d context unavailable");
          }
          if (background) {
            ctx.fillStyle = background;
            ctx.fillRect(0, 0, width, height);
          }
          ctx.drawImage(src, 0, 0, width, height);
          return { canvas, ctx };
        };
        // 透明底的像素用于估算建筑占比，深色底的编码成 WebP，尽量不超过 maxBytes
        const raw = copy();
        const out = copy("#0E1726");
        w.__draw = false;
        const prefix = "data:image/webp;base64,";
        let webp = "";
        for (const quality of [0.82, 0.72, 0.62, 0.52, 0.42]) {
          webp = out.canvas.toDataURL("image/webp", quality);
          if (((webp.length - prefix.length) * 3) / 4 <= maxBytes) break;
        }
        if (!webp.startsWith(prefix)) {
          throw new Error("browser failed to encode image/webp");
        }
        const bytes = raw.ctx.getImageData(0, 0, width, height).data;
        let binary = "";
        const chunk = 0x8000;
        for (let i = 0; i < bytes.length; i += chunk) {
          binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
        }
        return { webpBase64: webp.slice(prefix.length), rgbaBase64: btoa(binary) };
      },
      { width: WIDTH, height: HEIGHT, maxBytes: MAX_WEBP_BYTES }
    );

    const rgba = new Uint8ClampedArray(Buffer.from(captured.rgbaBase64, "base64"));
    this.renderedSinceLaunch += 1;
    if (bp.blueprint.length > FRESH_PAGE_ABOVE) {
      await this.close();
    }
    return {
      buffer: Buffer.from(captured.webpBase64, "base64"),
      coverage: estimateBuildingCoverage(rgba, WIDTH, HEIGHT),
    };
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

  // 从新到旧：越新的越可能被看到
  while (true) {
    const rows = await prisma.blueprint.findMany({
      where: cursor ? { id: { lt: cursor } } : undefined,
      orderBy: { id: "desc" },
      take: 50,
      select: { id: true, no_layout: true, pic_list: true },
    });
    if (rows.length === 0) {
      return null;
    }

    for (const row of rows) {
      cursor = row.id;
      const needed =
        row.no_layout !== true &&
        !row.pic_list?.length &&
        !(await statObject(layoutKey(row.id), storageRoot));
      // 代码可能有几 MB，只取要画的这一张
      const code = needed
        ? (await prisma.blueprint.findUnique({ where: { id: row.id }, select: { blueprint: true } }))
            ?.blueprint
        : null;
      if (!code) {
        await writeBackfillCursor(cursor, queueRoot);
        continue;
      }
      const now = Date.now();
      return {
        cursor,
        job: {
          id: row.id,
          codeHash: hashBlueprintCode(code),
          attempts: 0,
          createdAt: now,
          updatedAt: now,
          nextAttemptAt: now,
          backfill: true,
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

  const prisma = new PrismaClient();
  const lock = new CoverWorkerLock(prisma);
  if (!(await lock.acquire())) {
    console.log("[cover-worker] another worker is running, waiting...");
    do {
      await sleep(5000, () => stopping);
      if (stopping) {
        await prisma.$disconnect();
        return;
      }
    } while (!(await lock.acquire()));
  }
  let lockedUntil = Date.now() + WORKER_LOCK_TTL_MS;
  const renewTimer = setInterval(() => {
    const startedAt = Date.now();
    lock
      .acquire()
      .catch((e) => {
        console.error("[cover-worker] lock renewal failed:", e);
        // 数据库短暂连不上时，锁到期之前还是自己的
        return Date.now() < lockedUntil ? null : false;
      })
      .then((held) => {
        if (held === false) {
          console.error("[cover-worker] lock lost, exiting");
          process.exit(1);
        }
        if (held) lockedUntil = startedAt + WORKER_LOCK_TTL_MS;
      });
  }, WORKER_LOCK_TTL_MS / 4);

  const recovered = await recoverProcessingJobs(opts.queueRoot);
  if (recovered > 0) {
    console.log(`[cover-worker] recovered ${recovered} interrupted job(s)`);
  }

  const renderer = new CoverRenderer(
    opts.editorUrl,
    opts.renderTimeoutMs,
    opts.browserRestartAfter
  );

  const getBlueprint = async (id: string): Promise<CoverBlueprintState | null> => {
    const row = await prisma.blueprint.findUnique({
      where: { id },
      select: { id: true, blueprint: true, no_layout: true, pic_list: true },
    });
    return row;
  };

  let processed = 0;
  let backfillExhausted = !opts.backfill;
  const served = new Map<string, number>();
  let idleSince = Date.now();

  try {
    while (!stopping) {
      if (opts.limit !== null && processed >= opts.limit) {
        break;
      }

      // 新任务始终优先于回填任务
      const claimed = await claimNextPendingJob(opts.queueRoot, Date.now(), served);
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
        idleSince = Date.now();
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
        const startedAt = Date.now();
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
          // 画多久歇多久，补旧图只用一半时间，把 CPU 让给其他服务
          await sleep(Math.max(opts.backfillPauseMs, Date.now() - startedAt), () => stopping);
        }
        idleSince = Date.now();
        continue;
      }

      if (opts.once) {
        break;
      }

      if (Date.now() - idleSince > IDLE_CLOSE_MS) {
        await renderer.close();
      }
      const waitMs =
        claimed.nextReadyAt !== null
          ? Math.max(200, Math.min(IDLE_POLL_MS, claimed.nextReadyAt - Date.now()))
          : IDLE_POLL_MS;
      await sleep(waitMs, () => stopping);
    }
  } finally {
    await renderer.close();
    clearInterval(renewTimer);
    await lock.release().catch((e) => console.error("[cover-worker] lock release failed:", e));
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error("[cover-worker] fatal:", err);
  process.exit(1);
});
