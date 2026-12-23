export const ALLOWED_EMAIL_DOMAINS = [
  "qq.com",
  "gmail.com",
  "outlook.com",
  "163.com",
] as const;

export type AuthField = "email" | "code" | "username" | "password";
export type InputErrorKey =
  | "email_invalid"
  | "email_domain_not_allowed"
  | "code_required"
  | "username_required"
  | "username_invalid"
  | "password_required"
  | "password_too_simple";

export type FieldErrorKeys = Partial<Record<AuthField, InputErrorKey>>;

const ALLOWED_DOMAIN_SET = new Set<string>(ALLOWED_EMAIL_DOMAINS);

function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export function normalizeEmail(raw: unknown): {
  trimmed: string;
  normalized: string;
} {
  const trimmed = asString(raw).trim();
  return {
    trimmed,
    normalized: trimmed.toLowerCase(),
  };
}

// 找回密码时兼容历史库里大小写不同的邮箱：同时匹配小写、仅域名小写和用户输入原文
export function emailLookupCandidates(raw: unknown): string[] {
  const { trimmed, normalized } = normalizeEmail(raw);
  if (!trimmed) {
    return [];
  }
  const candidates = new Set<string>([normalized]);
  const atIndex = trimmed.lastIndexOf("@");
  if (atIndex > 0 && atIndex < trimmed.length - 1) {
    const local = trimmed.slice(0, atIndex);
    const domain = trimmed.slice(atIndex + 1).toLowerCase();
    candidates.add(`${local}@${domain}`);
  }
  candidates.add(trimmed);
  return Array.from(candidates);
}

export function isValidEmailFormat(email: string): boolean {
  const trimmed = email.trim();
  if (!trimmed || trimmed.length > 254 || /\s/.test(trimmed)) {
    return false;
  }
  const parts = trimmed.split("@");
  if (parts.length !== 2) {
    return false;
  }
  const [local, domain] = parts;
  if (!local || local.length > 64 || !domain || domain.length > 253) {
    return false;
  }
  if (
    local.startsWith(".") ||
    local.endsWith(".") ||
    local.includes("..") ||
    domain.startsWith(".") ||
    domain.endsWith(".") ||
    domain.includes("..")
  ) {
    return false;
  }
  const labels = domain.split(".");
  if (labels.length < 2) {
    return false;
  }
  return labels.every(
    (label) =>
      label.length >= 1 &&
      label.length <= 63 &&
      /^[a-zA-Z0-9-]+$/.test(label) &&
      !label.startsWith("-") &&
      !label.endsWith("-")
  );
}

// 必须匹配完整域名，防止 evilqq.com 或 sub.qq.com 绕过
export function isAllowedEmailDomain(email: string): boolean {
  const { normalized } = normalizeEmail(email);
  if (!isValidEmailFormat(normalized)) {
    return false;
  }
  const domain = normalized.split("@")[1];
  return ALLOWED_DOMAIN_SET.has(domain);
}

export function isUsernameValid(username: string): boolean {
  const trimmed = username.trim();
  // 浏览器里没有 Buffer
  const bytes = new TextEncoder().encode(trimmed).length;
  return bytes >= 4 && bytes <= 20;
}

export function isStrongPassword(password: string): boolean {
  return checkPasswordRules(password).allMet;
}

export function isValidCodeFormat(code: string): boolean {
  return /^\d{6}$/.test(code.trim());
}

export function resolveSupportedLng(lng: unknown): "zh-CN" | "en" | null {
  if (lng === "zh-CN" || lng === "en") {
    return lng;
  }
  return null;
}

export function validateSendCodeInput(input: {
  email: unknown;
  purpose: unknown;
}): FieldErrorKeys {
  const errors: FieldErrorKeys = {};
  const { normalized } = normalizeEmail(input.email);
  if (!isValidEmailFormat(normalized)) {
    errors.email = "email_invalid";
  } else if (input.purpose === "register" && !isAllowedEmailDomain(normalized)) {
    errors.email = "email_domain_not_allowed";
  }
  return errors;
}

export function validateRegisterInput(input: {
  email: unknown;
  code: unknown;
  username: unknown;
  password: unknown;
}): FieldErrorKeys {
  const errors: FieldErrorKeys = {};
  const { normalized } = normalizeEmail(input.email);
  if (!isValidEmailFormat(normalized)) {
    errors.email = "email_invalid";
  } else if (!isAllowedEmailDomain(normalized)) {
    errors.email = "email_domain_not_allowed";
  }

  const code = asString(input.code).trim();
  if (!isValidCodeFormat(code)) {
    errors.code = "code_required";
  }

  const username = asString(input.username).trim();
  if (!username) {
    errors.username = "username_required";
  } else if (!isUsernameValid(username)) {
    errors.username = "username_invalid";
  }

  const password = asString(input.password);
  if (!password) {
    errors.password = "password_required";
  } else if (!isStrongPassword(password)) {
    errors.password = "password_too_simple";
  }

  return errors;
}

export function validateResetInput(input: {
  email: unknown;
  code: unknown;
  password: unknown;
}): FieldErrorKeys {
  const errors: FieldErrorKeys = {};
  const { normalized } = normalizeEmail(input.email);
  if (!isValidEmailFormat(normalized)) {
    errors.email = "email_invalid";
  }

  const code = asString(input.code).trim();
  if (!isValidCodeFormat(code)) {
    errors.code = "code_required";
  }

  const password = asString(input.password);
  if (!password) {
    errors.password = "password_required";
  } else if (!isStrongPassword(password)) {
    errors.password = "password_too_simple";
  }

  return errors;
}

export function validateLoginInput(input: {
  username: unknown;
  password: unknown;
}): FieldErrorKeys {
  const errors: FieldErrorKeys = {};
  const username = asString(input.username).trim();
  if (!username) {
    errors.username = "username_required";
  }
  const password = asString(input.password);
  if (!password) {
    errors.password = "password_required";
  }
  return errors;
}

/** 密码要求逐项是否满足，登录卡片和编辑资料页用来实时提示 */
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
