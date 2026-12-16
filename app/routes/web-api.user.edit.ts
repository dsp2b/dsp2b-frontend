import type { ActionFunctionArgs } from "react-router";
import { ErrUser } from "~/code/user";
import prisma from "~/db.server";
import { authenticator } from "~/services/auth.server";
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
    if (m.password) {
      if (!data.password) {
        return errBadRequest(request, ErrUser.PasswordIsWrong);
      }
      if (!UserSvc.checkPassword(m, data.password)) {
        return errBadRequest(request, ErrUser.PasswordIsWrong);
      }
    }
    m.password = UserSvc.hashPassword(data.new_password);
  }
  m.description = data.description;
  await prisma.user.update({
    where: { id: user.id },
    data: {
      description: data.description,
      password: m.password,
    },
  });
  return success();
}
