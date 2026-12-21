// 文字标签的服务端操作：解析定义、用户标签建/合并、热度维护、搜索面板数据。
//
// 蓝图上存的是标签 key（blueprint.tag String[]），显示文案和颜色从 tag_def 取。
// 系统标签（kind=system）定义在代码里（SYSTEM_TAGS），不依赖库里有行——这样回填/识别
// 不依赖字典表存在；tag_def 里系统标签的行只是为了让搜索面板能列出来并维护 usage_count。

import prisma from "~/db.server";
import {
  SYSTEM_TAGS,
  SYSTEM_TAG_KEYS,
  userTagKey,
  type TagDef,
} from "~/utils/blueprint-tag";

// 系统标签在库里的种子行（回填脚本 / 启动时确保存在）
export const SYSTEM_TAG_ROWS = SYSTEM_TAG_KEYS.map((k) => ({
  key: k,
  name: SYSTEM_TAGS[k].name,
  color: SYSTEM_TAGS[k].color,
  kind: "system",
}));

// 把一组 key 解析成定义列表（保持传入顺序）。库里没有的 key 原样返回 name=key，
// 不丢标签——比如 tag_def 行被误删时蓝图上的标签仍然显示。
export const resolveTagDefs = async (keys: string[]): Promise<TagDef[]> => {
  const list = (keys || []).filter(Boolean);
  if (list.length === 0) return [];
  const needDb = list.filter((k) => !SYSTEM_TAGS[k]);
  const rows =
    needDb.length > 0
      ? await prisma.tag_def.findMany({ where: { key: { in: needDb } } })
      : [];
  const byKey = new Map(rows.map((r) => [r.key, r]));
  return list.map((k) => {
    if (SYSTEM_TAGS[k]) return SYSTEM_TAGS[k];
    const r = byKey.get(k);
    return r
      ? {
          key: r.key,
          name: r.name,
          color: r.color,
          kind: r.kind as TagDef["kind"],
          icon: "tag" as const,
        }
      : { key: k, name: k, color: "", kind: "user", icon: "tag" as const };
  });
};

// 搜索面板用：系统标签全部 + 用户标签按热度取前 N（自然收敛：有多少取多少，不够 N 就少给）
export const listTagDefs = async (opts?: { userLimit?: number }) => {
  const limit = opts?.userLimit ?? 30;
  const users = await prisma.tag_def.findMany({
    where: { kind: "user" },
    orderBy: [{ usage_count: "desc" }, { createtime: "desc" }],
    take: limit,
  });
  return {
    system: SYSTEM_TAG_KEYS.map((k) => SYSTEM_TAGS[k]),
    user: users.map((r) => ({
      key: r.key,
      name: r.name,
      color: r.color,
      kind: "user" as const,
      icon: "tag" as const,
    })),
  };
};

// 用户输入标签名 → 找到或创建 tag_def，返回 key。
// 重名合并靠 key 上的唯一索引：并发建同名时 upsert 保证只有一行。
export const upsertUserTag = async (
  name: string,
  createdBy?: string | null
): Promise<string> => {
  const key = userTagKey(name);
  if (!key) throw new Error("invalid tag name");
  await prisma.tag_def.upsert({
    where: { key },
    create: {
      key,
      name: name.trim(),
      kind: "user",
      ...(createdBy ? { created_by: createdBy } : {}),
    },
    update: {},
  });
  return key;
};

// 用户输入标签名 → 只找已有的 tag_def，返回 key；不存在返回 null（不创建）。
// 一之哥定：标签体系先只开系统识别的三个 + 已有的用户标签，不允许用户自建新标签。
// 所以上传/编辑的入口都走这个，upsertUserTag 只留给回填脚本和后台用。
export const findUserTag = async (name: string): Promise<string | null> => {
  const key = userTagKey(name);
  if (!key) return null;
  const row = await prisma.tag_def.findUnique({
    where: { key },
    select: { key: true },
  });
  return row ? key : null;
};

// 保证系统标签的字典行存在（幂等）
export const ensureSystemTagRows = async () => {
  for (const row of SYSTEM_TAG_ROWS) {
    await prisma.tag_def.upsert({
      where: { key: row.key },
      create: row,
      update: { name: row.name, color: row.color, kind: "system" },
    });
  }
};

// 重算某个 key 的 usage_count（蓝图上带这个 key 的数量）。写蓝图后调用。
export const recountTagUsage = async (keys: string[]) => {
  const uniq = Array.from(new Set((keys || []).filter(Boolean)));
  for (const key of uniq) {
    const n = await prisma.blueprint.count({ where: { tag: { has: key } } });
    await prisma.tag_def.updateMany({ where: { key }, data: { usage_count: n } });
  }
};
