import type { Prisma } from "@prisma/client";
import { randomBytes } from "node:crypto";
import type { ActionFunctionArgs } from "react-router";
import type { TFunction } from "i18next";
import { ErrUser } from "~/code/user";
import prisma from "~/db.server";
import i18next from "~/i18next.server";
import {
  authenticator,
  checkPassword,
  newPasswordFields,
} from "~/services/auth.server";
import { type AttemptLimit, LimitSvc } from "~/services/limit.server";
import { UserSvc } from "~/services/user.server.ts";
import {
  type AuthField,
  type FieldErrorKeys,
  type InputErrorKey,
  emailLookupCandidates,
  isAllowedEmailDomain,
  isValidEmailFormat,
  normalizeEmail,
  resolveSupportedLng,
  validateLoginInput,
  validateRegisterInput,
  validateResetInput,
  validateSendCodeInput,
} from "~/utils/account-input";
import { clientIp } from "~/utils/client-ip";
import { checkSameOrigin } from "~/utils/csrf.server";
import { json, success } from "~/utils/httputils";
import { ossFileUrl } from "~/utils/utils.server";
import {
  VERIFY_CODE_EXPIRES_IN_SECONDS,
  VERIFY_CODE_MAX_ATTEMPTS,
  VERIFY_CODE_RETRY_AFTER_MS,
  VERIFY_CODE_RETRY_AFTER_SECONDS,
  type VerifyCodePurpose,
  evaluateVerifyCodeRecord,
  generateVerifyCode,
  getResendWaitSeconds,
  isVerifyCodePurpose,
} from "~/utils/verify-code";

type FieldErrorCodes = Partial<Record<AuthField, number>>;
type FieldErrorMessages = Partial<Record<AuthField, string>>;

const FIELD_ORDER: readonly AuthField[] = [
  "email",
  "code",
  "username",
  "password",
];

// 按“IP + 用户名”计数：网吧、校园网里很多人共用一个 IP，互不影响
const LOGIN_LIMIT: AttemptLimit = {
  action: "login_fail",
  windowSeconds: 15 * 60,
  max: 10,
};
// 只能按 IP 计数。每个邮箱另有 60 秒间隔；窗口短，共用 IP 的人碰到上限也很快恢复
const SEND_CODE_LIMIT: AttemptLimit = {
  action: "send_code",
  windowSeconds: 10 * 60,
  max: 20,
};

const INPUT_ERROR_TO_CODE: Record<InputErrorKey, number> = {
  email_invalid: ErrUser.EmailInvalid,
  email_domain_not_allowed: ErrUser.RequestRegisterEmailSuffixNotAllow,
  code_required: ErrUser.VerifyCodeRequired,
  username_required: ErrUser.UsernameIsRequire,
  username_invalid: ErrUser.UsernameInvalid,
  password_required: ErrUser.PasswordIsRequire,
  password_too_simple: ErrUser.PasswordTooSimple,
};

function mapInputErrors(keys: FieldErrorKeys): FieldErrorCodes {
  const result: FieldErrorCodes = {};
  for (const field of FIELD_ORDER) {
    const key = keys[field];
    if (key) {
      result[field] = INPUT_ERROR_TO_CODE[key];
    }
  }
  return result;
}

function buildFieldErrorResponse(
  t: TFunction,
  fieldCodes: FieldErrorCodes,
  interpolation?: Partial<Record<AuthField, Record<string, unknown>>>,
  status = 400
): Response {
  const fieldErrors: FieldErrorMessages = {};
  let primaryCode = -1;
  let primaryMsg = "";

  for (const field of FIELD_ORDER) {
    const code = fieldCodes[field];
    if (code === undefined) continue;
    const opts = interpolation?.[field];
    const msg = opts ? t(String(code), opts) : t(String(code));
    fieldErrors[field] = msg;
    if (primaryCode === -1) {
      primaryCode = code;
      primaryMsg = msg;
    }
  }

  return json(
    {
      code: primaryCode,
      msg: primaryMsg || t("-1"),
      fieldErrors,
    },
    { status }
  );
}

function tooManyAttempts(t: TFunction, field: AuthField, rule: AttemptLimit): Response {
  return buildFieldErrorResponse(
    t,
    { [field]: ErrUser.LimitTooMany },
    { [field]: { minutes: rule.windowSeconds / 60 } },
    429
  );
}

