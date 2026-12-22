// 旧数据回填脚本：重新计算蓝图的用途、占地、物品类型与每分钟数量、系统特点，并维护 tag_def 热度。
//
// 完整流程（仓库根目录，需要 DATABASE_URL 指向目标库）：
//   1. 导出蓝图代码与哈希：
//      node scripts/backfill-blueprint.ts export --out blueprints.jsonl
//   2. 在 Go 仓库运行批量解析：
//      go run ./cmd/recipes -batch < blueprints.jsonl > parsed.jsonl
//   3. 生成只读报告（默认模式，不写库）：
//      node scripts/backfill-blueprint.ts report --parsed parsed.jsonl [--out report.json]
//   4. 确认后写入（必须提供尚不存在的 --backup 文件、代码哈希来源和 --confirm）：
//      node scripts/backfill-blueprint.ts apply --parsed parsed.jsonl --backup backup.jsonl --confirm
//   5. 如需回滚，按备份文件原样还原：
//      node scripts/backfill-blueprint.ts restore --backup backup.jsonl --confirm [--force]

import { createHash } from "node:crypto";
import {
  closeSync,
  createReadStream,
  createWriteStream,
  existsSync,
  fsyncSync,
  openSync,
  writeFileSync,
  writeSync,
} from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";
import { PrismaClient, type Prisma } from "@prisma/client";
import {
  decide,
  type BackfillBlueprintRow,
  type BackfillDecision,
  type BackfillNextState,
  type BackfillParsedEntry,
  type BackfillReason,
} from "../app/utils/backfill-decision.ts";
import {
  buildBackfillUpdateCommand,
  buildRestoreUpdateCommand,
  type BackfillLockSnapshot,
} from "../app/utils/backfill-lock.ts";
import { SYSTEM_TAGS, SYSTEM_TAG_KEYS } from "../app/utils/blueprint-tag.ts";

const BATCH_SIZE = 200;
const MAX_EXAMPLES_PER_KIND = 20;

export const BACKFILL_BLUEPRINT_FIELDS = [
  "purpose",
  "area_width",
  "area_height",
  "area_count",
  "tag",
  "tags_id",
  "buildings",
  "stack",
  "edited",
] as const;

// 备份查询只取需要备份的字段和还原校验所需的 updatetime，不拉取大体积的 blueprint 代码
export const BACKUP_BLUEPRINT_PROJECTION: Prisma.InputJsonObject = {
  _id: 1,
  updatetime: 1,
  purpose: 1,
  area_width: 1,
  area_height: 1,
  area_count: 1,
  tag: 1,
  tags_id: 1,
  buildings: 1,
  stack: 1,
  edited: 1,
};

type ReportReason =
  | BackfillReason
  | "code_changed"
  | "missing_hash"
  | "changed_during_run"
  | "missing_backup_doc";

type ReportExample = {
  id: string;
  title: string;
  reason: ReportReason;
  detail?: string;
};

type TraitCounts = {
  xianshu: number;
  yita_yiwu: number;
  heihe: number;
  none: number;
  with_user_tags: number;
};

type BackfillReport = {
  mode: "report" | "apply";
  total: number;
  actions: {
    replace: number;
    keep_author: number;
    skip: number;
    changed: number;
    unchanged: number;
    applied: number;
    errors: number;
  };
  reasons: Record<ReportReason, number>;
  purposes: Record<string, number>;
  traitsBefore: TraitCounts;
  traitsAfter: TraitCounts;
  examples: Record<string, ReportExample[]>;
  errors: { id: string; title: string; error: string }[];
};

type BackupTagDefRecord = {
  type: "tag_def_snapshot";
  docs: Record<string, unknown>[];
};

export type BackupBlueprintRecord = {
  type: "blueprint";
  id: string;
  raw_id: unknown;
  code_hash: string;
  updatetime: unknown;
  set: Record<string, unknown>;
  unset: string[];
  products: Record<string, unknown>[];
};

type BackupRecord = BackupTagDefRecord | BackupBlueprintRecord;

export type RawWriteExpectation = {
  minN?: number;
  exactN?: number;
};

const HELP_TEXT = `用法：node scripts/backfill-blueprint.ts <命令> [选项]

命令：
  export   流式导出全部蓝图的 id、blueprint 代码和 code_hash
           参数：--out <blueprints.jsonl>

  report   （默认）只读分析并输出中文报告，绝不修改数据库
           参数：--parsed <parsed.jsonl> [--exported <blueprints.jsonl>] [--out <report.json>]

  apply    按解析结果回填数据库；每批写入前先将旧值写入并刷盘到备份文件
           参数：--parsed <parsed.jsonl> --backup <backup.jsonl> --confirm
                 [--exported <blueprints.jsonl>] [--out <report.json>]

  restore  按备份文件原样还原蓝图字段（含原本缺失的字段）、产物行（含原 _id 与 createtime）及 tag_def
           参数：--backup <backup.jsonl> --confirm [--force]

典型流程：
  1. node scripts/backfill-blueprint.ts export --out blueprints.jsonl
  2. go run ./cmd/recipes -batch < blueprints.jsonl > parsed.jsonl
  3. node scripts/backfill-blueprint.ts report --parsed parsed.jsonl --out report.json
  4. node scripts/backfill-blueprint.ts apply --parsed parsed.jsonl --backup backup.jsonl --confirm
  5. node scripts/backfill-blueprint.ts restore --backup backup.jsonl --confirm

安全说明：
  - apply 必须有代码哈希来源（--exported、--parsed 同目录的 blueprints.jsonl 或解析行自带 code_hash），否则拒绝启动；缺少哈希的蓝图会被跳过。
  - apply 缺少 --backup 或 --confirm、或备份文件已存在时直接拒绝执行。
  - 若 apply 中途中断，再次执行必须指定新的 --backup 文件；需要回滚多份备份时，必须按时间倒序还原（先还原最新的备份，再依次还原更早的备份）。
  - restore 默认跳过回填后已被作者编辑（蓝图代码或 updatetime 变化）的蓝图并列出，确认要覆盖时再加 --force。
  - 回填绝不修改 blueprint.updatetime；apply 或 restore 有任何单行失败时退出码为 1。
`;

