import prisma from "~/db.server";
import { isRateLimited, windowStartFromSeconds } from "~/utils/rate-window";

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
