import { randomBytes } from "node:crypto";
import { createCookie, redirect } from "react-router";
import {
  buildAuthorizationURL,
  type OAuthProviderConfig,
} from "../../utils/oauth/providers.server.ts";
import {
  buildLoginUrl,
  extractLocaleFromPath,
  safeReturnTo,
} from "../../utils/return-to.ts";

// 与 app/code/user.ts 中的 ErrUser.BindDiscord / ErrUser.BindQQ 一致，避免 node --test 剥离模式加载 enum 失败
export const ERR_BIND_DISCORD = 1015;
export const ERR_BIND_QQ = 1016;

export type OAuthProviderName = "qq" | "discord";
export type OAuthErrorReason = "cancelled" | "failed" | "already_bound";

export interface OAuthFlowPayload {
  state: string;
  returnTo: string | null;
  lng: "zh-CN" | "en";
  binding: boolean;
}

export const OAUTH_SUCCESS_COOKIE = "dsp2b_oauth_ok";

// 用签名且短时效的 cookie 保存 state、returnTo 和语言，不把 return_to 暴露给第三方授权 URL
export const oauthFlowCookie = createCookie("oauth2_state", {
  httpOnly: true,
  sameSite: "lax",
  path: "/",
  maxAge: 600,
  secrets: [process.env.SESSION_SECRET || "dsp2b-oauth-state"],
  secure: process.env.NODE_ENV === "production",
});

export function clearOAuthFlowCookie(): Promise<string> {
  return oauthFlowCookie.serialize("", { maxAge: 0 });
}

export function serializeOAuthSuccessCookie(provider: OAuthProviderName): string {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${OAUTH_SUCCESS_COOKIE}=${provider}; Path=/; Max-Age=60; SameSite=Lax${secure}`;
}

export async function startOAuthFlow(
  provider: Pick<
    OAuthProviderConfig,
    "authorizationURL" | "clientID" | "callbackURL" | "scope"
  >,
  options: {
    returnTo?: string | null;
    lng: "zh-CN" | "en";
    binding: boolean;
  }
): Promise<Response> {
  const state = randomBytes(16).toString("hex");
  const authUrl = buildAuthorizationURL(provider, state);
  const payload: OAuthFlowPayload = {
    state,
    returnTo: safeReturnTo(options.returnTo),
    lng: options.lng,
    binding: options.binding,
  };
  return redirect(authUrl.toString(), {
    headers: {
      "Set-Cookie": await oauthFlowCookie.serialize(payload),
    },
  });
}

export async function readOAuthFlowCookie(
  request: Request
): Promise<OAuthFlowPayload | null> {
  const raw = await oauthFlowCookie.parse(request.headers.get("Cookie"));
  if (!raw || typeof raw !== "object") {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  if (typeof obj.state !== "string" || !obj.state) {
    return null;
  }
  const lng = obj.lng === "en" ? "en" : "zh-CN";
  const returnTo =
    typeof obj.returnTo === "string" ? safeReturnTo(obj.returnTo) : null;
  return {
    state: obj.state,
    returnTo,
    lng,
    binding: obj.binding === true,
  };
}

export function resolveOAuthLocale(options: {
  returnTo?: string | null;
  cookieLng?: string | null;
  langCookieValue?: string | null;
}): "zh-CN" | "en" {
  const fromReturn = extractLocaleFromPath(options.returnTo);
  if (fromReturn) return fromReturn;
  if (options.cookieLng === "zh-CN" || options.cookieLng === "en") {
    return options.cookieLng;
  }
  if (options.langCookieValue === "zh-CN" || options.langCookieValue === "en") {
    return options.langCookieValue;
  }
  return "zh-CN";
}

export function buildOAuthErrorRedirect(options: {
  provider: OAuthProviderName;
  reason: OAuthErrorReason;
  lng: "zh-CN" | "en";
  returnTo?: string | null;
  binding: boolean;
}): string {
  const safe = safeReturnTo(options.returnTo);
  if (options.binding) {
    const base = safe ?? `/${options.lng}/user/edit`;
    const url = new URL(base, "https://dsp2b.invalid");
    url.searchParams.set("oauth_error", options.reason);
    url.searchParams.set("provider", options.provider);
    if (options.reason === "already_bound") {
      url.searchParams.set(
        "code",
        String(options.provider === "qq" ? ERR_BIND_QQ : ERR_BIND_DISCORD)
      );
    }
    return `${url.pathname}${url.search}${url.hash}`;
  }
  return buildLoginUrl(options.lng, safe, {
    oauth_error: options.reason,
    provider: options.provider,
  });
}

export function classifyOAuthCallbackFailure(url: URL): OAuthErrorReason {
  const error = (url.searchParams.get("error") || "").toLowerCase();
  if (
    error === "access_denied" ||
    error === "user_cancelled" ||
    error === "cancelled" ||
    error === "canceled"
  ) {
    return "cancelled";
  }
  return "failed";
}
