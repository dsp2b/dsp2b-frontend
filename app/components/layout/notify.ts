import { toast } from "sonner";

export type NotifyKind = "success" | "error" | "info";

const FLASH_STORAGE_KEY = "dsp2b:flash-notify";

type FlashPayload = {
  kind: NotifyKind;
  message: string;
};

function dispatch(kind: NotifyKind, message: string) {
  if (kind === "success") {
    toast.success(message);
  } else if (kind === "error") {
    toast.error(message);
  } else {
    toast.info(message);
  }
}

export const notify = {
  success(message: string) {
    toast.success(message);
  },
  error(message: string) {
    toast.error(message);
  },
  info(message: string) {
    toast.info(message);
  },
  /** 全页跳转前暂存一条提示，目标页加载后只弹出一次 */
  next(kind: NotifyKind, message: string) {
    if (typeof window === "undefined") return;
    try {
      const payload: FlashPayload = { kind, message };
      window.sessionStorage.setItem(FLASH_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // 禁用存储时静默跳过
    }
  },
  /** 消费并弹出全页跳转前暂存的提示 */
  flush() {
    if (typeof window === "undefined") return;
    try {
      const raw = window.sessionStorage.getItem(FLASH_STORAGE_KEY);
      if (!raw) return;
      window.sessionStorage.removeItem(FLASH_STORAGE_KEY);
      const parsed = JSON.parse(raw) as Partial<FlashPayload>;
      if (!parsed.message) return;
      const kind: NotifyKind =
        parsed.kind === "success" || parsed.kind === "error" || parsed.kind === "info"
          ? parsed.kind
          : "info";
      dispatch(kind, parsed.message);
    } catch {
      // 忽略损坏的缓存
    }
  },
};