const REASON_LABELS: Record<ReportReason, string> = {
  matched_old_auto: "与旧自动规则一致（替换）",
  matched_new_auto: "与新自动规则一致（重复执行）",
  author_modified_tags: "作者修改过产物标签（保留）",
  author_emptied_tags: "作者清空了产物标签（保留）",
  missing_parsed: "缺少解析结果（跳过）",
  parse_error: "蓝图解析失败（跳过）",
  unknown_buildings: "超半数建筑无法识别（跳过）",
  already_edited: "已由作者在新页面保存（跳过）",
  code_changed: "导出后蓝图代码已变更（跳过）",
  missing_hash: "缺少导出代码哈希（跳过）",
  changed_during_run: "回填期间被作者修改（跳过）",
  missing_backup_doc: "备份阶段未找到原始文档（跳过）",
};

const PURPOSE_LABELS: Record<string, string> = {
  production: "生产线",
  mall: "超市",
  power: "发电",
  mining: "采集",
  dyson: "戴森球",
  defense: "防御",
  logistics: "物流仓储",
  none: "无用途",
};

export function sha256Hex(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

function createPrisma(datasourceUrl?: string): PrismaClient {
  return new PrismaClient(datasourceUrl ? { datasourceUrl } : undefined);
}

export class ChangedDuringRunError extends Error {
  constructor(id: string) {
    super(`蓝图在回填期间被修改：${id}`);
    this.name = "ChangedDuringRunError";
  }
}

export function assertRawWriteOk(
  reply: unknown,
  opName: string,
  expected?: RawWriteExpectation
): void {
  if (!reply || typeof reply !== "object") {
    throw new Error(`MongoDB ${opName} 返回空响应`);
  }
  const r = reply as Record<string, unknown>;
  if (r.ok !== 1) {
    const errmsg = r.errmsg ? ` ${String(r.errmsg)}` : "";
    throw new Error(`MongoDB ${opName} 失败：ok=${String(r.ok)}${errmsg}`);
  }
  if (Array.isArray(r.writeErrors) && r.writeErrors.length > 0) {
    const first = r.writeErrors[0] as Record<string, unknown>;
    const msg = first?.errmsg ? String(first.errmsg) : JSON.stringify(first);
    throw new Error(`MongoDB ${opName} 写入错误：${msg}`);
  }
  if (r.writeConcernError) {
    const wce = r.writeConcernError as Record<string, unknown>;
    const msg = wce?.errmsg ? String(wce.errmsg) : JSON.stringify(wce);
    throw new Error(`MongoDB ${opName} 写关注错误：${msg}`);
  }
  if (expected?.exactN !== undefined && r.n !== expected.exactN) {
    throw new Error(`MongoDB ${opName} 影响行数不符：期望 ${expected.exactN}，实际 ${String(r.n)}`);
  }
  if (expected?.minN !== undefined && (typeof r.n !== "number" || r.n < expected.minN)) {
    throw new Error(`MongoDB ${opName} 影响行数不足：至少 ${expected.minN}，实际 ${String(r.n)}`);
  }
}

export function buildBatchBackup<T extends { row: { id: string }; codeHash: string }>(
  batch: readonly T[],
  rawBpById: ReadonlyMap<string, Record<string, unknown>>,
  rawProductsByBpId: ReadonlyMap<string, Record<string, unknown>[]>
): {
  backedUp: { item: T; rawDoc: Record<string, unknown> }[];
  missing: T[];
  records: BackupBlueprintRecord[];
} {
  const backedUp: { item: T; rawDoc: Record<string, unknown> }[] = [];
  const missing: T[] = [];
  const records: BackupBlueprintRecord[] = [];

  for (const item of batch) {
    const rawDoc = rawBpById.get(item.row.id);
    if (!rawDoc) {
      missing.push(item);
      continue;
    }
    const set: Record<string, unknown> = {};
    const unset: string[] = [];
    for (const field of BACKFILL_BLUEPRINT_FIELDS) {
      if (Object.prototype.hasOwnProperty.call(rawDoc, field)) {
        set[field] = rawDoc[field];
      } else {
        unset.push(field);
      }
    }
    records.push({
      type: "blueprint",
      id: item.row.id,
      raw_id: rawDoc._id,
      code_hash: item.codeHash,
      updatetime: rawDoc.updatetime,
      set,
      unset,
      products: rawProductsByBpId.get(item.row.id) ?? [],
    });
    backedUp.push({ item, rawDoc });
  }

  return { backedUp, missing, records };
}

export async function runRawWrite(
  prisma: PrismaClient,
  command: Prisma.InputJsonObject,
  opName: string,
  expected?: RawWriteExpectation
): Promise<Record<string, unknown>> {
  const reply = await prisma.$runCommandRaw(command);
  assertRawWriteOk(reply, opName, expected);
  return reply as Record<string, unknown>;
}

const CONFLICT_RETRY_DELAYS_MS = [100, 300, 1000, 2000, 5000, 10000];

/**
 * 某一行正被另一个事务占用时（作者正在保存，或上次被强行中断、数据库还没回滚）等一会儿再写。
 * 每次重跑都拿同一份原始快照重新核对代码和 updatetime，不会覆盖别人刚写入的内容。
 */
export async function applyBlueprintWithRetry(
  prisma: PrismaClient,
  row: { id: string },
  snapshot: BackfillLockSnapshot,
  next: BackfillNextState
): Promise<"applied" | "changed_during_run"> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await applyBlueprintInTransaction(prisma, row, snapshot, next);
    } catch (err) {
      const delay = CONFLICT_RETRY_DELAYS_MS[attempt];
      if ((err as { code?: unknown } | null)?.code !== "P2034" || delay === undefined) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
}

