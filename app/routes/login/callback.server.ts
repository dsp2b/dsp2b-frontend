import type { oauth_type } from "@prisma/client";
import { redirect } from "react-router";
import i18next, { langCookie } from "~/i18next.server";
import {
  AuthorizationError,
  authenticator,
  oauthVerify,
} from "~/services/auth.server";
import {
  exchangeOAuthProfile,
  type OAuthProviderConfig,
} from "~/utils/oauth/providers.server";
import { resolveReturnTo } from "~/utils/return-to";
import {
  buildOAuthErrorRedirect,
  classifyOAuthCallbackFailure,
  clearOAuthFlowCookie,
  readOAuthFlowCookie,
  resolveOAuthLocale,
  serializeOAuthSuccessCookie,
} from "./oauth-state.server";

export async function handleOAuthCallbackRoute(
  request: Request,
  provider: OAuthProviderConfig,
  oauthType: oauth_type
): Promise<Response> {
  const url = new URL(request.url);
  const flow = await readOAuthFlowCookie(request);
  const rawLangCookie = await langCookie.parse(request.headers.get("Cookie"));
  const langCookieValue =
    typeof rawLangCookie === "string"
      ? rawLangCookie
      : await i18next.getLocale(request);

  const lng = resolveOAuthLocale({
    returnTo: flow?.returnTo,
    cookieLng: flow?.lng,
    langCookieValue,
  });

  const headers = new Headers();
  headers.append("Set-Cookie", await clearOAuthFlowCookie());

  const loginUser = await authenticator.isAuthenticated(request);
  const isBinding = Boolean(flow?.binding || loginUser);

  const errorParam = url.searchParams.get("error");
  if (errorParam) {
    const reason = classifyOAuthCallbackFailure(url);
    return redirect(
      buildOAuthErrorRedirect({
        provider: provider.name,
        reason,
        lng,
        returnTo: flow?.returnTo,
        binding: isBinding,
      }),
      { headers }
    );
  }

  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  if (!code || !state || !flow || state !== flow.state) {
    return redirect(
      buildOAuthErrorRedirect({
        provider: provider.name,
        reason: "failed",
        lng,
        returnTo: flow?.returnTo,
        binding: isBinding,
      }),
      { headers }
    );
  }

  try {
    const profile = await exchangeOAuthProfile(provider, code);
    const user = await oauthVerify(request, profile.id, oauthType, {
      displayName: profile.displayName,
      email: profile.email,
      verified: profile.verified,
      photo: profile.photo,
    });

    if (!loginUser) {
      const setSessionCookie = await authenticator.commitUserSession(
        request,
        user,
        provider.name
      );
      headers.append("Set-Cookie", setSessionCookie);
      headers.append("Set-Cookie", serializeOAuthSuccessCookie(provider.name));
      return redirect(resolveReturnTo(flow.returnTo, lng), { headers });
    }

    const profileTarget = flow.returnTo ?? `/${lng}/user/edit`;
    return redirect(profileTarget, { headers });
  } catch (err) {
    console.error(`${provider.name} OAuth callback error:`, err);
    const reason =
      err instanceof AuthorizationError &&
      err.message === "User is already bound"
        ? "already_bound"
        : "failed";
    return redirect(
      buildOAuthErrorRedirect({
        provider: provider.name,
        reason,
        lng,
        returnTo: flow.returnTo,
        binding: isBinding,
      }),
      { headers }
    );
  }
}
