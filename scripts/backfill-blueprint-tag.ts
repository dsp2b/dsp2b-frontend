// 一次性回填脚本：给全部蓝图重算系统标签（仙术 / 一塔一物 / 黑盒）并维护 tag_def 热度计数。
//
// 用法（仓库根目录，需要 DATABASE_URL 指向目标库）：
//   pnpm run backfill:tag                                   # dry-run，只统计不写
//   pnpm run backfill:tag -- --apply                        # 真写
//   pnpm run backfill:tag -- --recipes recipes_map.json     # 附带给老数据补 recipe_ids
//
// 做这几件事（按顺序）：
//   0. （可选 --recipes）老数据缺两个字段，都由 Go 仓 cmd/recipes 从蓝图代码算出来、一次补齐：
//      · buildings 里每种建筑的 recipe_ids（黑盒识别要用）
//      · blueprint.stack（堆叠特征，仙术识别要用）
//      recipes_map.json 格式 {蓝图id: {recipes: {"<item_id>": [配方id...]}, stack: {...}|null}}
//      补完写回，以后不用再补。
//   1. 保证 tag_def 里系统标签的行存在（幂等）
//   2. 全量扫 blueprint，算系统标签写入 blueprint.tag。
//      **只动系统标签，不碰用户标签**：蓝图上已有的 u: 开头的 key 原样保留。
//   3. 重算所有 tag_def 的 usage_count
//
// 注意：Prisma 对 MongoDB 的 update 走事务，要求目标库是副本集（Atlas 默认是；
// 自建单机 mongod 不行，会报 P2031）。
//
// 判据和上传时一致（app/utils/blueprint-tag.ts），输入直接用表里已有的
// title / description / buildings 三个字段，不重新解析蓝图代码、不调解析服务。
// 全量重算而不是只补老行：老行在 Mongo 里没有 tag 这个 key，但 Prisma 因为
// schema 上有 @default([]) 会把它读成 []，和新上传的无标签蓝图分不开。靠幂等
// （算出来的值和库里一样就不写）避免无谓写入。

import { readFileSync } from "node:fs";
import { PrismaClient } from "@prisma/client";
import { detectSystemTags, SYSTEM_TAGS, SYSTEM_TAG_KEYS } from "../app/utils/blueprint-tag.ts";

const APPLY = process.argv.includes("--apply");
const BATCH = 500;
const SYSTEM_SET = new Set<string>(SYSTEM_TAG_KEYS);

// --recipes <path>：老数据 recipe_ids 映射
const recipesIdx = process.argv.indexOf("--recipes");
// 映射由 Go 仓 cmd/recipes 生成：{蓝图id: {recipes: {...}, stack: {...}|null}}
const RECIPES_MAP: Record<string, { recipes: Record<string, number[]>; stack: unknown }> | null =
  recipesIdx > 0 ? JSON.parse(readFileSync(process.argv[recipesIdx + 1], "utf-8")) : null;

