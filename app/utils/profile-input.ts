// 编辑资料的输入检查，页面和接口共用，不依赖数据库或框架。

import { checkPasswordRules } from "./account-input.ts";

export const MAX_DESCRIPTION_LENGTH = 200;

export type ProfileInputResult =
  | { ok: true; description?: string }
  | { ok: false; error: "description_invalid" | "description_too_long" };

// 没带 description 时返回不带字段的结果，调用方据此保持原值，不能清空已保存的简介。
export function validateProfileInput(raw: {
  description?: unknown;
}): ProfileInputResult {
  if (raw.description === undefined) {
    return { ok: true };
  }
  if (typeof raw.description !== "string") {
    return { ok: false, error: "description_invalid" };
  }
  if (raw.description.length > MAX_DESCRIPTION_LENGTH) {
    return { ok: false, error: "description_too_long" };
  }
  return { ok: true, description: raw.description };
}

// 上传路由生成的 key：images/avatar/<uuid>.<jpg|png|gif>，只认这一种形状。
const AVATAR_KEY_RE =
  /^images\/avatar\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(?:jpg|png|gif)$/;

export function isAvatarKey(value: unknown): value is string {
  return typeof value === "string" && AVATAR_KEY_RE.test(value);
}

export type PasswordField = "password" | "new_password";
export type PasswordFieldError =
  | "current_required"
  | "new_required"
  | "new_too_simple";

export type PasswordInputResult =
  | { ok: true; currentPassword: string; newPassword: string }
  | { ok: false; fieldErrors: Partial<Record<PasswordField, PasswordFieldError>> };

export function validatePasswordInput(
  raw: { password?: unknown; new_password?: unknown },
  hasPassword: boolean
): PasswordInputResult {
  const fieldErrors: Partial<Record<PasswordField, PasswordFieldError>> = {};
  const currentPassword =
    typeof raw.password === "string" ? raw.password : "";
  const newPassword =
    typeof raw.new_password === "string" ? raw.new_password : "";

  if (hasPassword && !currentPassword) {
    fieldErrors.password = "current_required";
  }
  if (!newPassword) {
    fieldErrors.new_password = "new_required";
  } else if (!checkPasswordRules(newPassword).allMet) {
    fieldErrors.new_password = "new_too_simple";
  }

  if (Object.keys(fieldErrors).length > 0) {
    return { ok: false, fieldErrors };
  }
  return { ok: true, currentPassword, newPassword };
}
