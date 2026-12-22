import { notify } from "~/components/layout/notify";
import {
  blueprintCodeUrl,
  executeCopyBlueprint,
  sanitizeBlueprintFilename,
  type CopyBlueprintResult,
  type CopyDeps,
  type CopyFailureReason,
} from "~/utils/copy-code";

export { notify, type CopyBlueprintResult, type CopyFailureReason };

// 不使用 copy-to-clipboard 的 window.prompt 兜底：写入失败必须返回 false 以便弹出自研兜底对话框
function execCommandCopy(text: string): boolean {
  if (typeof document === "undefined" || !document.body) return false;
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.top = "-9999px";
  textarea.style.left = "-9999px";
  textarea.style.opacity = "0";
  document.body.appendChild(textarea);
  try {
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    return Boolean(document.execCommand("copy"));
  } catch {
    return false;
  } finally {
    document.body.removeChild(textarea);
  }
}

class FetchCodeError extends Error {
  reason: "not_found" | "network";
  constructor(reason: "not_found" | "network") {
    super(reason);
    this.reason = reason;
  }
}

export async function fetchBlueprintCode(
  id: string,
  version?: Date | string | number | null
): Promise<string> {
  let resp: Response;
  try {
    resp = await fetch(blueprintCodeUrl(id, version), {
      method: "GET",
      headers: { Accept: "application/json" },
    });
  } catch {
    throw new FetchCodeError("network");
  }
  if (resp.status === 404) {
    throw new FetchCodeError("not_found");
  }
  if (!resp.ok) {
    throw new FetchCodeError("network");
  }
  let data: { blueprint?: unknown };
  try {
    data = (await resp.json()) as { blueprint?: unknown };
  } catch {
    throw new FetchCodeError("network");
  }
  if (typeof data?.blueprint !== "string" || !data.blueprint) {
    throw new FetchCodeError("network");
  }
  return data.blueprint;
}

async function recordCopyCount(id: string): Promise<void> {
  try {
    await fetch(`/web-api/blueprint/${encodeURIComponent(id)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ action: "copy" }),
    });
  } catch {
    // 计数上报失败不影响已完成的剪贴板复制
  }
}

function browserCopyDeps(): CopyDeps {
  return {
    fetchCode: (id, version) => fetchBlueprintCode(id, version),
    writeClipboardItem:
      typeof navigator !== "undefined" &&
      navigator.clipboard &&
      typeof navigator.clipboard.write === "function" &&
      typeof ClipboardItem !== "undefined"
        ? async (codePromise) => {
            const blobPromise = codePromise.then(
              (code) => new Blob([code], { type: "text/plain" })
            );
            // 剪贴板写入提前拒绝且 codePromise 也失败时，防止派生 Promise 触发未处理的 rejection
            blobPromise.catch(() => {});
            await navigator.clipboard.write([
              new ClipboardItem({ "text/plain": blobPromise }),
            ]);
            return true;
          }
        : undefined,
    writeText: async (code) => {
      if (
        typeof navigator === "undefined" ||
        !navigator.clipboard ||
        typeof navigator.clipboard.writeText !== "function"
      ) {
        return false;
      }
      await navigator.clipboard.writeText(code);
      return true;
    },
    fallbackCopy: (code) => execCommandCopy(code),
    recordCopy: recordCopyCount,
  };
}

export interface CopyBlueprintOptions {
  existingCode?: string | null;
  pendingCodePromise?: Promise<string> | null;
  version?: Date | string | number | null;
}

/**
 * 复制蓝图代码（卡片、对比表与详情页共用）：
 * 1. 页面已有代码时直接写入剪贴板，不发请求；否则获取或复用进行中的下载 Promise
 * 2. 写入失败时返回已取到的代码，供兜底对话框复用
 * 3. 仅在写入剪贴板成功后 POST /web-api/blueprint/:id { action: "copy" } 累加次数
 */
export async function copyBlueprintCode(
  id: string,
  options: CopyBlueprintOptions = {}
): Promise<CopyBlueprintResult> {
  return executeCopyBlueprint({
    id,
    existingCode: options.existingCode,
    pendingCodePromise: options.pendingCodePromise,
    version: options.version,
    deps: browserCopyDeps(),
  });
}

/**
 * 兜底弹窗中的「再复制一次」：在当前点击手势里直接使用内存中的代码写入剪贴板，成功后计数 +1。
 */
export async function retryCopyBlueprintCode(
  id: string,
  code: string
): Promise<CopyBlueprintResult> {
  return executeCopyBlueprint({
    id,
    existingCode: code,
    deps: browserCopyDeps(),
  });
}

/**
 * 将蓝图代码保存为 .txt 文件（不计入复制次数）。
 */
export function downloadBlueprintFile(
  title: string | null | undefined,
  id: string,
  code: string
): void {
  const filename = sanitizeBlueprintFilename(title, id);
  const blob = new Blob([code], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
