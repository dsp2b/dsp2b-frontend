import type { ActionFunctionArgs } from "react-router";
import { ErrBuleprint, ErrUser } from "~/code/user";
import prisma from "~/db.server";
import i18next from "~/i18next.server";
import {
  authenticator,
  checkPassword,
  newPasswordFields,
} from "~/services/auth.server";
import { LimitSvc } from "~/services/limit.server";
import { checkSameOrigin } from "~/utils/csrf.server";
import { errBadRequest } from "~/utils/errcode";
import { json, success } from "~/utils/httputils";
import {
  isAvatarKey,
  validatePasswordInput,
  validateProfileInput,
  type PasswordFieldError,
} from "~/utils/profile-input";
import { ossFileUrl } from "~/utils/utils.server";

const PASSWORD_ERROR_CODES: Record<PasswordFieldError, number> = {
  current_required: ErrUser.PasswordIsWrong,
  new_required: ErrUser.PasswordIsRequire,
  new_too_simple: ErrUser.PasswordTooSimple,
};

export async function action({ request }: ActionFunctionArgs) {
  const csrfError = checkSameOrigin(request);
  if (csrfError) {
    return csrfError;
  }
  const user = await authenticator.isAuthenticated(request);
  if (!user) {
    return errBadRequest(request, ErrUser.UserNotLogin);
  }
  if (request.method.toUpperCase() !== "POST") {
    return errBadRequest(request, -1);
  }

  let body: Record<string, unknown>;
  try {
    const parsed = await request.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return errBadRequest(request, -1);
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return errBadRequest(request, -1);
  }

  switch (body.action) {
    case "profile":
      return handleProfile(request, user.id, body);
    case "password":
      return handlePassword(request, user.id, body);
    case "avatar":
      return handleAvatar(request, user.id, body);
    case "avatar_reset":
      return handleAvatarReset(request, user.id);
    default:
      return errBadRequest(request, -1);
  }
}

async function handleProfile(
  request: Request,
  userId: string,
  body: Record<string, unknown>
) {
  const m = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, description: true },
  });
  if (!m) {
    return errBadRequest(request, ErrUser.UserNotExist);
  }
  const parsed = validateProfileInput({ description: body.description });
  if (!parsed.ok) {
    const t = await i18next.getFixedT(request, "profile");
    const msg = t(parsed.error);
    return json(
      { code: -1, msg, fieldErrors: { description: msg } },
      { status: 400 }
    );
  }
  let description = m.description ?? "";
  if (parsed.description !== undefined) {
    // 只写简介，绝不碰密码；没带简介时不更新，保持原值
    const updated = await prisma.user.update({
      where: { id: userId },
      data: { description: parsed.description },
      select: { description: true },
    });
    description = updated.description ?? "";
  }
  return success({ description });
}

async function handlePassword(
  request: Request,
  userId: string,
  body: Record<string, unknown>
): Promise<Response> {
  const [result, limited] = await LimitSvc.limit(
    request,
    userId,
    "edit_password",
    "",
    LimitSvc.second(60),
    10,
    async (): Promise<Response> => {
      const t = await i18next.getFixedT(request, "err_code");
      const m = await prisma.user.findUnique({
        where: { id: userId },
        select: { id: true, username: true, avatar: true, password: true },
      });
      if (!m) {
        return errBadRequest(request, ErrUser.UserNotExist);
      }
      const parsed = validatePasswordInput(
        {
          password:
            body.password !== undefined ? body.password : body.current_password,
          new_password: body.new_password,
        },
        Boolean(m.password)
      );
      if (!parsed.ok) {
        const fieldErrors: Record<string, string> = {};
        let firstCode = -1;
        for (const field of ["password", "new_password"] as const) {
          const key = parsed.fieldErrors[field];
          if (!key) continue;
          const code = PASSWORD_ERROR_CODES[key];
          fieldErrors[field] = t(String(code));
          if (firstCode === -1) {
            firstCode = code;
          }
        }
        return json(
          {
            code: firstCode,
            msg: fieldErrors.password ?? fieldErrors.new_password,
            fieldErrors,
          },
          { status: 400 }
        );
      }

      // 没有密码的第三方账号可以直接设置密码
      if (m.password && !(await checkPassword(m.password, parsed.currentPassword))) {
        const msg = t(String(ErrUser.PasswordIsWrong));
        return json(
          {
            code: ErrUser.PasswordIsWrong,
            msg,
            fieldErrors: { password: msg },
          },
          { status: 400 }
        );
      }

      const updated = await prisma.user.update({
        where: { id: userId },
        data: newPasswordFields(parsed.newPassword),
        select: { id: true, username: true, avatar: true },
      });
      // 其他设备的会话因密码更新时间失效，当前设备重新签发会话保持登录
      const setCookie = await authenticator.commitUserSession(request, {
        id: updated.id,
        username: updated.username,
        avatar: ossFileUrl(updated.avatar),
      });
      return json(
        { code: 0, msg: "success", data: { username: updated.username } },
        { headers: { "Set-Cookie": setCookie } }
      );
    }
  );
  if (limited) {
    return errBadRequest(request, ErrUser.UploadTooMany);
  }
  return result!;
}

async function handleAvatar(
  request: Request,
  userId: string,
  body: Record<string, unknown>
) {
  const key = body.url !== undefined ? body.url : body.key;
  if (!isAvatarKey(key)) {
    return errBadRequest(request, ErrBuleprint.PicTypeInvalid);
  }
  await prisma.user.update({
    where: { id: userId },
    data: { avatar: key },
  });
  return success({ url: ossFileUrl(key), key });
}

async function handleAvatarReset(request: Request, userId: string) {
  await prisma.user.update({
    where: { id: userId },
    data: { avatar: null },
  });
  return success({ url: "", key: "" });
}
