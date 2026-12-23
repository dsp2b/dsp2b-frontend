import type { Prisma } from "@prisma/client";
import type { BackfillNextState } from "./backfill-decision.ts";

// 乐观锁的比对快照：_id、蓝图代码和 updatetime 都取原始文档里的值。
// 线上 updatetime 有 BSON Date 和 Timestamp 两种存法，Prisma 把两者都读成 DateTime，
// 再写进查询条件时一律变成 Timestamp{t, i:0}，Date 存法和带自增序号的 Timestamp 永远匹配不上。
// 只有把原始读到的扩展 JSON（$date / $timestamp）原样带进过滤条件，
// 才能做到未修改时两种存法都命中、修改后都落空。
export type BackfillLockSnapshot = {
  _id: unknown;
  blueprint: unknown;
  updatetime: unknown;
};

export function buildBackfillLockFilter(snapshot: BackfillLockSnapshot): Prisma.InputJsonObject {
  // 缺失值按 null 匹配：undefined 会被序列化丢掉，条件就形同虚设
  return {
    _id: (snapshot._id ?? null) as Prisma.InputJsonValue,
    blueprint: (snapshot.blueprint ?? null) as Prisma.InputJsonValue,
    updatetime: (snapshot.updatetime ?? null) as Prisma.InputJsonValue,
  };
}

// 回填写入的字段；updatetime 不在其中，回填不改变“最近更新”
export function buildBackfillFieldSet(next: BackfillNextState): Prisma.InputJsonObject {
  return {
    purpose: next.purpose,
    area_width: next.area_width,
    area_height: next.area_height,
    area_count: next.area_count,
    tag: next.tag,
    tags_id: next.tags_id,
    buildings: next.buildings,
    stack: next.stack,
    edited: next.edited,
  };
}

export function buildBackfillUpdateCommand(
  snapshot: BackfillLockSnapshot,
  next: BackfillNextState
): Prisma.InputJsonObject {
  return {
    update: "blueprint",
    updates: [{ q: buildBackfillLockFilter(snapshot), u: { $set: buildBackfillFieldSet(next) } }],
  };
}

// 还原写入：--force 只按 _id；否则以预检时读到的代码和 updatetime 加锁，预检之后被作者改过的落空
export function buildRestoreUpdateCommand(
  record: { raw_id: unknown },
  updateOp: Prisma.InputJsonObject,
  snapshot: BackfillLockSnapshot | null
): Prisma.InputJsonObject {
  return {
    update: "blueprint",
    updates: [
      {
        q: snapshot
          ? buildBackfillLockFilter(snapshot)
          : { _id: (record.raw_id ?? null) as Prisma.InputJsonValue },
        u: updateOp,
      },
    ],
  };
}
