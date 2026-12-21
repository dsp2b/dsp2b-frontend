export type AuthMethod = "qq" | "discord" | "password";

export interface PendingAction<P = unknown> {
  kind: string;
  payload?: P;
}

export interface StoredPendingAction {
  action: PendingAction;
  pathname: string;
  expiresAt: number;
}

export const PENDING_ACTION_STORAGE_KEY = "dsp2b_pending_auth_action";
export const PENDING_ACTION_TTL_MS = 15 * 60 * 1000;
export const LAST_AUTH_METHOD_KEY = "dsp2b_last_auth_method";
export const OAUTH_SUCCESS_COOKIE = "dsp2b_oauth_ok";

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function isAuthMethod(value: unknown): value is AuthMethod {
  return value === "qq" || value === "discord" || value === "password";
}

export function readLastAuthMethod(storage: StorageLike | null): AuthMethod | null {
  if (!storage) return null;
  try {
    const value = storage.getItem(LAST_AUTH_METHOD_KEY);
    return isAuthMethod(value) ? value : null;
  } catch {
    return null;
  }
}

export function writeLastAuthMethod(
  storage: StorageLike | null,
  method: AuthMethod
): void {
  if (!storage) return;
  try {
    storage.setItem(LAST_AUTH_METHOD_KEY, method);
  } catch {
    // 隐私模式或存储受限时忽略
  }
}

export function savePendingAction(
  storage: StorageLike | null,
  action: PendingAction,
  pathname: string,
  nowMs: number = Date.now()
): void {
  if (!storage) return;
  const record: StoredPendingAction = {
    action,
    pathname,
    expiresAt: nowMs + PENDING_ACTION_TTL_MS,
  };
  try {
    storage.setItem(PENDING_ACTION_STORAGE_KEY, JSON.stringify(record));
  } catch {
    // 存储不可用时忽略
  }
}

export function clearPendingAction(storage: StorageLike | null): void {
  if (!storage) return;
  try {
    storage.removeItem(PENDING_ACTION_STORAGE_KEY);
  } catch {
    // 忽略
  }
}

// 仅在未过期且回到同一路径时取出并立即清除，确保最多执行一次
export function consumePendingActionForPath(
  storage: StorageLike | null,
  currentPathname: string,
  nowMs: number = Date.now()
): PendingAction | null {
  if (!storage) return null;
  let raw: string | null = null;
  try {
    raw = storage.getItem(PENDING_ACTION_STORAGE_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    clearPendingAction(storage);
    return null;
  }

  if (!parsed || typeof parsed !== "object") {
    clearPendingAction(storage);
    return null;
  }

  const record = parsed as Partial<StoredPendingAction>;
  if (
    typeof record.expiresAt !== "number" ||
    nowMs > record.expiresAt ||
    typeof record.pathname !== "string" ||
    !record.action ||
    typeof record.action.kind !== "string"
  ) {
    clearPendingAction(storage);
    return null;
  }

  if (record.pathname !== currentPathname) {
    return null;
  }

  clearPendingAction(storage);
  return record.action;
}

export function consumeOAuthSuccessCookie(): "qq" | "discord" | null {
  if (typeof document === "undefined") return null;
  const match = document.cookie.match(
    new RegExp(`(?:^|;\\s*)${OAUTH_SUCCESS_COOKIE}=([^;]+)`)
  );
  if (!match) return null;
  const value = decodeURIComponent(match[1]);
  const secure =
    typeof window !== "undefined" && window.location.protocol === "https:"
      ? "; Secure"
      : "";
  document.cookie = `${OAUTH_SUCCESS_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax${secure}`;
  if (value === "qq" || value === "discord") {
    return value;
  }
  return null;
}
