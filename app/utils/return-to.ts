const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f]/;
const SCHEME_RE = /(?:^|\/)[a-zA-Z][a-zA-Z0-9+.-]*:/;

const BLOCKED_ROOT_SEGMENTS = new Set([
  "login",
  "register",
  "reset",
  "logout",
  "web-api",
]);

const BLOCKED_LOCALE_CHILD_SEGMENTS = new Set([
  "login",
  "register",
  "reset",
  "logout",
]);

function hasUnsafeChars(candidate: string): boolean {
  if (!candidate.startsWith("/")) return true;
  if (candidate.startsWith("//")) return true;
  if (candidate.includes("//")) return true;
  if (candidate.includes("\\")) return true;
  if (CONTROL_CHAR_RE.test(candidate)) return true;
  if (SCHEME_RE.test(candidate)) return true;
  return false;
}

function isBlockedPath(pathname: string): boolean {
  const segments = pathname
    .split("/")
    .filter(Boolean)
    .map((s) => s.toLowerCase());
  if (segments.length === 0) return false;
  if (BLOCKED_ROOT_SEGMENTS.has(segments[0])) return true;
  if (segments.length >= 2 && BLOCKED_LOCALE_CHILD_SEGMENTS.has(segments[1])) {
    return true;
  }
  return false;
}

// 仅接受本站相对路径，拒绝外部跳转、协议、双斜杠、反斜杠、控制字符（含多层解码后）及认证/接口路径
export function safeReturnTo(value: string | null | undefined): string | null {
  if (typeof value !== "string" || value.length === 0) {
    return null;
  }
  if (hasUnsafeChars(value)) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(value, "https://dsp2b.invalid");
  } catch {
    return null;
  }
  if (parsed.origin !== "https://dsp2b.invalid") {
    return null;
  }

  // 逐层解码检查，防止 %2f%2f、%5c、%252f、%0d%0a 等绕过
  let current = value;
  for (let i = 0; i < 5; i++) {
    let decoded: string;
    try {
      decoded = decodeURIComponent(current);
    } catch {
      // 例如 ?keyword=100%25：解出单独的 % 后没有下一层可解了。首层就解不开的才拒绝
      if (i === 0) return null;
      break;
    }
    if (hasUnsafeChars(decoded)) {
      return null;
    }
    let decodedPath: string;
    try {
      decodedPath = new URL(decoded, "https://dsp2b.invalid").pathname;
    } catch {
      return null;
    }
    if (isBlockedPath(decodedPath)) {
      return null;
    }
    if (decoded === current) {
      break;
    }
    current = decoded;
  }

  if (isBlockedPath(parsed.pathname)) {
    return null;
  }

  return `${parsed.pathname}${parsed.search}${parsed.hash}`;
}

export function resolveReturnTo(
  value: string | null | undefined,
  locale: string
): string {
  return safeReturnTo(value) ?? `/${locale}`;
}

export function extractLocaleFromPath(
  path: string | null | undefined
): "zh-CN" | "en" | null {
  if (!path || !path.startsWith("/")) return null;
  const first = path.split("/")[1]?.toLowerCase();
  if (first === "zh-cn") return "zh-CN";
  if (first === "en") return "en";
  return null;
}

export function buildLoginUrl(
  locale: string,
  returnTo?: string | null,
  extraParams?: Record<string, string | undefined>
): string {
  const params = new URLSearchParams();
  const safe = safeReturnTo(returnTo);
  if (safe) {
    params.set("return_to", safe);
  }
  if (extraParams) {
    for (const [k, v] of Object.entries(extraParams)) {
      if (v) params.set(k, v);
    }
  }
  const qs = params.toString();
  return qs ? `/${locale}/login?${qs}` : `/${locale}/login`;
}

export function buildAuthModeUrl(
  locale: string,
  mode: "login" | "register" | "reset",
  returnTo?: string | null
): string {
  const safe = safeReturnTo(returnTo);
  if (!safe) {
    return `/${locale}/${mode}`;
  }
  const params = new URLSearchParams({ return_to: safe });
  return `/${locale}/${mode}?${params.toString()}`;
}

export function normalizeVerifyCodeInput(raw: string): string {
  return raw.replace(/\D/g, "").slice(0, 6);
}

export function computeRemainingSeconds(
  deadlineMs: number | null,
  nowMs: number
): number {
  if (!deadlineMs || deadlineMs <= nowMs) {
    return 0;
  }
  return Math.ceil((deadlineMs - nowMs) / 1000);
}

export function checkPasswordRules(password: string): {
  minLength: boolean;
  hasLetter: boolean;
  hasDigit: boolean;
  allMet: boolean;
} {
  const minLength = password.length >= 8;
  const hasLetter = /[A-Za-z]/.test(password);
  const hasDigit = /\d/.test(password);
  return {
    minLength,
    hasLetter,
    hasDigit,
    allMet: minLength && hasLetter && hasDigit,
  };
}