class CodeConsumedError extends Error {}
class EmailAlreadyRegisteredError extends Error {}

function isUniqueConstraintError(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    (err as { code?: unknown }).code === "P2002"
  );
}

// 两个事务同时改同一条记录时 MongoDB 会让其中一个失败（P2034），重跑即可得到确定的结果
async function transactionWithRetry<T>(
  fn: (tx: Prisma.TransactionClient) => Promise<T>
): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await prisma.$transaction(fn);
    } catch (err) {
      if ((err as { code?: unknown } | null)?.code !== "P2034" || attempt >= 5) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, attempt * 20));
    }
  }
}

interface ClaimedVerifyCode {
  id: string;
  code: string;
}

// 先原子扣减一次机会再比对，避免并发猜码突破 5 次上限
async function verifyAndClaimCode(
  normalizedEmail: string,
  codeInput: string,
  purpose: VerifyCodePurpose,
  nowMs: number
): Promise<
  | { ok: true; record: ClaimedVerifyCode }
  | { ok: false; errorCode: number }
> {
  const record = await prisma.email_verify_code.findUnique({
    where: { email: normalizedEmail },
  });
  const decision = evaluateVerifyCodeRecord(
    record,
    { email: normalizedEmail, code: codeInput, purpose },
    nowMs
  );
  if (!record || (!decision.ok && decision.reason !== "mismatch")) {
    const reason = decision.ok ? "missing" : decision.reason;
    return {
      ok: false,
      errorCode:
        reason === "expired"
          ? ErrUser.VerifyCodeExpired
          : reason === "too_many_attempts"
            ? ErrUser.VerifyCodeTooManyAttempts
            : ErrUser.VerifyCodeInvalid,
    };
  }

  const claimed = await prisma.email_verify_code.updateMany({
    where: {
      id: record.id,
      code: record.code,
      purpose,
      attempts: { lt: VERIFY_CODE_MAX_ATTEMPTS },
    },
    data: {
      attempts: { increment: 1 },
    },
  });

  if (claimed.count !== 1) {
    const latest = await prisma.email_verify_code.findUnique({
      where: { id: record.id },
      select: { code: true, attempts: true },
    });
    if (
      latest &&
      latest.code === record.code &&
      latest.attempts >= VERIFY_CODE_MAX_ATTEMPTS
    ) {
      return { ok: false, errorCode: ErrUser.VerifyCodeTooManyAttempts };
    }
    return { ok: false, errorCode: ErrUser.VerifyCodeInvalid };
  }

  if (!decision.ok) {
    return { ok: false, errorCode: ErrUser.VerifyCodeInvalid };
  }

  return { ok: true, record: { id: record.id, code: record.code } };
}

// 原子占用 60 秒发码间隔并写入新验证码：并发请求只有一个成功，不会连发多封邮件。
// 返回 0 表示已写入，否则是还要等待的秒数
async function claimSendSlot(
  email: string,
  purpose: VerifyCodePurpose,
  code: string,
  nowMs: number
): Promise<number> {
  const data = { code, purpose, attempts: 0, createtime: new Date(nowMs) };
  const updated = await prisma.email_verify_code.updateMany({
    where: {
      email,
      createtime: { lte: new Date(nowMs - VERIFY_CODE_RETRY_AFTER_MS) },
    },
    data,
  });
  if (updated.count > 0) {
    return 0;
  }
  try {
    await prisma.email_verify_code.create({ data: { email, ...data } });
    return 0;
  } catch (err) {
    if (!isUniqueConstraintError(err)) {
      throw err;
    }
    const existing = await prisma.email_verify_code.findUnique({
      where: { email },
      select: { createtime: true },
    });
    return Math.max(1, getResendWaitSeconds(existing?.createtime, nowMs));
  }
}

// 验证码正确但其他字段未通过时归还这次尝试次数，不让用户重新发码
async function refundVerifyCodeAttempt(record: ClaimedVerifyCode) {
  await prisma.email_verify_code.updateMany({
    where: {
      id: record.id,
      code: record.code,
      attempts: { gt: 0 },
    },
    data: {
      attempts: { decrement: 1 },
    },
  });
}

