import test from "node:test";
import assert from "node:assert/strict";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { SKIP_WITHOUT_DB, loadApp, ok, seeder, stubRpc } from "../../test/load-app.ts";
import { hashBlueprintCode } from "./cover-queue.ts";
import { layoutKey, putObject, statObject } from "./storage.server.ts";

test("发布和编辑时要不要生成布局图（真实 MongoDB）", { skip: SKIP_WITHOUT_DB }, async (t) => {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), "dsp2b-cover-publish-"));
  process.env.STORAGE_ROOT = root;
  delete process.env.COVER_JOBS_DIR;
  const app = await loadApp();
  const seed = await seeder(app);
  const parsed = { blueprint: { GameVersion: "0.10" }, buildings: [], items: [] };
  const rpc = stubRpc((call) => (call.path === "/blueprint/parse" ? ok(parsed) : ok()));
  t.after(async () => {
    rpc.restore();
    await seed.cleanup();
    await app.close();
    await fsp.rm(root, { recursive: true, force: true });
  });
  const { saveBlueprint } = await app.load("services/blueprint-save.server.ts");
  const author = await seed.user();
  const PIC = "images/blueprint/0b0f3c3e-6f0e-4d3e-9f2e-3f1b6f0f8a11.png";

  const save = async (id: string | null, input: object) => {
    const result = await saveBlueprint({
      request: new Request("http://site.test/zh-CN/create/blueprint"),
      user: { id: author.id },
      id,
      input: { title: "蓝图", description: "", code: "BLUEPRINT:v1", pics: [], collections: [], ...input },
    });
    assert.equal(result.ok, true, JSON.stringify(result));
    return result as { id: string; enqueued: boolean };
  };
  const jobFile = (id: string) => path.join(root, "cover-jobs/pending", `${id}.json`);
  const takeJob = async (id: string) => {
    const raw = await fsp.readFile(jobFile(id), "utf8").catch(() => null);
    await fsp.rm(jobFile(id), { force: true });
    return raw && (JSON.parse(raw) as { codeHash: string; owner?: string });
  };
  const layout = (id: string) => statObject(layoutKey(id), root);

  await t.test("没有上传图：发布时排队，任务记下发布者", async () => {
    const { id, enqueued } = await save(null, {});
    assert.equal(enqueued, true);
    assert.deepEqual(
      { ...(await takeJob(id) as object), createdAt: 0, updatedAt: 0, nextAttemptAt: 0 },
      { id, codeHash: hashBlueprintCode("BLUEPRINT:v1"), attempts: 0, owner: author.id, createdAt: 0, updatedAt: 0, nextAttemptAt: 0 }
    );
  });

  await t.test("有上传图或停用布局图：不排队", async () => {
    for (const input of [{ pics: [PIC] }, { noLayout: true }]) {
      const { id, enqueued } = await save(null, input);
      assert.equal(enqueued, false);
      assert.equal(await takeJob(id), null);
    }
  });

  await t.test("删光上传图：没有布局图就补画，已有的直接用", async () => {
    const { id } = await save(null, { pics: [PIC] });
    assert.equal((await save(id, {})).enqueued, true);
    assert.ok(await takeJob(id));
    await putObject(layoutKey(id), Buffer.from("img"), root);
    assert.equal((await save(id, { title: "改标题" })).enqueued, false);
    assert.ok(await layout(id));
  });

  await t.test("改了代码：旧布局图立刻作废，有上传图时也一样，免得以后露出旧图", async () => {
    const { id } = await save(null, {});
    await putObject(layoutKey(id), Buffer.from("img"), root);
    assert.equal((await save(id, { code: "BLUEPRINT:v2", pics: [PIC] })).enqueued, false);
    assert.equal(await layout(id), null);
    assert.equal(await takeJob(id), null, "原来排着的任务也取消");

    await putObject(layoutKey(id), Buffer.from("img"), root);
    assert.equal((await save(id, { code: "BLUEPRINT:v3" })).enqueued, true);
    assert.equal(await layout(id), null);
    assert.equal(((await takeJob(id)) as { codeHash: string }).codeHash, hashBlueprintCode("BLUEPRINT:v3"));
  });
});
