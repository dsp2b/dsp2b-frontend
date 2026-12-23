import { createHash } from "node:crypto";
import prisma from "~/db.server";
import { isRateLimited, windowStartFromSeconds } from "~/utils/rate-window";

// limit_record.user_id 是必填的 ObjectId；按 IP 限制时还没有登录用户，用全 0 占位
const NO_USER = "000000000000000000000000";

export type AttemptLimit = {
  action: string;
  windowSeconds: number;
  max: number;
};

// 不直接存 IP 和用户名
function attemptKey(parts: readonly string[]): string {
  return createHash("sha256").update(parts.join("\n")).digest("hex");
}

export class LimitSvc {
  /**
   * 占用一次尝试机会，窗口内已用满时返回 false。
   * 先写入再计数：并发请求都会算进去，不会一起越过上限。被拒绝的请求不留记录，
   * 所以不会因为一直重试而永远解不开。顺手清掉这类操作的过期记录。
   */
  static async take(rule: AttemptLimit, key: readonly string[]): Promise<boolean> {
    const { action, windowSeconds, max } = rule;
    const param = attemptKey(key);
    const since = windowStartFromSeconds(windowSeconds);
    const mine = await prisma.limit_record.create({
      data: { user_id: NO_USER, action, param, createtime: new Date() },
      select: { id: true },
    });
    const [used] = await Promise.all([
      prisma.limit_record.count({
        where: { action, param, createtime: { gte: since } },
      }),
      prisma.limit_record.deleteMany({
        where: { action, createtime: { lt: since } },
      }),
    ]);
    if (used <= max) {
      return true;
    }
    await prisma.limit_record.deleteMany({ where: { id: mine.id } });
    return false;
  }

  /** 清空这个 key 已用的次数，例如登录成功后 */
  static async reset(rule: AttemptLimit, key: readonly string[]): Promise<void> {
    await prisma.limit_record.deleteMany({
      where: { action: rule.action, param: attemptKey(key) },
    });
  }

  static async limit<T>(
    request: Request,
    user: string,
    action: string,
    param: string,
    time: Date,
    limitCount: number,
    fn: () => Promise<T>
  ): Promise<[T | undefined, boolean]> {
    // time 是窗口起点，只统计这段时间之后的记录；传将来时间会让限制永远不生效
    const count = await prisma.limit_record.count({
      where: {
        user_id: user,
        action: action,
        createtime: {
          gte: time,
        },
      },
    });
    if (isRateLimited(count, limitCount)) {
      return [undefined, true];
    }
    const result = await fn();
    await prisma.limit_record.create({
      data: {
        user_id: user,
        action: action,
        param: param,
        createtime: new Date(),
      },
    });
    return [result, false];
  }

  static second(s: number) {
    return windowStartFromSeconds(s);
  }
}