async function applyBlueprintInTransaction(
  prisma: PrismaClient,
  row: { id: string },
  snapshot: BackfillLockSnapshot,
  next: BackfillNextState
): Promise<"applied" | "changed_during_run"> {
  try {
    await prisma.$transaction(async (tx) => {
      // 乐观锁：代码和 updatetime 仍与读到的原始快照一致才写入，防止覆盖并发编辑。
      // 必须走原始命令：类型化 updateMany 会把 updatetime 条件写成 Timestamp，Date 存法永远不命中
      const reply = (await tx.$runCommandRaw(
        buildBackfillUpdateCommand(snapshot, next)
      )) as Record<string, unknown>;
      assertRawWriteOk(reply, `update blueprint(${row.id})`);
      if (reply.n !== 1) {
        throw new ChangedDuringRunError(row.id);
      }
      await tx.blueprint_product.deleteMany({
        where: { blueprint_id: row.id },
      });
      if (next.products.length > 0) {
        await tx.blueprint_product.createMany({
          data: next.products.map((p) => ({
            blueprint_id: row.id,
            item_id: p.item_id,
            count: p.count,
            role: p.role,
            rate: p.rate,
          })),
        });
      }
    });
    return "applied";
  } catch (err) {
    if (err instanceof ChangedDuringRunError) {
      return "changed_during_run";
    }
    throw err;
  }
}

type ParsedArgs = {
  command: "export" | "report" | "apply" | "restore" | "help";
  flags: Record<string, string | boolean>;
};

function parseCliArgs(argv: string[]): ParsedArgs {
  if (argv.length === 0 || argv.includes("--help") || argv.includes("-h")) {
    return { command: "help", flags: {} };
  }

  let command: ParsedArgs["command"] = "report";
  let startIdx = 0;
  const first = argv[0];
  if (first === "export" || first === "report" || first === "apply" || first === "restore") {
    command = first;
    startIdx = 1;
  } else if (!first.startsWith("-")) {
    throw new Error(`未知命令：${first}（使用 --help 查看用法）`);
  }

  const flags: Record<string, string | boolean> = {};
  for (let i = startIdx; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith("--")) {
      throw new Error(`无法识别的参数：${arg}`);
    }
    const key = arg.slice(2);
    if (key === "confirm" || key === "force") {
      flags[key] = true;
      continue;
    }
    const val = argv[i + 1];
    if (val === undefined || val.startsWith("--")) {
      throw new Error(`参数 --${key} 缺少取值`);
    }
    flags[key] = val;
    i++;
  }

  return { command, flags };
}

function getStringFlag(flags: Record<string, string | boolean>, key: string): string | undefined {
  const v = flags[key];
  return typeof v === "string" && v.length > 0 ? v : undefined;
}

function createEmptyReport(mode: "report" | "apply"): BackfillReport {
  return {
    mode,
    total: 0,
    actions: {
      replace: 0,
      keep_author: 0,
      skip: 0,
      changed: 0,
      unchanged: 0,
      applied: 0,
      errors: 0,
    },
    reasons: {
      matched_old_auto: 0,
      matched_new_auto: 0,
      author_modified_tags: 0,
      author_emptied_tags: 0,
      missing_parsed: 0,
      parse_error: 0,
      unknown_buildings: 0,
      already_edited: 0,
      code_changed: 0,
      missing_hash: 0,
      changed_during_run: 0,
      missing_backup_doc: 0,
    },
    purposes: {
      production: 0,
      mall: 0,
      power: 0,
      mining: 0,
      dyson: 0,
      defense: 0,
      logistics: 0,
      none: 0,
    },
    traitsBefore: { xianshu: 0, yita_yiwu: 0, heihe: 0, none: 0, with_user_tags: 0 },
    traitsAfter: { xianshu: 0, yita_yiwu: 0, heihe: 0, none: 0, with_user_tags: 0 },
    examples: {},
    errors: [],
  };
}

function recordTraits(bucket: TraitCounts, tags: readonly string[]): void {
  let hasSystem = false;
  if (tags.includes("xianshu")) {
    bucket.xianshu++;
    hasSystem = true;
  }
  if (tags.includes("yita_yiwu")) {
    bucket.yita_yiwu++;
    hasSystem = true;
  }
  if (tags.includes("heihe")) {
    bucket.heihe++;
    hasSystem = true;
  }
  if (!hasSystem) {
    bucket.none++;
  }
  if (tags.some((t) => t.startsWith("u:"))) {
    bucket.with_user_tags++;
  }
}

function addExample(report: BackfillReport, kind: string, example: ReportExample): void {
  if (!report.examples[kind]) {
    report.examples[kind] = [];
  }
  if (report.examples[kind].length < MAX_EXAMPLES_PER_KIND) {
    report.examples[kind].push(example);
  }
}

