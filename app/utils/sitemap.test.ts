import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { getSitemapEntries } from "../services/sitemap.server.ts";
import { buildSitemapXml } from "./seo.ts";

// 仅在设置 DSP2B_TEST_DATABASE_URL 时运行真实 MongoDB 测试，绝不退回 DATABASE_URL
const DB_URL = process.env.DSP2B_TEST_DATABASE_URL;

const rawId = (): { $oid: string } => ({ $oid: randomBytes(12).toString("hex") });

test(
  "站点地图（真实 MongoDB）：只含公开且未删除的蓝图和蓝图集，含中英文与更新时间，状态变更立即可见",
  { skip: !DB_URL && "未设置 DSP2B_TEST_DATABASE_URL" },
  async (t) => {
    const { PrismaClient } = await import("@prisma/client");
    const prisma = new PrismaClient({ datasourceUrl: DB_URL });
    const marker = `__sitemap_test__${randomBytes(6).toString("hex")}`;
    const userId = rawId();
    const bpActiveId = rawId();
    const bpDeletedId = rawId();
    const colPublicId = rawId();
    const colPrivateId = rawId();
    const colDeletedId = rawId();

    const bpTime = "2026-04-01T08:30:00.000Z";
    const colTime = "2026-04-02T09:45:00.000Z";

    t.after(async () => {
      await prisma.$runCommandRaw({
        delete: "blueprint",
        deletes: [
          {
            q: { _id: { $in: [bpActiveId, bpDeletedId] } },
            limit: 0,
          },
        ],
      } as Prisma.InputJsonObject);
      await prisma.$runCommandRaw({
        delete: "collection",
        deletes: [
          {
            q: { _id: { $in: [colPublicId, colPrivateId, colDeletedId] } },
            limit: 0,
          },
        ],
      } as Prisma.InputJsonObject);
      await prisma.$disconnect();
    });

    await prisma.$runCommandRaw({
      insert: "blueprint",
      documents: [
        {
          _id: bpActiveId,
          user_id: userId,
          title: `${marker}-active`,
          description: "",
          tags_id: [],
          tag: [],
          pic_list: [],
          blueprint: "BLUEPRINT:0",
          game_version: "0.10",
          buildings: "[]",
          copy_count: 0,
          original: 2,
          status: 1,
          createtime: { $date: bpTime },
          updatetime: { $date: bpTime },
        },
        {
          _id: bpDeletedId,
          user_id: userId,
          title: `${marker}-deleted`,
          description: "",
          tags_id: [],
          tag: [],
          pic_list: [],
          blueprint: "BLUEPRINT:0",
          game_version: "0.10",
          buildings: "[]",
          copy_count: 0,
          original: 2,
          status: 2,
          createtime: { $date: bpTime },
          updatetime: { $date: bpTime },
        },
      ],
    } as Prisma.InputJsonObject);

    await prisma.$runCommandRaw({
      insert: "collection",
      documents: [
        {
          _id: colPublicId,
          user_id: userId,
          title: `${marker}-pub`,
          description: "",
          public: 1,
          status: 1,
          createtime: { $date: colTime },
          updatetime: { $date: colTime },
        },
        {
          _id: colPrivateId,
          user_id: userId,
          title: `${marker}-priv`,
          description: "",
          public: 2,
          status: 1,
          createtime: { $date: colTime },
          updatetime: { $date: colTime },
        },
        {
          _id: colDeletedId,
          user_id: userId,
          title: `${marker}-del`,
          description: "",
          public: 1,
          status: 2,
          createtime: { $date: colTime },
          updatetime: { $date: colTime },
        },
      ],
    } as Prisma.InputJsonObject);

    const entries = await getSitemapEntries(prisma);
    const paths = new Set(entries.map((e) => e.path));

    assert.ok(paths.has(`/blueprint/${bpActiveId.$oid}`), "应包含未删除蓝图");
    assert.ok(!paths.has(`/blueprint/${bpDeletedId.$oid}`), "不应包含已删除蓝图");
    assert.ok(paths.has(`/collection/${colPublicId.$oid}`), "应包含公开蓝图集");
    assert.ok(!paths.has(`/collection/${colPrivateId.$oid}`), "不应包含私有蓝图集");
    assert.ok(!paths.has(`/collection/${colDeletedId.$oid}`), "不应包含已删除蓝图集");

    const xml = buildSitemapXml(
      "https://www.dsp2b.com",
      entries.filter(
        (e) =>
          e.path === `/blueprint/${bpActiveId.$oid}` ||
          e.path === `/collection/${colPublicId.$oid}`
      )
    );
    assert.match(
      xml,
      new RegExp(`<loc>https://www\\.dsp2b\\.com/zh-CN/blueprint/${bpActiveId.$oid}</loc>`)
    );
    assert.match(
      xml,
      new RegExp(`<loc>https://www\\.dsp2b\\.com/en/blueprint/${bpActiveId.$oid}</loc>`)
    );
    assert.match(xml, new RegExp(`<lastmod>${bpTime.replace(/\./g, "\\.")}</lastmod>`));
    assert.match(
      xml,
      new RegExp(`<loc>https://www\\.dsp2b\\.com/zh-CN/collection/${colPublicId.$oid}</loc>`)
    );
    assert.match(
      xml,
      new RegExp(`<loc>https://www\\.dsp2b\\.com/en/collection/${colPublicId.$oid}</loc>`)
    );
    assert.match(xml, new RegExp(`<lastmod>${colTime.replace(/\./g, "\\.")}</lastmod>`));

    // 将公开蓝图集改为私有后，下一次读取立即不再出现
    await prisma.collection.update({
      where: { id: colPublicId.$oid },
      data: { public: 2 },
    });
    const afterPrivate = await getSitemapEntries(prisma);
    assert.ok(
      !afterPrivate.some((e) => e.path === `/collection/${colPublicId.$oid}`),
      "设为私有后下一次请求应立即从站点地图移除"
    );
  }
);