async function main() {
  const prisma = new PrismaClient();
  try {
    const total = await prisma.blueprint.count();
    console.log(
      `蓝图总数 ${total}，全量重算系统标签，模式：${APPLY ? "APPLY（真写）" : "dry-run"}`
    );

    // 1) 系统标签字典行
    if (APPLY) {
      for (const key of SYSTEM_TAG_KEYS) {
        const def = SYSTEM_TAGS[key];
        await prisma.tag_def.upsert({
          where: { key },
          create: { key, name: def.name, color: def.color, kind: "system" },
          update: { name: def.name, color: def.color, kind: "system" },
        });
      }
      console.log("tag_def 系统标签行已就位");
    }

    const stat = { xianshu: 0, yita_yiwu: 0, heihe: 0, none: 0, changed: 0, unchanged: 0, badBuildings: 0, keptUserTags: 0, recipesFilled: 0 };
    const samples: string[] = [];

    let cursor: string | undefined = undefined;
    let seen = 0;
    const t0 = Date.now();
    type Row = {
      id: string;
      title: string;
      description: string | null;
      buildings: string;
      tag: string[];
      stack: string | null;
    };
    for (;;) {
      // 按 id 游标翻页，不用 skip（大表深翻页慢）。一直翻到没有行为止（自然收敛，不设上限）。
      const rows: Row[] = await prisma.blueprint.findMany({
        take: BATCH,
        orderBy: { id: "asc" },
        cursor: cursor ? { id: cursor } : undefined,
        skip: cursor ? 1 : 0,
        select: { id: true, title: true, description: true, buildings: true, tag: true, stack: true },
      });
      if (rows.length === 0) break;
      cursor = rows[rows.length - 1].id;

      const updates: { id: string; tag: string[]; buildings?: string; stack?: string | null }[] = [];
      for (const r of rows) {
        seen++;
        let buildings: { item_id: number; count: number; recipe_ids?: number[] }[];
        try {
          buildings = JSON.parse(r.buildings || "[]");
          if (!Array.isArray(buildings)) throw new Error("not array");
        } catch {
          stat.badBuildings++;
          samples.push(`  [buildings 解析失败] ${r.id} ${r.title}`);
          continue;
        }
        // 补 recipe_ids / stack：老数据没有，映射里有就补，并记下要写回
        let buildingsChanged = false;
        let stackJson: string | null | undefined = undefined; // undefined=不动
        if (RECIPES_MAP) {
          const map = RECIPES_MAP[r.id];
          if (map) {
            if (buildings.some((b) => b.recipe_ids === undefined)) {
              for (const b of buildings) {
                if (b.recipe_ids === undefined) {
                  b.recipe_ids = map.recipes?.[String(b.item_id)] || [];
                  buildingsChanged = true;
                }
              }
            }
            // 只补「字段不存在」的老行。Prisma 对不存在的字段读成 null，和「已存 null」分不开，
            // 所以这里对 stack === null 也补——补完写 null 也不算变化（下面 same 判断会跳过）
            if (r.stack === null || r.stack === undefined) {
              const nextStack = map.stack ? JSON.stringify(map.stack) : null;
              if (nextStack !== r.stack) stackJson = nextStack;
            }
          }
        }
        let stack: unknown = null;
        try {
          stack = JSON.parse(stackJson !== undefined ? (stackJson ?? "null") : r.stack || "null");
        } catch {
          stack = null;
        }
        const system = detectSystemTags({
          title: r.title,
          description: r.description,
          buildings,
          stack: stack as never,
        });
        if (system.includes("xianshu")) stat.xianshu++;
        if (system.includes("yita_yiwu")) stat.yita_yiwu++;
        if (system.includes("heihe")) stat.heihe++;
        if (system.length === 0) stat.none++;
        // 保留用户标签（非系统 key），系统标签整体替换为最新识别结果
        const userTags = (r.tag ?? []).filter((k) => !SYSTEM_SET.has(k));
        if (userTags.length) stat.keptUserTags++;
        const next = [...system, ...userTags];
        if (system.length && samples.length < 40) {
          samples.push(`  [${system.join("+")}${userTags.length ? "+" + userTags.join("+") : ""}] ${r.id} ${r.title}`);
        }
        const old = r.tag ?? [];
        const same = old.length === next.length && old.every((v, i) => v === next[i]);
        const stackChanged = stackJson !== undefined;
        if (buildingsChanged || stackChanged) stat.recipesFilled++;
        if (same && !buildingsChanged && !stackChanged) {
          stat.unchanged++;
        } else {
          if (!same) stat.changed++;
          updates.push({
            id: r.id,
            tag: next,
            ...(buildingsChanged ? { buildings: JSON.stringify(buildings) } : {}),
            ...(stackChanged ? { stack: stackJson } : {}),
          });
        }
      }

      if (APPLY && updates.length) {
        await Promise.all(
          updates.map((u) =>
            prisma.blueprint.update({
              where: { id: u.id },
              data: {
                tag: u.tag,
                ...(u.buildings ? { buildings: u.buildings } : {}),
                ...(u.stack !== undefined ? { stack: u.stack } : {}),
              },
            })
          )
        );
      }
      if (seen % 2000 < BATCH) {
        console.log(`  …已扫 ${seen} 行，${((Date.now() - t0) / 1000).toFixed(1)}s`);
      }
    }

    // 3) 热度计数
    if (APPLY) {
      const defs = await prisma.tag_def.findMany({ select: { key: true } });
      for (const d of defs) {
        const n = await prisma.blueprint.count({ where: { tag: { has: d.key } } });
        await prisma.tag_def.update({ where: { key: d.key }, data: { usage_count: n } });
      }
      const defCount = await prisma.tag_def.count();
      console.log(`tag_def 热度已重算（${defCount} 条）`);
    }

    console.log("\n==== 统计 ====");
    console.log(`扫过 ${seen} 行`);
    console.log(`命中「仙术」: ${stat.xianshu}`);
    console.log(`命中「一塔一物」: ${stat.yita_yiwu}`);
    console.log(`命中「黑盒」: ${stat.heihe}`);
    console.log(`无系统标签: ${stat.none}`);
    console.log(`带用户标签（已保留）: ${stat.keptUserTags}`);
    console.log(`buildings 字段解析失败: ${stat.badBuildings}`);
    console.log(`补了 recipe_ids / stack 的行: ${stat.recipesFilled}${RECIPES_MAP ? "" : "（未传 --recipes）"}`);
    console.log(`需写入: ${stat.changed}，无需写入: ${stat.unchanged}`);
    console.log(APPLY ? "已写入。" : "dry-run 未写入；确认无误后加 --apply 执行。");
    if (samples.length) {
      console.log("\n==== 命中样例（最多 40 条）====");
      samples.forEach((s) => console.log(s));
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
