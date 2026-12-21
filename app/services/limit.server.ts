import prisma from "~/db.server";
import {
  isRateLimited,
  normalizeWindowStart,
  windowStartFromSeconds,
} from "~/utils/rate-window";

export class LimitSvc {
  static async limit<T>(
    request: Request,
    user: string,
    action: string,
    param: string,
    time: Date,
    limitCount: number,
    fn: () => Promise<T>
  ): Promise<[T | undefined, boolean]> {
    const since = normalizeWindowStart(time);
    const count = await prisma.limit_record.count({
      where: {
        user_id: user,
        action: action,
        createtime: {
          gte: since,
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