async function handleSendCode(
  request: Request,
  body: Record<string, unknown>,
  locale: string,
  t: TFunction
): Promise<Response> {
  const purpose = body.purpose;
  if (!isVerifyCodePurpose(purpose)) {
    return json({ code: -1, msg: t("-1") }, { status: 400 });
  }

  const fieldCodes = mapInputErrors(
    validateSendCodeInput({ email: body.email, purpose })
  );
  if (Object.keys(fieldCodes).length > 0) {
    return buildFieldErrorResponse(t, fieldCodes);
  }

  // 取不到地址时不限制：宁可放过，也不让所有人共用一个名额
  const ip = clientIp(request);
  if (ip && !(await LimitSvc.take(SEND_CODE_LIMIT, [ip]))) {
    return tooManyAttempts(t, "email", SEND_CODE_LIMIT);
  }

  const { normalized: normalizedEmail } = normalizeEmail(body.email);
  const candidates = emailLookupCandidates(body.email);
  const nowMs = Date.now();

  if (purpose === "register") {
    const existingUser = await prisma.user.findFirst({
      where: { email: { in: candidates } },
      select: { id: true },
    });
    if (existingUser) {
      return buildFieldErrorResponse(t, {
        email: ErrUser.RequestRegisterEmailAlreadyRegister,
      });
    }

    const code = generateVerifyCode();
    const waitSeconds = await claimSendSlot(
      normalizedEmail,
      "register",
      code,
      nowMs
    );
    if (waitSeconds > 0) {
      return buildFieldErrorResponse(
        t,
        { email: ErrUser.VerifyCodeRetryAfter },
        { email: { seconds: waitSeconds } }
      );
    }

    try {
      await UserSvc.sendAuthVerifyEmail({
        lng: locale,
        to: normalizedEmail,
        purpose: "register",
        code,
      });
    } catch (err) {
      console.error("Failed to send registration verification email:", err);
      // 发信失败时删掉新记录，避免用户空等 60 秒
      await prisma.email_verify_code.deleteMany({
        where: { email: normalizedEmail, code },
      });
      return buildFieldErrorResponse(t, { email: ErrUser.SendEmailFailed });
    }

    return success({
      retryAfter: VERIFY_CODE_RETRY_AFTER_SECONDS,
      expiresIn: VERIFY_CODE_EXPIRES_IN_SECONDS,
    });
  }

  // reset：无论邮箱是否存在，60 秒冷却、状态码、响应体都保持一致，也不等待发信服务器
  const targetUser = await prisma.user.findFirst({
    where: { email: { in: candidates } },
    select: { id: true, username: true },
  });
  // 未注册邮箱写入永远对不上的占位码，保证冷却时间和后续输错验证码的表现一致
  const code = targetUser
    ? generateVerifyCode()
    : "none:" + randomBytes(8).toString("hex");
  const waitSeconds = await claimSendSlot(normalizedEmail, "reset", code, nowMs);
  if (waitSeconds > 0) {
    return buildFieldErrorResponse(
      t,
      { email: ErrUser.VerifyCodeRetryAfter },
      { email: { seconds: waitSeconds } }
    );
  }
  if (targetUser) {
    void UserSvc.sendAuthVerifyEmail({
      lng: locale,
      to: normalizedEmail,
      purpose: "reset",
      code,
      username: targetUser.username,
    }).catch((err) => {
      console.error("Failed to send reset verification email:", err);
    });
  }

  return success({
    retryAfter: VERIFY_CODE_RETRY_AFTER_SECONDS,
    expiresIn: VERIFY_CODE_EXPIRES_IN_SECONDS,
  });
}

