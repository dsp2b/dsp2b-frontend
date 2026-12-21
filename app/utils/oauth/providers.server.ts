import { randomBytes } from "node:crypto";
import { createCookie, redirect } from "react-router";

export interface OAuthProfile {
  id: string;
  displayName?: string;
  email?: string;
  // 第三方是否已验证这个邮箱（目前只有 Discord 提供）；未验证的邮箱不能关联已有账号
  verified?: boolean;
  photo?: string;
}

export interface OAuthProviderConfig {
  name: "discord" | "qq";
  authorizationURL: string;
  tokenURL: string;
  clientID: () => string;
  clientSecret: () => string;
  callbackURL: () => string;
  scope: string;
  parseTokenResponse: (response: Response) => Promise<string>;
  fetchProfile: (accessToken: string, clientID: string) => Promise<OAuthProfile>;
}

export const oauthStateCookie = createCookie("oauth2_state", {
  httpOnly: true,
  sameSite: "lax",
  path: "/",
  maxAge: 600,
  secure: process.env.NODE_ENV === "production",
});

export function buildAuthorizationURL(
  config: Pick<OAuthProviderConfig, "authorizationURL" | "clientID" | "callbackURL" | "scope">,
  state: string
): URL {
  const url = new URL(config.authorizationURL);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", config.clientID());
  url.searchParams.set("redirect_uri", config.callbackURL());
  url.searchParams.set("scope", config.scope);
  url.searchParams.set("state", state);
  return url;
}

export async function startOAuthRedirect(config: OAuthProviderConfig): Promise<Response> {
  const state = randomBytes(16).toString("hex");
  const authUrl = buildAuthorizationURL(config, state);
  return redirect(authUrl.toString(), {
    headers: {
      "Set-Cookie": await oauthStateCookie.serialize(state),
    },
  });
}

export async function validateOAuthState(request: Request): Promise<string | null> {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const cookieState = await oauthStateCookie.parse(request.headers.get("Cookie"));
  if (!code || !state || !cookieState || state !== cookieState) {
    return null;
  }
  return code;
}

export async function exchangeOAuthProfile(
  config: OAuthProviderConfig,
  code: string
): Promise<OAuthProfile> {
  const clientID = config.clientID();
  const params = new URLSearchParams({
    grant_type: "authorization_code",
    client_id: clientID,
    client_secret: config.clientSecret(),
    redirect_uri: config.callbackURL(),
    code,
  });

  const tokenResp = await fetch(config.tokenURL, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
    },
    body: params.toString(),
  });
  if (!tokenResp.ok) {
    throw new Error(`${config.name} OAuth token exchange failed: ${tokenResp.status}`);
  }
  const accessToken = await config.parseTokenResponse(tokenResp);
  if (!accessToken) {
    throw new Error(`${config.name} OAuth missing access_token`);
  }
  return config.fetchProfile(accessToken, clientID);
}

export const discordOAuth: OAuthProviderConfig = {
  name: "discord",
  authorizationURL: "https://discord.com/api/oauth2/authorize",
  tokenURL: "https://discord.com/api/oauth2/token",
  clientID: () => process.env.DISCORD_OAUTH2_CLIENT_ID || "",
  clientSecret: () => process.env.DISCORD_OAUTH2_CLIENT_SECRET || "",
  callbackURL: () => (process.env.APP_DOMAIN || "") + "/login/discord/callback",
  scope: "identify email guilds",
  async parseTokenResponse(response) {
    const data = (await response.json()) as { access_token?: string };
    return data.access_token || "";
  },
  async fetchProfile(accessToken) {
    const resp = await fetch("https://discord.com/api/users/@me", {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!resp.ok) {
      throw new Error(`Discord profile fetch failed: ${resp.status}`);
    }
    const data = (await resp.json()) as {
      id: string;
      username?: string;
      global_name?: string;
      email?: string;
      verified?: boolean;
      avatar?: string;
    };
    return {
      id: data.id,
      displayName: data.global_name || data.username,
      email: data.email,
      // Discord 对未验证的邮箱返回 verified=false，没有邮箱时不返回这个字段
      verified: data.verified === true,
      photo: data.avatar
        ? `https://cdn.discordapp.com/avatars/${data.id}/${data.avatar}.png`
        : undefined,
    };
  },
};

export const qqOAuth: OAuthProviderConfig = {
  name: "qq",
  authorizationURL: "https://graph.qq.com/oauth2.0/authorize",
  tokenURL: "https://graph.qq.com/oauth2.0/token",
  clientID: () => process.env.QQ_OAUTH2_CLIENT_ID || "",
  clientSecret: () => process.env.QQ_OAUTH2_CLIENT_SECRET || "",
  callbackURL: () => (process.env.APP_DOMAIN || "") + "/login/qq/callback",
  scope: "get_user_info",
  async parseTokenResponse(response) {
    const text = await response.text();
    const params = new URLSearchParams(text);
    return params.get("access_token") || "";
  },
  async fetchProfile(accessToken, clientID) {
    let response = await fetch(
      "https://graph.qq.com/oauth2.0/me?access_token=" +
        encodeURIComponent(accessToken) +
        "&fmt=json"
    );
    if (!response.ok) {
      throw new Error(`QQ openid fetch failed: ${response.status}`);
    }
    const { openid } = (await response.json()) as { openid: string };
    response = await fetch(
      "https://graph.qq.com/user/get_user_info?access_token=" +
        encodeURIComponent(accessToken) +
        "&openid=" +
        encodeURIComponent(openid) +
        "&oauth_consumer_key=" +
        encodeURIComponent(clientID)
    );
    if (!response.ok) {
      throw new Error(`QQ profile fetch failed: ${response.status}`);
    }
    const { nickname, figureurl_qq_2 } = (await response.json()) as {
      nickname?: string;
      figureurl_qq_2?: string;
    };
    return {
      id: openid,
      displayName: nickname,
      photo: figureurl_qq_2,
    };
  },
};