// 按 _id 翻页，不用 getMore：游标编号是 64 位整数，经 Prisma 变成 JS 数字后丢精度，
// 第二页会报 CursorNotFound。projection 不能去掉 _id。
async function findAllRaw(
  prisma: PrismaClient,
  collection: string,
  filter: Prisma.InputJsonObject,
  projection?: Prisma.InputJsonObject
): Promise<Record<string, unknown>[]> {
  const docs: Record<string, unknown>[] = [];
  let after: unknown;
  for (;;) {
    const result = (await prisma.$runCommandRaw({
      find: collection,
      filter:
        after === undefined
          ? filter
          : { $and: [filter, { _id: { $gt: after as Prisma.InputJsonValue } }] },
      sort: { _id: 1 },
      limit: 1000,
      singleBatch: true,
      ...(projection ? { projection } : {}),
    })) as { cursor?: { firstBatch?: Record<string, unknown>[] } };
    const batch = result.cursor?.firstBatch ?? [];
    // 单批受 16MB 限制可能不足 1000 条，因此翻到空页才算结束
    if (batch.length === 0) return docs;
    docs.push(...batch);
    after = batch[batch.length - 1]._id;
  }
}

function extractRawOid(rawId: unknown): string {
  if (typeof rawId === "string") return rawId;
  if (typeof rawId === "object" && rawId !== null && "$oid" in rawId) {
    return String((rawId as { $oid: unknown }).$oid);
  }
  return String(rawId);
}

async function readParsedJsonl(
  parsedPath: string
): Promise<{ parsedMap: Map<string, BackfillParsedEntry>; inlineHashes: Map<string, string> }> {
  const parsedMap = new Map<string, BackfillParsedEntry>();
  const inlineHashes = new Map<string, string>();
  const rl = readline.createInterface({
    input: createReadStream(parsedPath, { encoding: "utf8" }),
    crlfDelay: Infinity,
  });

  let lineNo = 0;
  for await (const rawLine of rl) {
    lineNo++;
    const line = rawLine.trim();
    if (!line) continue;
    let obj: BackfillParsedEntry & { code_hash?: string };
    try {
      obj = JSON.parse(line);
    } catch (err) {
      throw new Error(`解析 ${parsedPath} 第 ${lineNo} 行 JSON 失败：${(err as Error).message}`);
    }
    if (typeof obj.id === "string" && obj.id.length > 0) {
      parsedMap.set(obj.id, obj);
      if (typeof obj.code_hash === "string" && obj.code_hash.length > 0) {
        inlineHashes.set(obj.id, obj.code_hash);
      }
    }
  }

  return { parsedMap, inlineHashes };
}

async function readExportedHashes(
  exportedPath: string,
  target: Map<string, string>
): Promise<void> {
  const rl = readline.createInterface({
    input: createReadStream(exportedPath, { encoding: "utf8" }),
    crlfDelay: Infinity,
  });

  let lineNo = 0;
  for await (const rawLine of rl) {
    lineNo++;
    const line = rawLine.trim();
    if (!line) continue;
    let obj: { id?: string; blueprint?: string; code_hash?: string };
    try {
      obj = JSON.parse(line);
    } catch (err) {
      throw new Error(`解析 ${exportedPath} 第 ${lineNo} 行 JSON 失败：${(err as Error).message}`);
    }
    if (typeof obj.id !== "string" || obj.id.length === 0) continue;
    if (typeof obj.code_hash === "string" && obj.code_hash.length > 0) {
      target.set(obj.id, obj.code_hash);
    } else if (typeof obj.blueprint === "string") {
      target.set(obj.id, sha256Hex(obj.blueprint));
    }
  }
}

async function runExport(outPath: string): Promise<void> {
  const prisma = createPrisma();
  const stream = createWriteStream(outPath, { encoding: "utf8" });
  let count = 0;

  try {
    let cursor: string | undefined;
    for (;;) {
      const rows = await prisma.blueprint.findMany({
        take: BATCH_SIZE,
        orderBy: { id: "asc" },
        cursor: cursor ? { id: cursor } : undefined,
        skip: cursor ? 1 : 0,
        select: { id: true, blueprint: true },
      });
      if (rows.length === 0) break;
      cursor = rows[rows.length - 1].id;

      for (const row of rows) {
        const line =
          JSON.stringify({
            id: row.id,
            blueprint: row.blueprint,
            code_hash: sha256Hex(row.blueprint),
          }) + "\n";
        if (!stream.write(line)) {
          await new Promise<void>((resolve) => stream.once("drain", resolve));
        }
        count++;
      }
    }

    await new Promise<void>((resolve, reject) => {
      stream.end(() => resolve());
      stream.once("error", reject);
    });
    console.log(`已导出 ${count} 条蓝图到 ${outPath}`);
  } finally {
    await prisma.$disconnect();
  }
}

