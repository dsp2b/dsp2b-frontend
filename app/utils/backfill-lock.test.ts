import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Prisma, PrismaClient } from "@prisma/client";
import {
  decide,
  type BackfillBlueprintRow,
  type BackfillNextState,
  type BackfillParsedEntry,
} from "./backfill-decision.ts";
import {
  buildBackfillUpdateCommand,
  buildBackfillLockFilter,
  buildRestoreUpdateCommand,
} from "./backfill-lock.ts";

// 线上 blueprint.updatetime 有 BSON Date 和 Timestamp 两种存法。Prisma 把两者都读成 DateTime，
// 再写回查询条件时一律变成 Timestamp{t, i:0}：Date 存法和带自增序号的 Timestamp 永远匹配不上。
// 所以回填和还原的乐观锁必须拿原始文档里的扩展 JSON（$date / $timestamp）原样比较。
const DB_URL = process.env.DSP2B_TEST_DATABASE_URL;

const CODE = "DSP-TEST-BLUEPRINT-CODE";
const ID = { $oid: "65f000000000000000000001" };
// Timestamp 取非零自增序号：这是线上最老的写法，也是 Prisma 等值条件最容易漏掉的情况
const UPTIMES = {
  date: { $date: "2024-03-04T05:06:07.008Z" },
  timestamp: { $timestamp: { t: 1709521567, i: 7 } },
} as const;
const NEXT: BackfillNextState = {
  purpose: "production",
  area_width: 20,
  area_height: 30,
  area_count: 1,
  tag: ["yita_yiwu"],
  tags_id: [1101],
  buildings: "[]",
  stack: null,
  edited: false,
  products: [],
};

function commandParts(cmd: Prisma.InputJsonObject): {
  q: Record<string, unknown>;
  u: Record<string, unknown>;
} {
  const updates = cmd.updates as { q: Record<string, unknown>; u: Record<string, unknown> }[];
  assert.equal(cmd.update, "blueprint");
  assert.equal(updates.length, 1);
  return updates[0];
}

test("buildBackfillUpdateCommand：锁条件原样带入快照里的 updatetime（$date / $timestamp 不改写），$set 不含 updatetime", () => {
  for (const updatetime of Object.values(UPTIMES)) {
    const { q, u } = commandParts(
      buildBackfillUpdateCommand({ _id: ID, blueprint: CODE, updatetime }, NEXT)
    );
    assert.deepEqual(q, { _id: ID, blueprint: CODE, updatetime });
    assert.deepEqual(u, {
      $set: {
        purpose: "production",
        area_width: 20,
        area_height: 30,
        area_count: 1,
        tag: ["yita_yiwu"],
        tags_id: [1101],
        buildings: "[]",
        stack: null,
        edited: false,
      },
    });
    assert.ok(!Object.hasOwn(u.$set, "updatetime"), "回填不能改 updatetime");
  }
});

test("buildBackfillLockFilter：快照里缺失的字段按 null 匹配，不会因 undefined 被序列化丢掉而放宽条件", () => {
  assert.deepEqual(buildBackfillLockFilter({ _id: ID, blueprint: undefined, updatetime: undefined }), {
    _id: ID,
    blueprint: null,
    updatetime: null,
  });
});

test("buildRestoreUpdateCommand：默认按预检读到的代码和 updatetime 加锁，--force 只按 _id；写入内容原样透传", () => {
  const record = { raw_id: ID };
  const updateOp: Prisma.InputJsonObject = { $set: { purpose: "mall" }, $unset: { stack: "" } };

  const locked = commandParts(
    buildRestoreUpdateCommand(record, updateOp, { _id: ID, blueprint: CODE, updatetime: UPTIMES.date })
  );
  assert.deepEqual(locked.q, { _id: ID, blueprint: CODE, updatetime: UPTIMES.date });
  assert.deepEqual(locked.u, updateOp);

  const forced = commandParts(buildRestoreUpdateCommand(record, updateOp, null));
  assert.deepEqual(forced.q, { _id: ID });
  assert.deepEqual(forced.u, updateOp);
});

// ---------------------------------------------------------------------------
// 以下需要真实 MongoDB；只在设置 DSP2B_TEST_DATABASE_URL 时运行，绝不退回 DATABASE_URL
// ---------------------------------------------------------------------------

