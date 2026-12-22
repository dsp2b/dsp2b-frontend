export type NotifyKind = "success" | "error" | "info";

const FLASH_STORAGE_KEY = "dsp2b:flash-notify";

type FlashPayload = {
  kind: NotifyKind;
  message: string;
};

let toasterActivated = false;
let activateToasterListener: (() => void) | null = null;
let toasterReady = false;
let resolveToasterReady: (() => void) | null = null;
let toasterReadyPromise: Promise<void> | null = null;

function ensureToasterReady(): Promise<void> {
  if (toasterReady) return Promise.resolve();
  toasterActivated = true;
  activateToasterListener?.();
  if (!toasterReadyPromise) {
    toasterReadyPromise = new Promise<void>((resolve) => {
      resolveToasterReady = resolve;
    });
  }
  return toasterReadyPromise;
}

/** 供 MainLayout 订阅：首次真正弹出提示时再挂载 Toaster，避免首屏加载 sonner */
export function subscribeToasterActivation(listener: () => void): () => void {
  activateToasterListener = listener;
  if (toasterActivated) {
    listener();
  }
  return () => {
    if (activateToasterListener === listener) {
      activateToasterListener = null;
    }
  };
}

/** 供懒加载的 Toaster 挂载完成后通知，确保首条提示不丢失 */
export function markToasterReady(): void {
  toasterReady = true;
  resolveToasterReady?.();
  resolveToasterReady = null;
}

function dispatch(kind: NotifyKind, message: string) {
  if (typeof window === "undefined") return;
  void Promise.all([import("sonner"), ensureToasterReady()]).then(
    ([{ toast }]) => {
      if (kind === "success") {
        toast.success(message);
      } else if (kind === "error") {
        toast.error(message);
      } else {
        toast.info(message);
      }
    }
  );
}

export const notify = {
  success(message: string) {
    dispatch("success", message);
  },
  error(message: string) {
    dispatch("error", message);
  },
  info(message: string) {
    dispatch("info", message);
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
