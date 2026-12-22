import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";
import {
  MAX_BLUEPRINTS_PER_COLLECTION,
  lockCollectionRow,
  saveCollect,
} from "../services/collection-lock.server.ts";

// 仅在设置 DSP2B_TEST_DATABASE_URL 时运行真实 MongoDB 测试，绝不退回 DATABASE_URL
const DB_URL = process.env.DSP2B_TEST_DATABASE_URL;

type RawDoc = Record<string, unknown> & { _id: { $oid: string } };

const rawId = (): { $oid: string } => ({ $oid: randomBytes(12).toString("hex") });

function bsonKind(value: unknown): string | undefined {
  if (!value || typeof value !== "object") return undefined;
  return Object.keys(value).find((k) => k.startsWith("$"));
}

async function findRaw(
  prisma: PrismaClient,
  collection: string,
  filter: Record<string, unknown>
): Promise<RawDoc[]> {
  const reply = (await prisma.$runCommandRaw({
    find: collection,
    filter: filter as Prisma.InputJsonObject,
    singleBatch: true,
  })) as { cursor: { firstBatch: RawDoc[] } };
  return reply.cursor.firstBatch;
}

function collectionDoc(
  id: { $oid: string },
  userId: { $oid: string },
  title: string,
  updatetime: unknown
): RawDoc {
  return {
    _id: id,
    user_id: userId,
    title,
    description: "",
    public: 1,
    status: 1,
    createtime: { $date: "2024-01-01T00:00:00Z" },
    updatetime,
  };
}

test(
  "蓝图集收藏占锁（真实 MongoDB）：不改写 updatetime 的值与 BSON 类型，并发收藏不越过 100 张上限",
  { skip: !DB_URL && "未设置 DSP2B_TEST_DATABASE_URL" },
  async (t) => {
    const { PrismaClient } = await import("@prisma/client");
    const prisma = new PrismaClient({ datasourceUrl: DB_URL });
    const marker = `__collection_lock_test__${randomBytes(6).toString("hex")}`;
    const userId = rawId();
    const insertedCollectionIds: { $oid: string }[] = [];

    t.after(async () => {
      if (insertedCollectionIds.length > 0) {
        await prisma.$runCommandRaw({
          delete: "blueprint_collection",
          deletes: [{ q: { collection_id: { $in: insertedCollectionIds } }, limit: 0 }],
        });
        await prisma.$runCommandRaw({
          delete: "collection",
          deletes: [{ q: { _id: { $in: insertedCollectionIds } }, limit: 0 }],
        });
      }
      await prisma.$disconnect();
    });

    await t.test(
      "收藏到 Date、非零 i 的 Timestamp、毫秒级 Date 三种蓝图集后，updatetime 值与 BSON 类型完全一致",
      async () => {
        const cases = [
          {
            name: "整秒 Date",
            id: rawId(),
            updatetime: { $date: "2024-03-04T05:06:07Z" },
            kind: "$date",
          },
          {
            name: "非零 i 的 Timestamp",
            id: rawId(),
            updatetime: { $timestamp: { t: 1709521567, i: 7 } },
            kind: "$timestamp",
          },
          {
            name: "毫秒级 Date",
            id: rawId(),
            updatetime: { $date: "2024-03-04T05:06:07.891Z" },
            kind: "$date",
          },
        ];

        for (const c of cases) insertedCollectionIds.push(c.id);
        await prisma.$runCommandRaw({
          insert: "collection",
          documents: cases.map((c, idx) =>
            collectionDoc(c.id, userId, `${marker}_preserve_${idx}`, c.updatetime)
          ) as unknown as Prisma.InputJsonValue[],
        });

        const before = new Map<string, RawDoc>();
        for (const c of cases) {
          const docs = await findRaw(prisma, "collection", { _id: c.id });
          assert.equal(docs.length, 1, `${c.name}：测试蓝图集未插入`);
          before.set(c.id.$oid, docs[0]);
        }

        const blueprintId = rawId().$oid;
        const status = await saveCollect(
          prisma,
          blueprintId,
          cases.map((c) => c.id.$oid),
          []
        );
        assert.equal(status, "ok", "收藏应成功");

        for (const c of cases) {
          const after = (await findRaw(prisma, "collection", { _id: c.id }))[0];
          assert.equal(
            bsonKind(after.updatetime),
            c.kind,
            `${c.name}：updatetime 的 BSON 类型被改写`
          );
          assert.deepEqual(
            after.updatetime,
            before.get(c.id.$oid)!.updatetime,
            `${c.name}：updatetime 的值被改写`
          );

          const links = await findRaw(prisma, "blueprint_collection", {
            blueprint_id: { $oid: blueprintId },
            collection_id: c.id,
          });
          assert.equal(links.length, 1, `${c.name}：应创建收藏关联`);
        }
      }
    );

    await t.test("蓝图集不存在时返回 missing 且 lockCollectionRow 返回 false", async () => {
      const missingId = rawId().$oid;
      const locked = await prisma.$transaction((tx) => lockCollectionRow(tx, missingId));
      assert.equal(locked, false);

      const status = await saveCollect(prisma, rawId().$oid, [missingId], []);
      assert.equal(status, "missing");
    });

    await t.test(
      "已有 99 张蓝图时并发收藏：最终停在 100 张，其余请求返回 full，且 updatetime 不变",
      async () => {
        const colId = rawId();
        insertedCollectionIds.push(colId);
        const originalUpdatetime = { $date: "2024-06-07T08:09:10.456Z" };

        await prisma.$runCommandRaw({
          insert: "collection",
          documents: [
            collectionDoc(colId, userId, `${marker}_concurrent_99`, originalUpdatetime),
          ] as unknown as Prisma.InputJsonValue[],
        });

        const seedLinks = Array.from({ length: MAX_BLUEPRINTS_PER_COLLECTION - 1 }, () => ({
          _id: rawId(),
          blueprint_id: rawId(),
          collection_id: colId,
          createtime: { $date: "2024-01-01T00:00:00Z" },
        }));
        await prisma.$runCommandRaw({
          insert: "blueprint_collection",
          documents: seedLinks as unknown as Prisma.InputJsonValue[],
        });

        const before = (await findRaw(prisma, "collection", { _id: colId }))[0];

        const racers = Array.from({ length: 6 }, () => rawId().$oid);
        const results = await Promise.all(
          racers.map((bpId) => saveCollect(prisma, bpId, [colId.$oid], []))
        );

        const okCount = results.filter((r) => r === "ok").length;
        const fullCount = results.filter((r) => r === "full").length;
        assert.equal(okCount, 1, `并发收藏只能成功 1 个，实际结果：${JSON.stringify(results)}`);
        assert.equal(
          fullCount,
          racers.length - 1,
          `其余并发请求都应返回 full，实际结果：${JSON.stringify(results)}`
        );

        const totalLinks = await prisma.blueprint_collection.count({
          where: { collection_id: colId.$oid },
        });
        assert.equal(totalLinks, MAX_BLUEPRINTS_PER_COLLECTION, "最终数量必须停在 100 张");

        const after = (await findRaw(prisma, "collection", { _id: colId }))[0];
        assert.equal(bsonKind(after.updatetime), "$date", "并发收藏后 BSON 类型被改写");
        assert.deepEqual(after.updatetime, before.updatetime, "并发收藏后 updatetime 值被改写");
      }
    );
  }
);