const STORED_BUILDINGS = JSON.stringify([
  { item_id: 2104, name: "星际物流运输站", count: 1 },
  { item_id: 2315, name: "位面熔炉", count: 20 },
]);
const STORED_PRODUCTS = [
  { item_id: 1101, count: 1200 },
  { item_id: 1102, count: 5 },
  { item_id: 1001, count: -1200 },
];
// 与 backfill-decision.test.ts 的样例相同：旧规则产物，decide() 判定为 replace 且有变化
const PARSED: NonNullable<BackfillParsedEntry["parsed"]> = {
  blueprint: { ShortDesc: "单塔铁块", Desc: "" },
  buildings: [
    { item_id: 2104, name: "星际物流运输站", count: 1 },
    { item_id: 2315, name: "位面熔炉", count: 20, recipe_ids: [1] },
  ],
  products: STORED_PRODUCTS,
  items: [
    { item_id: 1101, name: "铁块", can_build: false, role: "main", rate: 1200.4 },
    { item_id: 1102, name: "磁铁", can_build: false, role: "surplus", rate: 5.2 },
    { item_id: 1001, name: "铁矿", can_build: false, role: "input", rate: -1200.4 },
  ],
  area: { width: 20, height: 30, count: 1 },
  stack: { per_item: { 2315: 1 } },
};

type RawDoc = Record<string, unknown> & { _id: { $oid: string } };
type BackupBlueprintRecord = import("../../scripts/backfill-blueprint.ts").BackupBlueprintRecord;

const rawId = (): { $oid: string } => ({ $oid: randomBytes(12).toString("hex") });

function decisionRow(id: string, title: string): BackfillBlueprintRow {
  return {
    id,
    title,
    description: "",
    tags_id: [1101, 1102],
    tag: [],
    buildings: STORED_BUILDINGS,
    stack: null,
    purpose: null,
    area_width: null,
    area_height: null,
    area_count: null,
    edited: null,
    products: STORED_PRODUCTS,
  };
}

function blueprintDoc(id: { $oid: string }, marker: string, updatetime: unknown): RawDoc {
  return {
    _id: id,
    user_id: rawId(),
    title: marker,
    description: "",
    tags_id: [1101, 1102],
    tag: [],
    pic_list: [],
    blueprint: CODE,
    game_version: "0.10",
    buildings: STORED_BUILDINGS,
    copy_count: 0,
    original: 2,
    status: 1,
    createtime: { $date: "2024-01-01T00:00:00Z" },
    updatetime,
  };
}

// 扩展 JSON 的类型标记：Date → "$date"，Timestamp → "$timestamp"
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

async function insertBlueprints(prisma: PrismaClient, docs: RawDoc[]): Promise<void> {
  await prisma.$runCommandRaw({
    insert: "blueprint",
    documents: docs as unknown as Prisma.InputJsonValue[],
  });
  await prisma.$runCommandRaw({
    insert: "blueprint_product",
    documents: docs.flatMap((doc) =>
      STORED_PRODUCTS.map((p) => ({
        _id: rawId(),
        blueprint_id: doc._id,
        item_id: p.item_id,
        count: p.count,
        createtime: { $date: "2024-01-01T00:00:00Z" },
      }))
    ),
  });
}

function productIds(docs: RawDoc[]): string[] {
  return docs.map((p) => p._id.$oid).sort();
}

