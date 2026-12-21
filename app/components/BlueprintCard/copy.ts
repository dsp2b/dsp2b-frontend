import copy from "copy-to-clipboard";
import { toast } from "sonner";

export type CopyFailureReason = "not_found" | "network" | "clipboard";

export type CopyBlueprintResult =
  | { ok: true }
  | { ok: false; reason: CopyFailureReason };

// 轻提示封装：直接复用 sonner（与 ~/components/ui/sonner 的 Toaster 共用，不重复挂载 Toaster）
export const notify = {
  success: (message: string) => toast.success(message),
  error: (message: string) => toast.error(message),
  info: (message: string) => toast.info(message),
  warning: (message: string) => toast.warning(message),
};

class FetchCodeError extends Error {
  reason: "not_found" | "network";
  constructor(reason: "not_found" | "network") {
    super(reason);
    this.reason = reason;
  }
}

async function fetchBlueprintCode(id: string): Promise<string> {
  let resp: Response;
  try {
    resp = await fetch(`/open-api/blueprint/${encodeURIComponent(id)}`, {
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

/**
 * 复制蓝图代码（卡片、对比表与详情页共用）：
 * 1. 先 GET /open-api/blueprint/:id 获取代码
 * 2. 写入剪贴板（Safari 要求在点击回调同步阶段传入持 Promise 的 ClipboardItem；失败时回退 copy-to-clipboard）
 * 3. 仅在写入剪贴板成功后 POST /web-api/blueprint/:id { action: "copy" } 累加次数
 */
export async function copyBlueprintCode(id: string): Promise<CopyBlueprintResult> {
  // 在点击事件同步调用栈内立刻启动请求，供 Safari ClipboardItem 使用
  const codePromise = fetchBlueprintCode(id);

  let copied = false;
  if (
    typeof navigator !== "undefined" &&
    navigator.clipboard &&
    typeof navigator.clipboard.write === "function" &&
    typeof ClipboardItem !== "undefined"
  ) {
    try {
      const blobPromise = codePromise.then(
        (code) => new Blob([code], { type: "text/plain" })
      );
      await navigator.clipboard.write([
        new ClipboardItem({ "text/plain": blobPromise }),
      ]);
      copied = true;
    } catch {
      // Safari/非 HTTPS 场景或权限拒绝时走下方回退
    }
  }

  if (!copied) {
    let code: string;
    try {
      code = await codePromise;
    } catch (err) {
      if (err instanceof FetchCodeError) {
        return { ok: false, reason: err.reason };
      }
      return { ok: false, reason: "network" };
    }

    if (
      typeof navigator !== "undefined" &&
      navigator.clipboard &&
      typeof navigator.clipboard.writeText === "function"
    ) {
      try {
        await navigator.clipboard.writeText(code);
        copied = true;
      } catch {
        copied = false;
      }
    }

    if (!copied) {
      try {
        copied = Boolean(await copy(code));
      } catch {
        copied = false;
      }
    }

    if (!copied) {
      return { ok: false, reason: "clipboard" };
    }
  } else {
    // 确保 codePromise 确实成功（部分浏览器可能延迟拒绝）
    try {
      await codePromise;
    } catch (err) {
      if (err instanceof FetchCodeError) {
        return { ok: false, reason: err.reason };
      }
      return { ok: false, reason: "network" };
    }
  }

  await recordCopyCount(id);
  return { ok: true };
}