function printReport(report: BackfillReport): void {
  console.log(`\n==== 回填${report.mode === "apply" ? "执行" : "只读"}报告 ====`);
  console.log(`扫描蓝图总数：${report.total}`);
  console.log(
    `动作统计：替换 ${report.actions.replace}，保留作者 ${report.actions.keep_author}，跳过 ${report.actions.skip}`
  );
  console.log(
    `变更统计：需写入 ${report.actions.changed}，无变化 ${report.actions.unchanged}` +
      (report.mode === "apply"
        ? `，已写入 ${report.actions.applied}，失败 ${report.actions.errors}`
        : "")
  );

  console.log("\n---- 原因分布 ----");
  for (const [reason, count] of Object.entries(report.reasons) as [ReportReason, number][]) {
    if (count > 0) {
      console.log(`  ${REASON_LABELS[reason]}（${reason}）：${count}`);
    }
  }

  console.log("\n---- 用途分布（回填后） ----");
  for (const [purpose, count] of Object.entries(report.purposes)) {
    if (count > 0) {
      console.log(`  ${PURPOSE_LABELS[purpose] ?? purpose}（${purpose}）：${count}`);
    }
  }

  console.log("\n---- 特点分布（回填前 → 回填后） ----");
  console.log(`  仙术：${report.traitsBefore.xianshu} → ${report.traitsAfter.xianshu}`);
  console.log(`  一塔一物：${report.traitsBefore.yita_yiwu} → ${report.traitsAfter.yita_yiwu}`);
  console.log(`  黑盒：${report.traitsBefore.heihe} → ${report.traitsAfter.heihe}`);
  console.log(`  无系统特点：${report.traitsBefore.none} → ${report.traitsAfter.none}`);
  console.log(
    `  含用户标签（u:）：${report.traitsBefore.with_user_tags} → ${report.traitsAfter.with_user_tags}`
  );

  const exampleEntries = Object.entries(report.examples).filter(([, list]) => list.length > 0);
  if (exampleEntries.length > 0) {
    console.log(`\n---- 样例（每类最多 ${MAX_EXAMPLES_PER_KIND} 条） ----`);
    for (const [kind, list] of exampleEntries) {
      console.log(`  [${kind}]（共展示 ${list.length} 条）：`);
      for (const item of list) {
        const suffix = item.detail ? ` - ${item.detail}` : "";
        console.log(`    ${item.id} | ${item.title} | ${REASON_LABELS[item.reason]}${suffix}`);
      }
    }
  }

  if (report.errors.length > 0) {
    console.log(`\n---- 写入失败（${report.errors.length} 条） ----`);
    for (const err of report.errors) {
      console.log(`  ${err.id} | ${err.title} | ${err.error}`);
    }
  }
}

async function ensureSystemTagDefs(prisma: PrismaClient): Promise<void> {
  const existing = await prisma.tag_def.findMany({
    where: { key: { in: SYSTEM_TAG_KEYS } },
    select: { key: true, name: true, color: true, kind: true },
  });
  const byKey = new Map(existing.map((d) => [d.key, d]));

  for (const key of SYSTEM_TAG_KEYS) {
    const def = SYSTEM_TAGS[key];
    const cur = byKey.get(key);
    if (cur && cur.name === def.name && cur.color === def.color && cur.kind === "system") {
      continue;
    }
    await prisma.tag_def.upsert({
      where: { key },
      create: { key, name: def.name, color: def.color, kind: "system" },
      update: { name: def.name, color: def.color, kind: "system" },
    });
  }
}

async function recountTagDefUsage(prisma: PrismaClient): Promise<void> {
  const defs = await prisma.tag_def.findMany({
    select: { key: true, usage_count: true },
  });
  for (const d of defs) {
    const count = await prisma.blueprint.count({
      where: { tag: { has: d.key } },
    });
    if (d.usage_count !== count) {
      await prisma.tag_def.update({
        where: { key: d.key },
        data: { usage_count: count },
      });
    }
  }
}