test(
  "回填与还原（真实 MongoDB）：Date / Timestamp 两种 updatetime 都能写入和还原，更新时间的值与 BSON 类型不变",
  { skip: !DB_URL && "未设置 DSP2B_TEST_DATABASE_URL" },
  async (t) => {
    const { PrismaClient } = await import("@prisma/client");
    const script = await import("../../scripts/backfill-blueprint.ts");
    const prisma = new PrismaClient({ datasourceUrl: DB_URL });
    const marker = `__backfill_lock_test__${randomBytes(6).toString("hex")}`;
    const insertedIds: { $oid: string }[] = [];
    const dir = mkdtempSync(path.join(tmpdir(), "backfill-lock-"));

    t.after(async () => {
      await prisma.$runCommandRaw({
        delete: "blueprint",
        deletes: [{ q: { title: marker }, limit: 0 }],
      });
      await prisma.$runCommandRaw({
        delete: "blueprint_product",
        deletes: [{ q: { blueprint_id: { $in: insertedIds } }, limit: 0 }],
      });
      await prisma.$disconnect();
      rmSync(dir, { recursive: true, force: true });
    });

    const targets = [
      { name: "Date 存法", id: rawId(), updatetime: UPTIMES.date, kind: "$date" },
      { name: "Timestamp 存法", id: rawId(), updatetime: UPTIMES.timestamp, kind: "$timestamp" },
    ];
    for (const target of targets) insertedIds.push(target.id);
    await insertBlueprints(prisma, targets.map((tg) => blueprintDoc(tg.id, marker, tg.updatetime)));

    const before = new Map(
      (await findRaw(prisma, "blueprint", { title: marker })).map((d) => [d._id.$oid, d])
    );
    const beforeProducts = new Map<string, string[]>();
    for (const target of targets) {
      beforeProducts.set(
        target.id.$oid,
        productIds(await findRaw(prisma, "blueprint_product", { blueprint_id: target.id }))
      );
    }
    assert.equal(before.size, targets.length, "测试数据没插全");

    const parsedPath = path.join(dir, "parsed.jsonl");
    const backupPath = path.join(dir, "backup.jsonl");
    writeFileSync(
      parsedPath,
      targets
        .map((tg) => JSON.stringify({ id: tg.id.$oid, code_hash: script.sha256Hex(CODE), parsed: PARSED }))
        .join("\n") +
        "\n"
    );

    await t.test("apply：两种存法都写入，更新时间的值和 BSON 类型不变", async () => {
      const report = await script.runReportOrApply({
        mode: "apply",
        parsedPath,
        backupPath,
        datasourceUrl: DB_URL,
      });
      assert.equal(report.actions.errors, 0, JSON.stringify(report.errors));
      assert.equal(report.actions.applied, targets.length, "Date 与 Timestamp 两种存法都应写入");
      assert.equal(report.reasons.changed_during_run, 0, "没被作者改过的蓝图不应记为 changed_during_run");

      for (const { name, id, kind } of targets) {
        const after = (await findRaw(prisma, "blueprint", { _id: id }))[0];
        assert.equal(after.purpose, "production", `${name}：回填结果没写入`);
        assert.equal(after.edited, false, `${name}：回填结果没写入`);
        assert.deepEqual(after.updatetime, before.get(id.$oid)!.updatetime, `${name}：更新时间的值变了`);
        assert.equal(bsonKind(after.updatetime), kind, `${name}：更新时间的 BSON 类型变了`);
        const products = await findRaw(prisma, "blueprint_product", { blueprint_id: id });
        assert.equal(products.length, STORED_PRODUCTS.length, `${name}：产物行数量不对`);
        assert.ok(products.every((p) => typeof p.role === "string"), `${name}：产物行没带 role`);
      }
    });

    await t.test("restore：两种存法都还原，更新时间的值和 BSON 类型不变", async () => {
      const summary = await script.runRestore(backupPath, false, DB_URL);
      assert.equal(summary.errors, 0);
      assert.equal(summary.restoredBlueprints, targets.length, "Date 与 Timestamp 两种存法都应还原");
      assert.deepEqual(summary.skippedEdited, [], "没被作者改过的蓝图不应跳过");

      for (const { name, id, kind } of targets) {
        const after = (await findRaw(prisma, "blueprint", { _id: id }))[0];
        assert.ok(!Object.hasOwn(after, "purpose"), `${name}：原本缺失的 purpose 应被 $unset 还原`);
        assert.deepEqual(after.updatetime, before.get(id.$oid)!.updatetime, `${name}：更新时间的值变了`);
        assert.equal(bsonKind(after.updatetime), kind, `${name}：更新时间的 BSON 类型变了`);
        const products = await findRaw(prisma, "blueprint_product", { blueprint_id: id });
        assert.deepEqual(productIds(products), beforeProducts.get(id.$oid), `${name}：产物行没按原 _id 还原`);
        assert.ok(products.every((p) => !Object.hasOwn(p, "role")), `${name}：还原后产物行不应带 role`);
      }
    });

    await t.test("apply：读取快照后被作者保存过的蓝图不写（两种存法）", async () => {
      const edited = [
        { name: "Date 存法", id: rawId(), updatetime: UPTIMES.date },
        { name: "Timestamp 存法", id: rawId(), updatetime: { $timestamp: { t: 1641087845, i: 3 } } },
      ];
      for (const e of edited) insertedIds.push(e.id);
      await insertBlueprints(prisma, edited.map((e) => blueprintDoc(e.id, marker, e.updatetime)));

      for (const { name, id } of edited) {
        // 回填读到的快照
        const snapshot = (await findRaw(prisma, "blueprint", { _id: id }))[0];
        // 作者在回填读完之后保存：和网站一样经 Prisma 写入 updatetime 与用途
        await prisma.blueprint.update({
          where: { id: id.$oid },
          data: { updatetime: new Date("2025-06-07T08:09:10.011Z"), purpose: "mall", edited: true },
        });
        const afterEdit = (await findRaw(prisma, "blueprint", { _id: id }))[0];
        assert.notDeepEqual(afterEdit.updatetime, snapshot.updatetime, `${name}：模拟的作者保存应改变 updatetime`);

        const next = decide(decisionRow(id.$oid, marker), { id: id.$oid, parsed: PARSED }).next!;
        const outcome = await script.applyBlueprintWithRetry(
          prisma,
          { id: id.$oid },
          { _id: snapshot._id, blueprint: CODE, updatetime: snapshot.updatetime },
          next
        );
        assert.equal(outcome, "changed_during_run", `${name}：读取后被作者改过的蓝图不应写入`);

        const after = (await findRaw(prisma, "blueprint", { _id: id }))[0];
        assert.equal(after.purpose, "mall", `${name}：作者的用途被覆盖了`);
        assert.equal(after.edited, true, `${name}：作者的 edited 被覆盖了`);
        assert.deepEqual(after.updatetime, afterEdit.updatetime, `${name}：更新时间不应被回填改动`);
        const products = await findRaw(prisma, "blueprint_product", { blueprint_id: id });
        assert.equal(products.length, STORED_PRODUCTS.length, `${name}：产物行不应被回填改写`);
        assert.ok(products.every((p) => !Object.hasOwn(p, "role")), `${name}：产物行不应被回填改写`);
      }
    });

    await t.test("restore：预检之后被作者改过的蓝图不还原，--force 才覆盖；预检发现的改过一律跳过", async () => {
      const record = readFileSync(backupPath, "utf8")
        .split("\n")
        .filter(Boolean)
        .map((line) => JSON.parse(line) as BackupBlueprintRecord)
        .find((r) => r.id === targets[0].id.$oid)!;

      // 预检时读到的状态（刚还原过、updatetime 未变）
      const currentDoc = (await findRaw(prisma, "blueprint", { _id: targets[0].id }))[0];
      // 作者在预检之后、写入之前保存
      await prisma.blueprint.update({
        where: { id: targets[0].id.$oid },
        data: { updatetime: new Date("2025-07-08T09:10:11.012Z"), purpose: "mall" },
      });
      const afterEdit = (await findRaw(prisma, "blueprint", { _id: targets[0].id }))[0];

      const blocked = await script.restoreBlueprintRecord(prisma, record, currentDoc, false);
      assert.notEqual(blocked, "restored", "预检之后被作者改过的蓝图不应还原");
      let after = (await findRaw(prisma, "blueprint", { _id: targets[0].id }))[0];
      assert.equal(after.purpose, "mall", "作者的用途被还原覆盖了");
      assert.deepEqual(after.updatetime, afterEdit.updatetime, "更新时间不应被还原改动");

      // 预检时就已经发现改过：直接跳过并给出原因
      const fresh = (await findRaw(prisma, "blueprint", { _id: targets[0].id }))[0];
      assert.deepEqual(await script.restoreBlueprintRecord(prisma, record, fresh, false), {
        skipped: "updatetime 已变化",
      });

      const forced = await script.restoreBlueprintRecord(prisma, record, currentDoc, true);
      assert.equal(forced, "restored", "--force 应覆盖");
      after = (await findRaw(prisma, "blueprint", { _id: targets[0].id }))[0];
      assert.ok(!Object.hasOwn(after, "purpose"), "--force 后应还原为原本缺失的 purpose");
      assert.deepEqual(after.updatetime, afterEdit.updatetime, "--force 也不改更新时间");
      assert.equal(bsonKind(after.updatetime), "$timestamp");
      const products = await findRaw(prisma, "blueprint_product", { blueprint_id: targets[0].id });
      assert.deepEqual(productIds(products), beforeProducts.get(targets[0].id.$oid), "--force 后产物行按原 _id 还原");
    });
  }
);
