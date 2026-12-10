import type { LoaderFunction } from "react-router";
import { ErrUser } from "~/code/user";
import prisma from "~/db.server";
import { authenticator, discordOAuth, qqOAuth } from "~/services/auth.server";
import { errBadRequest } from "~/utils/errcode";
import { json } from "~/utils/httputils";
import { startOAuthRedirect } from "~/utils/oauth/providers.server";

export const loader: LoaderFunction = async ({ request }) => {
  const url = new URL(request.url);
  const user = await authenticator.isAuthenticated(request);
  switch (url.searchParams.get("type")) {
    case "discord":
      if (user) {
        // 判断是否绑定了discord
        const discord = await prisma.oauth.findUnique({
          where: {
            user_id_type: {
              user_id: user.id,
              type: "discord",
            },
          },
        });
        if (discord) {
          return errBadRequest(request, ErrUser.BindDiscord);
        }
      }
      return startOAuthRedirect(discordOAuth);
    case "qq":
      if (user) {
        // 判断是否绑定了qq
        const qq = await prisma.oauth.findUnique({
          where: {
            user_id_type: {
              user_id: user.id,
              type: "qq",
            },
          },
        });
        if (qq) {
          return errBadRequest(request, ErrUser.BindDiscord);
        }
      }
      return startOAuthRedirect(qqOAuth);
  }
  return json({ code: 400, msg: "type is required" }, { status: 400 });
};