export async function runReportOrApply(opts: {
  mode: "report" | "apply";
  parsedPath: string;
  exportedPath?: string;
  backupPath?: string;
  outPath?: string;
  // 测试时指向专门的测试库；缺省用 DATABASE_URL
  datasourceUrl?: string;
}): Promise<BackfillReport> {
  const { parsedMap, inlineHashes } = await readParsedJsonl(opts.parsedPath);

  const hashMap = new Map<string, string>(inlineHashes);
  let hasExportedFile = false;
  const candidateExported =
    opts.exportedPath ?? path.join(path.dirname(opts.parsedPath), "blueprints.jsonl");
  if (opts.exportedPath) {
    if (!existsSync(opts.exportedPath)) {
      throw new Error(`找不到 --exported 文件：${opts.exportedPath}`);
    }
    await readExportedHashes(opts.exportedPath, hashMap);
    hasExportedFile = true;
  } else if (existsSync(candidateExported)) {
    await readExportedHashes(candidateExported, hashMap);
    hasExportedFile = true;
  }

  const hasHashSource = hasExportedFile || inlineHashes.size > 0;
  if (!hasHashSource) {
    if (opts.mode === "apply") {
      throw new Error(
        "apply 缺少代码哈希来源：请提供 --exported <blueprints.jsonl> 或将 blueprints.jsonl 放在 --parsed 同目录下"
      );
    }
    console.warn(
      "警告：未找到代码哈希来源（--exported 或 --parsed 同目录的 blueprints.jsonl），报告无法校验导出后蓝图代码是否变更。"
    );
  }

  let backupFd: number | null = null;
  if (opts.mode === "apply") {
    if (!opts.backupPath) {
      throw new Error("apply 必须指定 --backup <backup.jsonl>");
    }
    // 原子创建：备份文件已存在时直接拒绝，防止覆盖旧备份
    try {
      backupFd = openSync(opts.backupPath, "wx");
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code === "EEXIST") {
        throw new Error(`备份文件已存在，拒绝覆盖：${opts.backupPath}`);
      }
      throw err;
    }
  }

  const prisma = createPrisma(opts.datasourceUrl);
  const report = createEmptyReport(opts.mode);

  const recordSkipped = (
    dbRow: { id: string; title: string; purpose: string | null; tag: string[] },
    reason: ReportReason,
    detail?: string
  ) => {
    report.actions.skip++;
    report.actions.unchanged++;
    report.reasons[reason]++;
    report.purposes[dbRow.purpose ?? "none"] =
      (report.purposes[dbRow.purpose ?? "none"] ?? 0) + 1;
    recordTraits(report.traitsAfter, dbRow.tag ?? []);
    addExample(report, `skip_${reason}`, {
      id: dbRow.id,
      title: dbRow.title,
      reason,
      detail,
    });
  };

  try {
    if (opts.mode === "apply" && backupFd !== null) {
      // 先备份 tag_def 快照并刷盘，再补齐系统标签行
      const rawTagDefs = await findAllRaw(prisma, "tag_def", {});
      const tagSnapshot: BackupTagDefRecord = {
        type: "tag_def_snapshot",
        docs: rawTagDefs,
      };
      writeSync(backupFd, JSON.stringify(tagSnapshot) + "\n", undefined, "utf8");
      fsyncSync(backupFd);
      await ensureSystemTagDefs(prisma);
    }

    let cursor: string | undefined;
    for (;;) {
      const rows = await prisma.blueprint.findMany({
        take: BATCH_SIZE,
        orderBy: { id: "asc" },
        cursor: cursor ? { id: cursor } : undefined,
        skip: cursor ? 1 : 0,
        select: {
          id: true,
          title: true,
          description: true,
          blueprint: true,
          updatetime: true,
          tags_id: true,
          tag: true,
          buildings: true,
          stack: true,
          purpose: true,
          area_width: true,
          area_height: true,
          area_count: true,
          edited: true,
          blueprint_product: {
            select: {
              item_id: true,
              count: true,
              role: true,
              rate: true,
            },
          },
        },
      });
      if (rows.length === 0) break;
      cursor = rows[rows.length - 1].id;

      const batchToApply: {
        row: (typeof rows)[number];
        codeHash: string;
        decision: BackfillDecision;
      }[] = [];

      for (const dbRow of rows) {
        report.total++;
        recordTraits(report.traitsBefore, dbRow.tag ?? []);

        const currentHash = sha256Hex(dbRow.blueprint);
        if (opts.mode === "apply" || hasHashSource) {
          const expectedHash = hashMap.get(dbRow.id);
          if (expectedHash === undefined) {
            recordSkipped(dbRow, "missing_hash");
            continue;
          }
          if (currentHash !== expectedHash) {
            recordSkipped(dbRow, "code_changed");
            continue;
          }
        }

        const decisionRow: BackfillBlueprintRow = {
          id: dbRow.id,
          title: dbRow.title,
          description: dbRow.description,
          tags_id: dbRow.tags_id,
          tag: dbRow.tag,
          buildings: dbRow.buildings,
          stack: dbRow.stack,
          purpose: dbRow.purpose,
          area_width: dbRow.area_width,
          area_height: dbRow.area_height,
          area_count: dbRow.area_count,
          edited: dbRow.edited,
          products: dbRow.blueprint_product,
        };

        const parsedEntry = parsedMap.get(dbRow.id);
        const decision = decide(decisionRow, parsedEntry);

        if (decision.action === "skip" || !decision.next) {
          recordSkipped(
            dbRow,
            decision.reason,
            parsedEntry?.error ? String(parsedEntry.error) : undefined
          );
          continue;
        }

        if (!decision.changed) {
          report.actions[decision.action]++;
          report.reasons[decision.reason]++;
          report.actions.unchanged++;
          const purposeKey = decision.next.purpose ?? "none";
          report.purposes[purposeKey] = (report.purposes[purposeKey] ?? 0) + 1;
          recordTraits(report.traitsAfter, decision.next.tag);
          continue;
        }

        if (opts.mode === "report") {
          report.actions[decision.action]++;
          report.reasons[decision.reason]++;
          report.actions.changed++;
          const purposeKey = decision.next.purpose ?? "none";
          report.purposes[purposeKey] = (report.purposes[purposeKey] ?? 0) + 1;
          recordTraits(report.traitsAfter, decision.next.tag);
          addExample(report, decision.action, {
            id: dbRow.id,
            title: dbRow.title,
            reason: decision.reason,
          });
        } else {
          batchToApply.push({ row: dbRow, codeHash: currentHash, decision });
        }
      }

      if (opts.mode === "apply" && batchToApply.length > 0 && backupFd !== null) {
        // 用投影只取备份所需字段和 updatetime，不拉取整段 blueprint 代码
        const oidFilter = batchToApply.map((item) => ({ $oid: item.row.id }));
        const rawBlueprints = await findAllRaw(
          prisma,
          "blueprint",
          { _id: { $in: oidFilter } },
          BACKUP_BLUEPRINT_PROJECTION
        );
        const rawProducts = await findAllRaw(prisma, "blueprint_product", {
          blueprint_id: { $in: oidFilter },
        });

        const rawBpById = new Map<string, Record<string, unknown>>();
        for (const doc of rawBlueprints) {
          rawBpById.set(extractRawOid(doc._id), doc);
        }

        const rawProductsByBpId = new Map<string, Record<string, unknown>[]>();
        for (const prod of rawProducts) {
          const bpId = extractRawOid(prod.blueprint_id);
          const list = rawProductsByBpId.get(bpId);
          if (list) {
            list.push(prod);
          } else {
            rawProductsByBpId.set(bpId, [prod]);
          }
        }

        // 决定是按 Prisma 读到的行算的。读行之后、快照读回之前若被作者保存过（updatetime 变了），
        // 快照里已是作者的新数据而决定还是旧的，这种不写：再读一次类型化 updatetime 与读到的行比对
        const freshRows = await prisma.blueprint.findMany({
          where: { id: { in: batchToApply.map((item) => item.row.id) } },
          select: { id: true, updatetime: true },
        });
        const freshUpdatetimeById = new Map(freshRows.map((r) => [r.id, r.updatetime.getTime()]));
        const stableItems: typeof batchToApply = [];
        for (const item of batchToApply) {
          if (freshUpdatetimeById.get(item.row.id) === item.row.updatetime.getTime()) {
            stableItems.push(item);
          } else {
            recordSkipped(item.row, "changed_during_run");
          }
        }

        // 只为确实拿到原始文档的蓝图写备份并执行事务，没拿到原始文档的一律跳过
        const {
          backedUp: backedUpItems,
          missing: missingBackupItems,
          records: backupRecords,
        } = buildBatchBackup(stableItems, rawBpById, rawProductsByBpId);

        for (const item of missingBackupItems) {
          recordSkipped(item.row, "missing_backup_doc");
        }

        if (backupRecords.length > 0) {
          const backupChunk = backupRecords.map((rec) => JSON.stringify(rec)).join("\n") + "\n";
          writeSync(backupFd, backupChunk, undefined, "utf8");
          fsyncSync(backupFd);
        }

        for (const { item: { row, decision }, rawDoc } of backedUpItems) {
          const next = decision.next!;
          try {
            const outcome = await applyBlueprintWithRetry(
              prisma,
              row,
              { _id: rawDoc._id, blueprint: row.blueprint, updatetime: rawDoc.updatetime },
              next
            );
            if (outcome === "changed_during_run") {
              recordSkipped(row, "changed_during_run");
              continue;
            }
            report.actions[decision.action]++;
            report.reasons[decision.reason]++;
            report.actions.changed++;
            report.actions.applied++;
            const purposeKey = next.purpose ?? "none";
            report.purposes[purposeKey] = (report.purposes[purposeKey] ?? 0) + 1;
            recordTraits(report.traitsAfter, next.tag);
            addExample(report, decision.action, {
              id: row.id,
              title: row.title,
              reason: decision.reason,
            });
          } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            report.actions.errors++;
            report.purposes[row.purpose ?? "none"] =
              (report.purposes[row.purpose ?? "none"] ?? 0) + 1;
            recordTraits(report.traitsAfter, row.tag ?? []);
            report.errors.push({ id: row.id, title: row.title, error: message });
            console.error(`[写入失败] ${row.id} ${row.title}: ${message}`);
          }
        }
      }
    }

    if (opts.mode === "apply") {
      await recountTagDefUsage(prisma);
    }

    printReport(report);
    if (opts.outPath) {
      writeFileSync(opts.outPath, JSON.stringify(report, null, 2) + "\n", "utf8");
      console.log(`\nJSON 报告已写入：${opts.outPath}`);
    }
    if (opts.mode === "apply" && report.actions.errors > 0) {
      process.exitCode = 1;
    }
    return report;
  } finally {
    if (backupFd !== null) {
      closeSync(backupFd);
    }
    await prisma.$disconnect();
  }
}

