// app/services/auth.server.ts
import bcrypt from "bcrypt";
import { randomBytes } from "node:crypto";
import { redirect } from "react-router";
import { sessionStorage } from "./session.server";
import prisma from "~/db.server";
import { type UserAuth, UserSvc } from "./user.server.ts";
import { ossFileUrl } from "~/utils/utils.server";
import { oauth_type } from "@prisma/client";
import { isSessionValid, oauthEmailToStore } from "~/utils/session-policy";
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

// 用户名不存在时也照样比较一次，响应耗时与密码错误相同，不能用耗时猜出用户名。
// 明文是启动时的随机串，没有人知道
const dummyPasswordHash = bcrypt.hashSync(randomBytes(16).toString("hex"), 10);

// 核对密码。第三方登录的账号没有密码（哈希为空）：不能匹配，也不能抛错
export function checkPassword(
  stored: string | null | undefined,
  plain: string
): boolean {
  if (!stored) {
    bcrypt.compareSync(plain, dummyPasswordHash);
    return false;
  }
  try {
    return bcrypt.compareSync(plain, stored);
  } catch {
    return false;
  }
}

// 设置或修改密码时写库的字段。时间取在算哈希之前，之后签发的会话不会早于它
export function newPasswordFields(plain: string) {
  const now = new Date();
  return { password: UserSvc.hashPassword(plain), password_updated_at: now };
}

// 没有昵称时的默认名：球友 + 6 位数字
function randomUsername() {
  return "球友" + (100000 + Math.floor(Math.random() * 900000));
}

// 第三方给的昵称被占用时加 3 位随机数，默认名被占用时重新随机
async function pickUsername(displayName?: string) {
  const base = displayName || randomUsername();
  const exist = await prisma.user.findUnique({
    where: { username: base },
    select: { id: true },
  });
  if (!exist) {
    return base;
  }
  return displayName ? base + (100 + Math.floor(Math.random() * 900)) : randomUsername();
}

class Authenticator {
  // Keep exact remix-auth@3 default keys so existing _session cookies remain valid
  readonly sessionKey = "user";
  readonly sessionStrategyKey = "strategy";
  // 会话签发时间（毫秒时间戳），用来判断是否早于改密码。上线前的 cookie 没有这个值
  readonly sessionIssuedAtKey = "issued_at";
  // 同一个请求里 loader 和 service 会多次问“登录了吗”，查库结果按请求缓存
  private checked = new WeakMap<Request, Promise<UserAuth | null>>();

  isAuthenticated(
    request: Request,
    options: { failureRedirect: string }
  ): Promise<UserAuth>;
  isAuthenticated(request: Request): Promise<UserAuth | null>;
  async isAuthenticated(
    request: Request,
    options?: { failureRedirect?: string }
  ): Promise<UserAuth | null> {
    let user = this.checked.get(request);
    if (!user) {
      user = this.loadUser(request);
      this.checked.set(request, user);
    }
    const current = await user;
    if (!current && options?.failureRedirect) {
      throw redirect(options.failureRedirect);
    }
    return current;
  }

  // 会话里的用户要还存在，并且会话不能早于最近一次改密码
  private async loadUser(request: Request): Promise<UserAuth | null> {
    const session = await sessionStorage.getSession(
      request.headers.get("Cookie")
    );
    const user = session.get(this.sessionKey) as UserAuth | undefined;
    if (!user?.id) {
      return null;
    }
    const row = await prisma.user.findUnique({
      where: { id: user.id },
      select: { password_updated_at: true },
    });
    return isSessionValid(session.get(this.sessionIssuedAtKey), row) ? user : null;
  }

  // 先写库再调用：签发时间不早于库里的 password_updated_at，改密码的设备才不会被踢出。
  // 不传 strategy 就沿用会话里原来的登录方式
  async commitUserSession(
    request: Request,
    user: UserAuth,
    strategy?: string
  ): Promise<string> {
    const session = await sessionStorage.getSession(
      request.headers.get("Cookie")
    );
    session.set(this.sessionKey, user);
    if (strategy !== undefined) {
      session.set(this.sessionStrategyKey, strategy);
    }
    session.set(this.sessionIssuedAtKey, Date.now());
    this.checked.delete(request);
    return sessionStorage.commitSession(session);
  }

  async logout(
    request: Request,
    options: { redirectTo: string }
  ): Promise<Response> {
    const session = await sessionStorage.getSession(
      request.headers.get("Cookie")
    );
    this.checked.delete(request);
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
    verified?: boolean;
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
  const username = await pickUsername(options.displayName);
  // 未验证的邮箱不能关联已有账号，也不写进新账号
  const email = oauthEmailToStore(options.email, options.verified);
  if (email) {
    // 根据email搜索并绑定
    const userByEmail = await prisma.user.findFirst({
      where: { email },
      select: { id: true, username: true, avatar: true },
    });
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
        email,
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
    }
    return redirect("/", { headers });
  } catch (err) {
    console.error(`${provider.name} OAuth callback error:`, err);
    return redirect(failureRedirect, { headers });
  }
}

export { discordOAuth, qqOAuth };
