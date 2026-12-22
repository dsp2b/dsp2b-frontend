// 蓝图代码复制、后台预取、大蓝图等待提示与下载文件名规则（纯逻辑）

export const INLINE_CODE_MAX_BYTES = 100 * 1024;
export const LARGE_CODE_BYTES = 1024 * 1024;
export const SLOW_HINT_DELAY_MS = 3000;
// 与 app.css 中的 --breakpoint-md: 51.3125rem（16px 根字号下 821px）一致
export const MOBILE_BREAKPOINT_PX = 821;

export type CopyFailureReason = "not_found" | "network" | "clipboard";

export type CopyBlueprintResult =
  | { ok: true; code: string }
  | { ok: false; reason: "not_found" | "network" }
  | { ok: false; reason: "clipboard"; code: string };

export function blueprintCodeVersion(
  updatetime: Date | string | number | null | undefined
): string | null {
  if (updatetime == null) return null;
  if (typeof updatetime === "string") {
    const trimmed = updatetime.trim();
    if (/^\d+$/.test(trimmed)) {
      const n = Number(trimmed);
      return Number.isFinite(n) ? String(Math.trunc(n)) : null;
    }
    const ms = Date.parse(trimmed);
    return Number.isFinite(ms) ? String(Math.trunc(ms)) : null;
  }
  const ms = updatetime instanceof Date ? updatetime.getTime() : updatetime;
  if (!Number.isFinite(ms)) return null;
  return String(Math.trunc(ms));
}

export function blueprintCodeUrl(
  id: string,
  updatetime?: Date | string | number | null
): string {
  const base = `/open-api/blueprint/${encodeURIComponent(id)}`;
  const version = blueprintCodeVersion(updatetime);
  return version ? `${base}?v=${encodeURIComponent(version)}` : base;
}

export function blueprintCodeCacheControl(
  requestedVersion: string | null,
  currentVersion: string | null
): string {
  if (requestedVersion && currentVersion && requestedVersion === currentVersion) {
    return "public, max-age=31536000, immutable";
  }
  return "public, max-age=300";
}

export function shouldPrefetchCode(opts: {
  codeBytes: number;
  hasCode: boolean;
  viewportWidth?: number;
  isMobile?: boolean;
  saveData?: boolean;
}): boolean {
  if (opts.hasCode) return false;
  if (opts.codeBytes <= INLINE_CODE_MAX_BYTES) return false;
  const isMobile =
    typeof opts.isMobile === "boolean"
      ? opts.isMobile
      : typeof opts.viewportWidth === "number"
        ? opts.viewportWidth < MOBILE_BREAKPOINT_PX
        : false;
  if ((isMobile || Boolean(opts.saveData)) && opts.codeBytes > LARGE_CODE_BYTES) {
    return false;
  }
  return true;
}

export function shouldShowSlowHint(opts: {
  codeBytes: number;
  needsDownload: boolean;
  elapsedMs: number;
}): boolean {
  return (
    opts.needsDownload &&
    opts.codeBytes > LARGE_CODE_BYTES &&
    opts.elapsedMs >= SLOW_HINT_DELAY_MS
  );
}

export function formatCodeSize(bytes: number): string {
  const safe = Math.max(0, bytes);
  if (safe >= 1024 * 1024) {
    return `${(safe / (1024 * 1024)).toFixed(1)} MB`;
  }
  if (safe >= 1024) {
    return `${Math.round(safe / 1024)} KB`;
  }
  return `${Math.round(safe)} B`;
}

