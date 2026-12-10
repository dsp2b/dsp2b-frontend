// app/services/auth.server.ts
import { redirect } from "react-router";
import { sessionStorage } from "./session.server";
import prisma from "~/db.server";
import { UserAuth } from "./user.server.ts";
import { ossFileUrl } from "~/utils/utils.server";
import { oauth_type } from "@prisma/client";
import {
  discordOAuth,
  exchangeOAuthProfile,
  oauthStateCookie,
  qqOAuth,
  type OAuthProviderConfig,
} from "~/utils/oauth/providers.server";

export class AuthorizationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AuthorizationError";
  }
}

class Authenticator {
  // Keep exact remix-auth@3 default keys so existing _session cookies remain valid
  readonly sessionKey = "user";
  readonly sessionStrategyKey = "strategy";

  isAuthenticated(
    request: Request,
    options: { failureRedirect: string }
  ): Promise<UserAuth>;
  isAuthenticated(request: Request): Promise<UserAuth | null>;
  async isAuthenticated(
    request: Request,
    options?: { failureRedirect?: string }
  ): Promise<UserAuth | null> {
    const session = await sessionStorage.getSession(
      request.headers.get("Cookie")
    );
    const user = (session.get(this.sessionKey) as UserAuth | undefined) ?? null;
    if (!user && options?.failureRedirect) {
      throw redirect(options.failureRedirect);
    }
    return user;
  }

  async commitUserSession(
    request: Request,
    user: UserAuth,
    strategy: string
  ): Promise<string> {
    const session = await sessionStorage.getSession(
      request.headers.get("Cookie")
    );
    session.set(this.sessionKey, user);
    session.set(this.sessionStrategyKey, strategy);
    return sessionStorage.commitSession(session);
  }

  async logout(
    request: Request,
    options: { redirectTo: string }
  ): Promise<Response> {
    const session = await sessionStorage.getSession(
      request.headers.get("Cookie")
    );
    return redirect(options.redirectTo, {
      headers: {
        "Set-Cookie": await sessionStorage.destroySession(session),
      },
    });
  }
}

export const authenticator = new Authenticator();

export async function oauthVerify(
  request: Request,
  openid: string,
  type: oauth_type,
  options: {
    displayName?: string;
    email?: string;
    photo?: string;
  }
): Promise<UserAuth> {
  const loginUser = await authenticator.isAuthenticated(request);
  if (loginUser) {
    // 登录用户绑定
    const oauth = await prisma.oauth.findFirst({
      where: { openid: openid, type: type },
    });
    if (oauth) {
      throw new AuthorizationError("User is already bound");
    }
    const oauthUser = await prisma.oauth.findFirst({
      where: { user_id: loginUser.id, type: type },
    });
    if (oauthUser) {
      throw new AuthorizationError("User is already bound");
    }
    await prisma.oauth.create({
      data: {
        openid: openid,
        type: type,
        user_id: loginUser.id,
      },
    });
    return loginUser;
  }
  // 查询用户是否注册
  const oauth = await prisma.oauth.findFirst({
    where: { openid: openid, type: type },
  });
  if (oauth) {
    const user = await prisma.user.findUnique({
      where: { id: oauth.user_id },
      select: { id: true, username: true, avatar: true },
    });
    if (!user) {
      throw new AuthorizationError("User is not found");
    }
    return {
      id: user.id,
      username: user.username,
      avatar: ossFileUrl(user.avatar),
    };
  }
  // 创建用户
  let username =
    options.displayName || "球友" + Math.floor(Math.random() * 899999) + 100000;
  const exist = await prisma.user.findFirst({ where: { username } });
  if (exist) {
    // 加上随机数
    username += Math.floor(Math.random() * 899) + 100;
  }
  if (options.email) {
    let email = options.email;
    // 根据email搜索并绑定
    const userByEmail = await prisma.user.findFirst({ where: { email } });
    if (userByEmail) {
      await prisma.oauth.create({
        data: {
          openid: openid,
          type: type,
          user_id: userByEmail.id,
        },
      });
      return {
        id: userByEmail.id,
        username: userByEmail.username,
        avatar: ossFileUrl(userByEmail.avatar),
      };
    }
  }
  // 创建新号
  const user = await prisma.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        username,
        email: options.email,
        password: "",
      },
    });
    await tx.oauth.create({
      data: {
        openid: openid,
        type: type,
        user_id: user.id,
      },
    });
    return user;
  });
  return {
    id: user.id,
    username: user.username,
    avatar: ossFileUrl(user.avatar),
  };
}

export async function handleOAuthCallback(
  request: Request,
  provider: OAuthProviderConfig,
  oauthType: oauth_type,
  code: string,
  failureRedirect: string
): Promise<Response> {
  const clearState = await oauthStateCookie.serialize("", { maxAge: 0 });
  const headers = new Headers();
  headers.append("Set-Cookie", clearState);
  try {
    const profile = await exchangeOAuthProfile(provider, code);
    const loginUser = await authenticator.isAuthenticated(request);
    const user = await oauthVerify(request, profile.id, oauthType, {
      displayName: profile.displayName,
      email: profile.email,
      photo: profile.photo,
    });
    if (!loginUser) {
      const setSessionCookie = await authenticator.commitUserSession(
        request,
        user,
        provider.name
      );
      headers.append("Set-Cookie", setSessionCookie);
    }
    return redirect("/", { headers });
  } catch (err) {
    console.error(`${provider.name} OAuth callback error:`, err);
    return redirect(failureRedirect, { headers });
  }
}

export { discordOAuth, qqOAuth };
