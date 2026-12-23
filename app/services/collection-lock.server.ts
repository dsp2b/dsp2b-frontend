import type { Prisma, PrismaClient } from "@prisma/client";

export const MAX_BLUEPRINTS_PER_COLLECTION = 100;

const LOCK_SENTINEL_A = { $date: "1970-01-01T00:00:00.000Z" } as const;
const LOCK_SENTINEL_B = { $date: "1970-01-01T00:00:01.000Z" } as const;

class CollectionFullError extends Error {}
class CollectionMissingError extends Error {}

function isEpochZeroDate(value: unknown): boolean {
  if (!value || typeof value !== "object" || !("$date" in value)) {
    return false;
  }
  const raw = (value as { $date: unknown }).$date;
  if (typeof raw === "string") {
    return Date.parse(raw) === 0;
  }
  if (typeof raw === "number") {
    return raw === 0;
  }
  if (raw && typeof raw === "object" && "$numberLong" in raw) {
    return Number((raw as { $numberLong: unknown }).$numberLong) === 0;
  }
  return false;
}

function assertRawUpdateOk(reply: Record<string, unknown>, opName: string): void {
  if (reply.ok !== 1) {
    const errmsg = reply.errmsg ? ` ${String(reply.errmsg)}` : "";
    throw new Error(`MongoDB ${opName} 失败：ok=${String(reply.ok)}${errmsg}`);
  }
  if (Array.isArray(reply.writeErrors) && reply.writeErrors.length > 0) {
    const first = reply.writeErrors[0] as Record<string, unknown>;
    const msg = first?.errmsg ? String(first.errmsg) : JSON.stringify(first);
    throw new Error(`MongoDB ${opName} 写入错误：${msg}`);
  }
}

/**
 * 事务内占住蓝图集这条记录，使同时收藏到同一个蓝图集的事务发生写冲突（P2034）并重跑。
 * 通过原始命令先改成不同值再原样写回，避免 Prisma 把 BSON Date 或毫秒时间改写成秒级 Timestamp。
 * 返回 false 表示目标蓝图集不存在。
 */
export async function lockCollectionRow(
  tx: Prisma.TransactionClient,
  collectionId: string
): Promise<boolean> {
  const rawId = { $oid: collectionId };
  const findReply = (await tx.$runCommandRaw({
    find: "collection",
    filter: { _id: rawId },
    projection: { _id: 1, updatetime: 1 },
    limit: 1,
    singleBatch: true,
  })) as { cursor?: { firstBatch?: Record<string, unknown>[] } };
  const doc = findReply.cursor?.firstBatch?.[0];
  if (!doc) {
    return false;
  }

  const hasUpdatetime = Object.hasOwn(doc, "updatetime");
  const sentinel = isEpochZeroDate(doc.updatetime)
    ? LOCK_SENTINEL_B
    : LOCK_SENTINEL_A;

  // 写入相同的值不算修改、占不住记录，所以先改写成确保不同的值再原样恢复
  const firstReply = (await tx.$runCommandRaw({
    update: "collection",
    updates: [{ q: { _id: rawId }, u: { $set: { updatetime: sentinel } } }],
  })) as Record<string, unknown>;
  assertRawUpdateOk(firstReply, "蓝图集占锁");
  if (firstReply.n === 0) {
    return false;
  }

  const restoreOp: Prisma.InputJsonObject = hasUpdatetime
    ? { $set: { updatetime: doc.updatetime as Prisma.InputJsonValue } }
    : { $unset: { updatetime: "" } };
  const secondReply = (await tx.$runCommandRaw({
    update: "collection",
    updates: [{ q: { _id: rawId }, u: restoreOp }],
  })) as Record<string, unknown>;
  assertRawUpdateOk(secondReply, "蓝图集恢复 updatetime");
  return true;
}

/**
 * 一次保存全部勾选变化；任何一个蓝图集超过上限就全部不生效并返回 "full"。
 * 库里没有唯一索引，所以先占住蓝图集这条记录：同时收藏到同一个蓝图集的请求会写冲突（P2034）并重跑，
 * 不会插入重复行，也不会一起越过上限。
 */
export async function saveCollect(
  prisma: PrismaClient,
  blueprintId: string,
  addIds: string[],
  removeIds: string[]
): Promise<"ok" | "full" | "missing"> {
  for (let attempt = 1; ; attempt++) {
    try {
      await prisma.$transaction(async (tx) => {
        for (const cid of addIds) {
          const locked = await lockCollectionRow(tx, cid);
          if (!locked) {
            throw new CollectionMissingError();
          }
          const existing = await tx.blueprint_collection.findFirst({
            where: { blueprint_id: blueprintId, collection_id: cid },
            select: { id: true },
          });
          if (existing) continue;
          const count = await tx.blueprint_collection.count({
            where: { collection_id: cid },
          });
          if (count >= MAX_BLUEPRINTS_PER_COLLECTION) {
            throw new CollectionFullError();
          }
          await tx.blueprint_collection.create({
            data: { blueprint_id: blueprintId, collection_id: cid },
          });
        }
        if (removeIds.length > 0) {
          await tx.blueprint_collection.deleteMany({
            where: {
              blueprint_id: blueprintId,
              collection_id: { in: removeIds },
            },
          });
        }
      });
      return "ok";
    } catch (err) {
      if (err instanceof CollectionFullError) return "full";
      if (err instanceof CollectionMissingError) return "missing";
      if ((err as { code?: unknown } | null)?.code !== "P2034" || attempt >= 10) {
        throw err;
      }
      // 加随机量错开，否则几个请求会一起重跑、一起再冲突
      await new Promise((resolve) =>
        setTimeout(resolve, attempt * 20 * (0.5 + Math.random()))
      );
    }
  }
}