async function handleRegister(
  request: Request,
  body: Record<string, unknown>,
  t: TFunction
): Promise<Response> {
  const fieldCodes = mapInputErrors(
    validateRegisterInput({
      email: body.email,
      code: body.code,
      username: body.username,
      password: body.password,
    })
  );

  const { normalized: normalizedEmail } = normalizeEmail(body.email);
  const candidates = emailLookupCandidates(body.email);
  const codeInput = typeof body.code === "string" ? body.code.trim() : "";
  const username =
    typeof body.username === "string" ? body.username.trim() : "";
  const password = typeof body.password === "string" ? body.password : "";

  if (!fieldCodes.email) {
    const existingEmail = await prisma.user.findFirst({
      where: { email: { in: candidates } },
      select: { id: true },
    });
    if (existingEmail) {
      fieldCodes.email = ErrUser.RequestRegisterEmailAlreadyRegister;
    }
  }

  if (!fieldCodes.username) {
    const existingName = await prisma.user.findUnique({
      where: { username },
      select: { id: true },
    });
    if (existingName) {
      fieldCodes.username = ErrUser.UsernameExist;
    }
  }

  let claimedRecord: ClaimedVerifyCode | null = null;
  if (
    !fieldCodes.code &&
    isValidEmailFormat(normalizedEmail) &&
    isAllowedEmailDomain(normalizedEmail) &&
    !fieldCodes.email
  ) {
    const check = await verifyAndClaimCode(
      normalizedEmail,
      codeInput,
      "register",
      Date.now()
    );
    if (!check.ok) {
      fieldCodes.code = check.errorCode;
    } else {
      claimedRecord = check.record;
    }
  }

  if (Object.keys(fieldCodes).length > 0) {
    if (claimedRecord) {
      await refundVerifyCodeAttempt(claimedRecord);
    }
    return buildFieldErrorResponse(t, fieldCodes);
  }

  if (!claimedRecord) {
    return buildFieldErrorResponse(t, { code: ErrUser.VerifyCodeInvalid });
  }

  try {
    const created = await transactionWithRetry(async (tx) => {
      const consumed = await tx.email_verify_code.deleteMany({
        where: {
          id: claimedRecord.id,
          code: claimedRecord.code,
          purpose: "register",
        },
      });
      if (consumed.count !== 1) {
        throw new CodeConsumedError();
      }
      const existingEmail = await tx.user.findFirst({
        where: { email: { in: candidates } },
        select: { id: true },
      });
      if (existingEmail) {
        throw new EmailAlreadyRegisteredError();
      }
      return tx.user.create({
        data: {
          username,
          email: normalizedEmail,
          ...newPasswordFields(password),
        },
        select: { id: true, username: true, avatar: true },
      });
    });

    const setCookie = await authenticator.commitUserSession(
      request,
      {
        id: created.id,
        username: created.username,
        avatar: ossFileUrl(created.avatar),
      },
      "user-pass"
    );

    return json(
      { code: 0, msg: "success", data: { username: created.username } },
      { headers: { "Set-Cookie": setCookie } }
    );
  } catch (err) {
    if (err instanceof CodeConsumedError) {
      return buildFieldErrorResponse(t, { code: ErrUser.VerifyCodeInvalid });
    }
    if (err instanceof EmailAlreadyRegisteredError) {
      await refundVerifyCodeAttempt(claimedRecord);
      return buildFieldErrorResponse(t, {
        email: ErrUser.RequestRegisterEmailAlreadyRegister,
      });
    }
    if (isUniqueConstraintError(err)) {
      await refundVerifyCodeAttempt(claimedRecord);
      return buildFieldErrorResponse(t, { username: ErrUser.UsernameExist });
    }
    throw err;
  }
}