type RestoreSummary = {
  restoredBlueprints: number;
  restoredProducts: number;
  restoredTagDefs: number;
  errors: number;
  skippedEdited: { id: string; reason: string }[];
};

export type RestoreRecordOutcome = "restored" | { skipped: string };

/**
 * 按备份记录还原一张蓝图。currentDoc 是预检时读到的当前文档；不加 force 时写入以它为锁，
 * 预检之后被作者改过（代码或 updatetime 变化）的落空并跳过，不会覆盖作者的新编辑。
 */
export async function restoreBlueprintRecord(
  prisma: PrismaClient,
  record: BackupBlueprintRecord,
  currentDoc: Record<string, unknown> | null,
  force: boolean
): Promise<RestoreRecordOutcome> {
  if (!currentDoc) {
    throw new Error(`蓝图不存在，无法还原：${record.id}`);
  }

  const currentCodeHash = sha256Hex(String(currentDoc.blueprint ?? ""));
  const codeDiffers =
    typeof record.code_hash === "string" && currentCodeHash !== record.code_hash;
  const timeDiffers =
    record.updatetime !== undefined &&
    JSON.stringify(currentDoc.updatetime) !== JSON.stringify(record.updatetime);

  if (!force && (codeDiffers || timeDiffers)) {
    return {
      skipped:
        codeDiffers && timeDiffers
          ? "蓝图代码与 updatetime 均已变化"
          : codeDiffers
            ? "蓝图代码已变化"
            : "updatetime 已变化",
    };
  }

  // 先还原 blueprint（不动 blueprint 代码和 updatetime，因此中途中断可安全重跑）
  const updateOp: Record<string, unknown> = {};
  if (Object.keys(record.set).length > 0) {
    updateOp.$set = record.set;
  }
  if (record.unset.length > 0) {
    const unsetMap: Record<string, string> = {};
    for (const field of record.unset) {
      unsetMap[field] = "";
    }
    updateOp.$unset = unsetMap;
  }
  if (Object.keys(updateOp).length > 0) {
    const reply = await runRawWrite(
      prisma,
      buildRestoreUpdateCommand(
        record,
        updateOp as Prisma.InputJsonObject,
        force
          ? null
          : { _id: record.raw_id, blueprint: currentDoc.blueprint, updatetime: currentDoc.updatetime }
      ),
      `update blueprint(${record.id})`,
      force ? { exactN: 1 } : undefined
    );
    if (reply.n !== 1) {
      return { skipped: "还原期间蓝图代码或 updatetime 已变化" };
    }
  }

  // 再清空并写回原 blueprint_product（携带原 _id 与 createtime，重复执行结果完全一致）
  await runRawWrite(
    prisma,
    {
      delete: "blueprint_product",
      deletes: [
        {
          q: { blueprint_id: record.raw_id as Prisma.InputJsonValue },
          limit: 0,
        },
      ],
    },
    `delete blueprint_product(${record.id})`,
    { minN: 0 }
  );

  if (record.products.length > 0) {
    await runRawWrite(
      prisma,
      {
        insert: "blueprint_product",
        documents: record.products as Prisma.InputJsonValue[],
      },
      `insert blueprint_product(${record.id})`,
      { exactN: record.products.length }
    );
  }

  return "restored";
}

