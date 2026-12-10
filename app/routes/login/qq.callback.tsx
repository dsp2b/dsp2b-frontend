import { oauth_type } from "@prisma/client";
import { type LoaderFunction, redirect } from "react-router";
import { handleOAuthCallback, qqOAuth } from "~/services/auth.server";
import { getLocale } from "~/utils/i18n";
import { validateOAuthState } from "~/utils/oauth/providers.server";

export const loader: LoaderFunction = async ({ request }) => {
  const uLocale = "/" + getLocale(request);
  const failureRedirect = uLocale + "/login";
  const code = await validateOAuthState(request);
  if (!code) {
    return redirect(failureRedirect);
  }
  return handleOAuthCallback(
    request,
    qqOAuth,
    oauth_type.qq,
    code,
    failureRedirect
  );
};
