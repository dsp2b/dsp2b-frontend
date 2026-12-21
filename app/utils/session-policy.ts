// 登录状态保持 30 天（cookie 的 maxAge，单位秒），不提供“记住我”
export const SESSION_MAX_AGE = 30 * 24 * 60 * 60;

// 会话是否有效。只做判定，不碰数据库和 cookie。
// issuedAt：会话签发时记下的毫秒时间戳，上线前的旧 cookie 没有这个值；
// user：按会话里的用户 id 查到的行（只取 password_updated_at），查不到说明用户已删除。
// password_updated_at 以毫秒存库，所以同一秒内改密码前后签发的会话也能分清。
export function isSessionValid(
  issuedAt: number | null | undefined,
  user: { password_updated_at: Date | null } | null
): boolean {
  if (!user) {
    return false;
  }
  const passwordUpdatedAt = user.password_updated_at;
  // 没改过密码：上线前已有的登录继续有效
  if (!passwordUpdatedAt) {
    return true;
  }
  // 改过密码：没有签发时间的旧会话无法证明是改密码之后登录的，一律失效
  if (typeof issuedAt !== "number") {
    return false;
  }
  // 改密码的设备先写库再签发会话，签发时间不早于改密码时间，因此保持登录
  return issuedAt >= passwordUpdatedAt.getTime();
}

// 第三方登录带回的邮箱：只有已验证（Discord 的 verified）才写进账号，用来关联已有账号或供找回密码。
// 统一去空格转小写，与站内注册/找回密码保持一致；未验证或空白的邮箱既不关联也不保存
export function oauthEmailToStore(
  email: string | undefined,
  verified: boolean | undefined
): string | undefined {
  if (!email || !verified) {
    return undefined;
  }
  const normalized = email.trim().toLowerCase();
  return normalized || undefined;
}
