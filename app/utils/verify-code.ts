import { randomInt, timingSafeEqual } from "node:crypto";

export const VERIFY_CODE_EXPIRES_IN_SECONDS = 1800;
export const VERIFY_CODE_EXPIRES_MS = VERIFY_CODE_EXPIRES_IN_SECONDS * 1000;
export const VERIFY_CODE_RETRY_AFTER_SECONDS = 60;
export const VERIFY_CODE_RETRY_AFTER_MS = VERIFY_CODE_RETRY_AFTER_SECONDS * 1000;
export const VERIFY_CODE_MAX_ATTEMPTS = 5;

export const VERIFY_CODE_PURPOSES = ["register", "reset"] as const;
export type VerifyCodePurpose = (typeof VERIFY_CODE_PURPOSES)[number];

export interface VerifyCodeRecord {
  email: string;
  code: string;
  purpose?: string | null;
  createtime: Date | number;
  attempts: number;
}

export type VerifyCodeDecision =
  | { ok: true }
  | {
      ok: false;
      reason:
        | "missing"
        | "purpose_mismatch"
        | "expired"
        | "too_many_attempts"
        | "mismatch";
    };

export function isVerifyCodePurpose(value: unknown): value is VerifyCodePurpose {
  return value === "register" || value === "reset";
}

export function generateVerifyCode(): string {
  return randomInt(0, 1_000_000).toString().padStart(6, "0");
}

function toTimestampMs(value: Date | number): number {
  return value instanceof Date ? value.getTime() : value;
}

export function getResendWaitSeconds(
  createtime: Date | number | null | undefined,
  nowMs = Date.now()
): number {
  if (createtime == null) {
    return 0;
  }
  const elapsed = nowMs - toTimestampMs(createtime);
  if (elapsed >= VERIFY_CODE_RETRY_AFTER_MS) {
    return 0;
  }
  const remainingMs = VERIFY_CODE_RETRY_AFTER_MS - Math.max(0, elapsed);
  return Math.min(
    VERIFY_CODE_RETRY_AFTER_SECONDS,
    Math.max(1, Math.ceil(remainingMs / 1000))
  );
}

export function isVerifyCodeExpired(
  createtime: Date | number,
  nowMs = Date.now()
): boolean {
  return nowMs - toTimestampMs(createtime) >= VERIFY_CODE_EXPIRES_MS;
}

export function codesMatch(stored: string, provided: string): boolean {
  const a = Buffer.from(stored, "utf8");
  const b = Buffer.from(provided, "utf8");
  if (a.length !== b.length) {
    return false;
  }
  return timingSafeEqual(a, b);
}

export function evaluateVerifyCodeRecord(
  record: VerifyCodeRecord | null | undefined,
  input: { email: string; code: string; purpose: VerifyCodePurpose },
  nowMs = Date.now()
): VerifyCodeDecision {
  if (!record || record.email !== input.email) {
    return { ok: false, reason: "missing" };
  }
  if (record.purpose !== input.purpose) {
    return { ok: false, reason: "purpose_mismatch" };
  }
  if (isVerifyCodeExpired(record.createtime, nowMs)) {
    return { ok: false, reason: "expired" };
  }
  if (record.attempts >= VERIFY_CODE_MAX_ATTEMPTS) {
    return { ok: false, reason: "too_many_attempts" };
  }
  if (!codesMatch(record.code, input.code)) {
    return { ok: false, reason: "mismatch" };
  }
  return { ok: true };
}