export async function runRestore(
  backupPath: string,
  force: boolean,
  datasourceUrl?: string
): Promise<RestoreSummary> {
  if (!existsSync(backupPath)) {
    throw new Error(`找不到备份文件：${backupPath}`);
  }

  const prisma = createPrisma(datasourceUrl);
  let restoredBlueprints = 0;
  let restoredProducts = 0;
  let restoredTagDefs = 0;
  let errors = 0;
  const skippedEdited: { id: string; reason: string }[] = [];
  let tagDefSnapshot: BackupTagDefRecord | null = null;

  try {
    const rl = readline.createInterface({
      input: createReadStream(backupPath, { encoding: "utf8" }),
      crlfDelay: Infinity,
    });

    let lineNo = 0;
    for await (const rawLine of rl) {
      lineNo++;
      const line = rawLine.trim();
      if (!line) continue;
      let record: BackupRecord;
      try {
        record = JSON.parse(line);
      } catch (err) {
        throw new Error(`解析备份文件第 ${lineNo} 行失败：${(err as Error).message}`);
      }

      if (record.type === "tag_def_snapshot") {
        tagDefSnapshot = record;
        continue;
      }

      if (record.type !== "blueprint") continue;

      try {
        // 预检时读到的当前文档会作为还原写入的锁
        const currentDocs = await findAllRaw(
          prisma,
          "blueprint",
          { _id: record.raw_id as Prisma.InputJsonValue },
          { _id: 1, blueprint: 1, updatetime: 1 }
        );
        const outcome = await restoreBlueprintRecord(prisma, record, currentDocs[0] ?? null, force);
        if (outcome === "restored") {
          restoredBlueprints++;
          restoredProducts += record.products.length;
        } else {
          skippedEdited.push({ id: record.id, reason: outcome.skipped });
        }
      } catch (err) {
        errors++;
        const message = err instanceof Error ? err.message : String(err);
        console.error(`[还原失败] ${record.id}: ${message}`);
      }
    }

    if (tagDefSnapshot) {
      try {
        await runRawWrite(
          prisma,
          {
            delete: "tag_def",
            deletes: [{ q: {}, limit: 0 }],
          },
          "delete tag_def",
          { minN: 0 }
        );
        if (tagDefSnapshot.docs.length > 0) {
          await runRawWrite(
            prisma,
            {
              insert: "tag_def",
              documents: tagDefSnapshot.docs as Prisma.InputJsonValue[],
            },
            "insert tag_def",
            { exactN: tagDefSnapshot.docs.length }
          );
        }
        restoredTagDefs = tagDefSnapshot.docs.length;
      } catch (err) {
        errors++;
        const message = err instanceof Error ? err.message : String(err);
        console.error(`[还原失败] tag_def: ${message}`);
      }
    }

    if (skippedEdited.length > 0) {
      console.log(
        `\n以下 ${skippedEdited.length} 条蓝图在回填后被作者修改，已跳过（确认覆盖请加 --force）：`
      );
      for (const item of skippedEdited) {
        console.log(`  ${item.id} | ${item.reason}`);
      }
    }

    console.log(
      `还原完成：蓝图 ${restoredBlueprints} 条，产物行 ${restoredProducts} 条，tag_def ${restoredTagDefs} 条，跳过已编辑 ${skippedEdited.length} 条，失败 ${errors} 条`
    );
    if (errors > 0) {
      process.exitCode = 1;
    }
    return { restoredBlueprints, restoredProducts, restoredTagDefs, errors, skippedEdited };
  } finally {
    await prisma.$disconnect();
  }
}

async function main(): Promise<void> {
  const { command, flags } = parseCliArgs(process.argv.slice(2));

  if (command === "help") {
    console.log(HELP_TEXT);
    return;
  }

  if (command === "export") {
    const outPath = getStringFlag(flags, "out");
    if (!outPath) {
      throw new Error("export 必须指定 --out <blueprints.jsonl>");
    }
    await runExport(outPath);
    return;
  }

  if (command === "report") {
    const parsedPath = getStringFlag(flags, "parsed");
    if (!parsedPath) {
      throw new Error("report 必须指定 --parsed <parsed.jsonl>");
    }
    await runReportOrApply({
      mode: "report",
      parsedPath,
      exportedPath: getStringFlag(flags, "exported"),
      outPath: getStringFlag(flags, "out"),
    });
    return;
  }

  if (command === "apply") {
    const parsedPath = getStringFlag(flags, "parsed");
    const backupPath = getStringFlag(flags, "backup");
    const confirmed = flags.confirm === true;
    if (!parsedPath) {
      throw new Error("apply 必须指定 --parsed <parsed.jsonl>");
    }
    if (!backupPath) {
      throw new Error("apply 必须指定 --backup <backup.jsonl>");
    }
    if (!confirmed) {
      throw new Error("apply 必须显式传入 --confirm 才会写入数据库");
    }
    await runReportOrApply({
      mode: "apply",
      parsedPath,
      exportedPath: getStringFlag(flags, "exported"),
      backupPath,
      outPath: getStringFlag(flags, "out"),
    });
    return;
  }

  if (command === "restore") {
    const backupPath = getStringFlag(flags, "backup");
    const confirmed = flags.confirm === true;
    const force = flags.force === true;
    if (!backupPath) {
      throw new Error("restore 必须指定 --backup <backup.jsonl>");
    }
    if (!confirmed) {
      throw new Error("restore 必须显式传入 --confirm 才会还原数据库");
    }
    await runRestore(backupPath, force);
    return;
  }
}

const isMain =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
