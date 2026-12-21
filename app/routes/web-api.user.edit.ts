import type { ActionFunctionArgs } from "react-router";
import { ErrUser } from "~/code/user";
import prisma from "~/db.server";
import {
  authenticator,
  checkPassword,
  newPasswordFields,
} from "~/services/auth.server";
import { UserSvc } from "~/services/user.server.ts";
import { checkSameOrigin } from "~/utils/csrf.server";
import { errBadRequest } from "~/utils/errcode";
import { success } from "~/utils/httputils";
import { jsonData, ossFileUrl } from "~/utils/utils.server";

export async function action({ request }: ActionFunctionArgs) {
  const csrfError = checkSameOrigin(request);
  if (csrfError) {
    return csrfError;
  }
  const user = await authenticator.isAuthenticated(request);
  if (!user) {
    return errBadRequest(request, ErrUser.UserNotLogin);
  }
  const m = await prisma.user.findUnique({
    where: {
      id: user.id,
    },
    select: {
      id: true,
      username: true,
      avatar: true,
      password: true,
    },
  });
  if (!m) {
    return errBadRequest(request, ErrUser.UserNotExist);
  }
  const data = await jsonData<{
    action?: "avatar";
    url?: string;
    description: string;
    password?: string;
    new_password?: string;
    repassword?: string;
  }>(request);
  if (data.action === "avatar" && data.url) {
    await prisma.user.update({
      where: { id: user.id },
      data: { avatar: data.url },
    });
    return success({
      url: ossFileUrl(data.url),
    });
  }
  if (data.new_password) {
    if (data.new_password !== data.repassword) {
      return errBadRequest(request, ErrUser.PasswordNotMatch);
    }
    if (!UserSvc.isStrongPassword(data.new_password)) {
      return errBadRequest(request, ErrUser.PasswordTooSimple);
    }
    // 没有密码的第三方账号可以直接设置密码
    if (m.password) {
      if (!data.password) {
        return errBadRequest(request, ErrUser.PasswordIsWrong);
      }
      if (!checkPassword(m.password, data.password)) {
        return errBadRequest(request, ErrUser.PasswordIsWrong);
      }
    }
  }
  // 只在改密码时写密码和改密码时间，保存简介不动密码
  await prisma.user.update({
    where: { id: user.id },
    data: {
      description: data.description,
      ...(data.new_password ? newPasswordFields(data.new_password) : {}),
    },
  });
  const resp = await success();
  if (data.new_password) {
    // 改密码后其他设备的登录失效，当前设备重新签发会话保持登录
    const setCookie = await authenticator.commitUserSession(request, {
      id: m.id,
      username: m.username,
      avatar: m.avatar || "",
    });
    resp.headers.append("Set-Cookie", setCookie);
  }
  return resp;
}