async function handleReset(
  request: Request,
  body: Record<string, unknown>,
  t: TFunction
): Promise<Response> {
  const fieldCodes = mapInputErrors(
    validateResetInput({
      email: body.email,
      code: body.code,
      password: body.password,
    })
  );

  const { normalized: normalizedEmail } = normalizeEmail(body.email);
  const candidates = emailLookupCandidates(body.email);
  const codeInput = typeof body.code === "string" ? body.code.trim() : "";
  const password = typeof body.password === "string" ? body.password : "";

  let claimedRecord: ClaimedVerifyCode | null = null;
  if (!fieldCodes.email && !fieldCodes.code) {
    const check = await verifyAndClaimCode(
      normalizedEmail,
      codeInput,
      "reset",
      Date.now()
    );
    if (!check.ok) {
      fieldCodes.code = check.errorCode;
    } else {
      claimedRecord = check.record;
    }
  }

  if (Object.keys(fieldCodes).length > 0) {
    if (claimedRecord) {
      await refundVerifyCodeAttempt(claimedRecord);
    }
    return buildFieldErrorResponse(t, fieldCodes);
  }

  if (!claimedRecord) {
    return buildFieldErrorResponse(t, { code: ErrUser.VerifyCodeInvalid });
  }

  try {
    const updated = await transactionWithRetry(async (tx) => {
      const consumed = await tx.email_verify_code.deleteMany({
        where: {
          id: claimedRecord.id,
          code: claimedRecord.code,
          purpose: "reset",
        },
      });
      if (consumed.count !== 1) {
        throw new CodeConsumedError();
      }
      const target = await tx.user.findFirst({
        where: { email: { in: candidates } },
        select: { id: true, username: true, avatar: true },
      });
      if (!target) {
        throw new CodeConsumedError();
      }
      return tx.user.update({
        where: { id: target.id },
        data: newPasswordFields(password),
        select: { id: true, username: true, avatar: true },
      });
    });

    const setCookie = await authenticator.commitUserSession(
      request,
      {
        id: updated.id,
        username: updated.username,
        avatar: ossFileUrl(updated.avatar),
      },
      "user-pass"
    );

    return json(
      { code: 0, msg: "success", data: { username: updated.username } },
      { headers: { "Set-Cookie": setCookie } }
    );
  } catch (err) {
    if (err instanceof CodeConsumedError) {
      return buildFieldErrorResponse(t, { code: ErrUser.VerifyCodeInvalid });
    }
    throw err;
  }
}

async function handleLogin(
  request: Request,
  body: Record<string, unknown>,
  t: TFunction
): Promise<Response> {
  const fieldCodes = mapInputErrors(
    validateLoginInput({
      username: body.username,
      password: body.password,
    })
  );
  if (Object.keys(fieldCodes).length > 0) {
    return buildFieldErrorResponse(t, fieldCodes);
  }

  const username = (body.username as string).trim();
  const password = body.password as string;

  const attempt = [clientIp(request) ?? "unknown", username];
  if (!(await LimitSvc.take(LOGIN_LIMIT, attempt))) {
    return tooManyAttempts(t, "password", LOGIN_LIMIT);
  }

  const user = await prisma.user.findUnique({
    where: { username },
    select: { id: true, username: true, avatar: true, password: true },
  });

  // 用户名不存在和密码错误都跑一次密码比对，并返回完全相同的错误
  const passwordMatches = await checkPassword(user?.password, password);
  if (!user || !passwordMatches) {
    return buildFieldErrorResponse(t, { password: ErrUser.LoginFailed });
  }
  await LimitSvc.reset(LOGIN_LIMIT, attempt);

  const setCookie = await authenticator.commitUserSession(
    request,
    {
      id: user.id,
      username: user.username,
      avatar: ossFileUrl(user.avatar),
    },
    "user-pass"
  );

  return json(
    { code: 0, msg: "success", data: { username: user.username } },
    { headers: { "Set-Cookie": setCookie } }
  );
}

export async function action({ request }: ActionFunctionArgs) {
  const csrfError = checkSameOrigin(request);
  if (csrfError) {
    return csrfError;
  }

  if (request.method.toUpperCase() !== "POST") {
    return json({ code: -1, msg: "Method Not Allowed" }, { status: 405 });
  }

  let body: Record<string, unknown>;
  try {
    const parsed = await request.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      const locale = await i18next.getLocale(request);
      const t = await i18next.getFixedT(locale, "err_code");
      return json({ code: -1, msg: t("-1") }, { status: 400 });
    }
    body = parsed as Record<string, unknown>;
  } catch {
    const locale = await i18next.getLocale(request);
    const t = await i18next.getFixedT(locale, "err_code");
    return json({ code: -1, msg: t("-1") }, { status: 400 });
  }

  const locale =
    resolveSupportedLng(body.lng) ?? (await i18next.getLocale(request));
  const t = await i18next.getFixedT(locale, "err_code");

  switch (body.action) {
    case "sendCode":
      return handleSendCode(request, body, locale, t);
    case "register":
      return handleRegister(request, body, t);
    case "reset":
      return handleReset(request, body, t);
    case "login":
      return handleLogin(request, body, t);
    default:
      return json({ code: -1, msg: t("-1") }, { status: 400 });
  }
}
