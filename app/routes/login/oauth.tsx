import { type LoaderFunction, redirect } from "react-router";
import prisma from "~/db.server";
import i18next, { langCookie } from "~/i18next.server";
import { authenticator, discordOAuth, qqOAuth } from "~/services/auth.server";
import { resolveSupportedLng } from "~/utils/account-input";
import { safeReturnTo } from "~/utils/return-to";
import {
  buildOAuthErrorRedirect,
  resolveOAuthLocale,
  startOAuthFlow,
} from "./oauth-state.server";

function safeSameOriginReferer(request: Request): string | null {
  const referer = request.headers.get("Referer");
  if (!referer) return null;
  try {
    const reqUrl = new URL(request.url);
    const refUrl = new URL(referer);
    const reqHost = request.headers.get("Host") ?? reqUrl.host;
    if (refUrl.host !== reqHost) return null;
    return safeReturnTo(`${refUrl.pathname}${refUrl.search}${refUrl.hash}`);
  } catch {
    return null;
  }
}

export const loader: LoaderFunction = async ({ request }) => {
  const url = new URL(request.url);
  const user = await authenticator.isAuthenticated(request);
  const explicitReturnTo = safeReturnTo(url.searchParams.get("return_to"));
  const refererReturnTo = safeSameOriginReferer(request);

  const rawLangCookie = await langCookie.parse(request.headers.get("Cookie"));
  const cookieLng =
    resolveSupportedLng(url.searchParams.get("lng")) ??
    (typeof rawLangCookie === "string"
      ? resolveSupportedLng(rawLangCookie)
      : null) ??
    resolveSupportedLng(await i18next.getLocale(request));

  const lng = resolveOAuthLocale({
    returnTo: explicitReturnTo ?? refererReturnTo,
    cookieLng,
  });

  const returnTo =
    explicitReturnTo ?? (user ? (refererReturnTo ?? `/${lng}/user/edit`) : null);

  const type = url.searchParams.get("type");
  if (type === "discord") {
    if (user) {
      const discord = await prisma.oauth.findUnique({
        where: {
          user_id_type: {
            user_id: user.id,
            type: "discord",
          },
        },
      });
      if (discord) {
        return redirect(
          buildOAuthErrorRedirect({
            provider: "discord",
            reason: "already_bound",
            lng,
            returnTo,
            binding: true,
          })
        );
      }
    }
    return startOAuthFlow(discordOAuth, {
      returnTo,
      lng,
      binding: Boolean(user),
    });
  }

  if (type === "qq") {
    if (user) {
      const qq = await prisma.oauth.findUnique({
        where: {
          user_id_type: {
            user_id: user.id,
            type: "qq",
          },
        },
      });
      if (qq) {
        return redirect(
          buildOAuthErrorRedirect({
            provider: "qq",
            reason: "already_bound",
            lng,
            returnTo,
            binding: true,
          })
        );
      }
    }
    return startOAuthFlow(qqOAuth, {
      returnTo,
      lng,
      binding: Boolean(user),
    });
  }

  // 浏览器跳转入口绝不向访客返回原始 JSON
  return redirect(
    buildOAuthErrorRedirect({
      provider: "qq",
      reason: "failed",
      lng,
      returnTo,
      binding: Boolean(user),
    })
  );
};
