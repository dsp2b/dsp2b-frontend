import { redirect } from "react-router";
import i18next from "~/i18next.server";
import { authenticator } from "~/services/auth.server";
import { getLocale } from "~/utils/i18n";
import { resolveReturnTo, safeReturnTo } from "~/utils/return-to";
import type { AuthMode, OAuthErrorInfo } from "./auth-card";

const VALID_OAUTH_ERRORS = new Set(["cancelled", "failed", "already_bound"]);

export interface AuthPageLoaderData {
  locale: string;
  returnTo: string | null;
  oauthError: OAuthErrorInfo | null;
  title: string;
}

export async function loadAuthPage(
  request: Request,
  mode: AuthMode
): Promise<AuthPageLoaderData | Response> {
  const locale = getLocale(request) || "zh-CN";
  const url = new URL(request.url);
  const returnTo = safeReturnTo(url.searchParams.get("return_to"));

  const user = await authenticator.isAuthenticated(request);
  if (user) {
    return redirect(resolveReturnTo(returnTo, locale));
  }

  const rawErr = url.searchParams.get("oauth_error");
  const rawProvider = url.searchParams.get("provider");
  const oauthError: OAuthErrorInfo | null =
    rawErr && VALID_OAUTH_ERRORS.has(rawErr)
      ? {
          reason: rawErr as OAuthErrorInfo["reason"],
          provider:
            rawProvider === "discord" || rawProvider === "qq"
              ? rawProvider
              : undefined,
        }
      : null;

  const t = await i18next.getFixedT(locale, "auth");
  const titleKey =
    mode === "register"
      ? "page_title_register"
      : mode === "reset"
        ? "page_title_reset"
        : "page_title_login";

  return {
    locale,
    returnTo,
    oauthError,
    title: t(titleKey),
  };
}