// 去掉 Windows/macOS/Linux 文件名不允许的字符与控制字符
const ILLEGAL_FILENAME_CHARS = /[<>:"/\\|?*\x00-\x1f]/g;
const WINDOWS_RESERVED_NAME = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
const MAX_FILENAME_BASE_LEN = 120;

export function sanitizeBlueprintFilename(
  title: string | null | undefined,
  id: string
): string {
  const cleanTitle = (title ?? "")
    .replace(ILLEGAL_FILENAME_CHARS, "")
    .replace(/\s+/g, " ")
    .replace(/^[.\s]+|[.\s]+$/g, "")
    .slice(0, MAX_FILENAME_BASE_LEN)
    .replace(/[.\s]+$/g, "");

  const cleanId = id
    .replace(ILLEGAL_FILENAME_CHARS, "")
    .replace(/^[.\s]+|[.\s]+$/g, "");

  const base =
    cleanTitle && !WINDOWS_RESERVED_NAME.test(cleanTitle)
      ? cleanTitle
      : cleanId || "blueprint";

  return `${base}.txt`;
}

export interface CopyDeps {
  fetchCode: (id: string, version?: string | null) => Promise<string>;
  writeClipboardItem?: (codePromise: Promise<string>) => Promise<boolean>;
  writeText: (code: string) => Promise<boolean>;
  fallbackCopy: (code: string) => Promise<boolean> | boolean;
  recordCopy: (id: string) => Promise<void>;
}

function extractFetchReason(err: unknown): "not_found" | "network" {
  if (
    err &&
    typeof err === "object" &&
    "reason" in err &&
    (err as { reason?: unknown }).reason === "not_found"
  ) {
    return "not_found";
  }
  return "network";
}

async function writeDirect(code: string, deps: CopyDeps): Promise<boolean> {
  try {
    if (await deps.writeText(code)) {
      return true;
    }
  } catch {
    // 走回退
  }
  try {
    return Boolean(await deps.fallbackCopy(code));
  } catch {
    return false;
  }
}

export async function executeCopyBlueprint(opts: {
  id: string;
  existingCode?: string | null;
  pendingCodePromise?: Promise<string> | null;
  version?: Date | string | number | null;
  deps: CopyDeps;
}): Promise<CopyBlueprintResult> {
  const { id, existingCode, pendingCodePromise, version, deps } = opts;

  if (existingCode) {
    const copied = await writeDirect(existingCode, deps);
    if (!copied) {
      return { ok: false, reason: "clipboard", code: existingCode };
    }
    await deps.recordCopy(id);
    return { ok: true, code: existingCode };
  }

  const versionStr = blueprintCodeVersion(version);
  // 在点击事件同步阶段立刻启动或复用下载 Promise，供 Safari ClipboardItem 使用
  const codePromise = pendingCodePromise ?? deps.fetchCode(id, versionStr);

  let copied = false;
  if (deps.writeClipboardItem) {
    try {
      copied = await deps.writeClipboardItem(codePromise);
    } catch {
      copied = false;
    }
  }

  let code: string;
  try {
    code = await codePromise;
  } catch (err) {
    return { ok: false, reason: extractFetchReason(err) };
  }

  if (!copied) {
    copied = await writeDirect(code, deps);
    if (!copied) {
      return { ok: false, reason: "clipboard", code };
    }
  }

  await deps.recordCopy(id);
  return { ok: true, code };
}

/**
 * 按蓝图版本 key 隔离在途代码拉取：同一 key 并发调用复用同一 Promise，
 * 切换蓝图后不再复用旧请求，且旧请求晚归时不触发 onLoaded 覆盖新页面状态。
 */
export function createKeyedCodeLoader(opts: {
  fetcher?: (key: string) => Promise<string>;
  onLoaded?: (key: string, code: string) => void;
}) {
  let activeKey: string | null = null;
  let inFlight: { key: string; promise: Promise<string> } | null = null;

  return {
    setActiveKey(key: string) {
      if (activeKey !== key) {
        activeKey = key;
        if (inFlight && inFlight.key !== key) {
          inFlight = null;
        }
      }
    },
    isActive(key: string): boolean {
      return activeKey === key;
    },
    load(key: string, fetcher?: () => Promise<string>): Promise<string> {
      if (inFlight && inFlight.key === key) {
        return inFlight.promise;
      }
      const run = fetcher ?? (opts.fetcher ? () => opts.fetcher!(key) : null);
      if (!run) {
        return Promise.reject(new Error("Missing fetcher"));
      }
      const promise = run()
        .then((code) => {
          if (activeKey === key) {
            opts.onLoaded?.(key, code);
          }
          return code;
        })
        .finally(() => {
          if (inFlight?.promise === promise) {
            inFlight = null;
          }
        });
      inFlight = { key, promise };
      return promise;
    },
  };
}
