import type { PrismaClient } from "@prisma/client";
import type { SitemapEntry } from "../utils/seo.ts";

/**
 * 读取站点地图所需的全部公开且未删除的蓝图和公开蓝图集。
 * 只取 id 与 updatetime，避免加载蓝图代码等大字段。
 */
export async function getSitemapEntries(
  client: Pick<PrismaClient, "blueprint" | "collection">
): Promise<SitemapEntry[]> {
  const [blueprints, collections] = await Promise.all([
    client.blueprint.findMany({
      where: { status: 1 },
      select: { id: true, updatetime: true },
      orderBy: { updatetime: "desc" },
    }),
    client.collection.findMany({
      where: { public: 1, status: 1 },
      select: { id: true, updatetime: true },
      orderBy: { updatetime: "desc" },
    }),
  ]);

  const entries: SitemapEntry[] = [];
  for (const bp of blueprints) {
    entries.push({
      path: `/blueprint/${bp.id}`,
      lastmod: bp.updatetime,
    });
  }
  for (const col of collections) {
    entries.push({
      path: `/collection/${col.id}`,
      lastmod: col.updatetime,
    });
  }
  return entries;
}
