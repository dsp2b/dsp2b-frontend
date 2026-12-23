import test from "node:test";
import assert from "node:assert/strict";
import { SKIP_WITHOUT_DB, loadApp, ok, post, seeder, stubRpc } from "../../test/load-app.ts";

test("蓝图集重新打包的通知（真实 MongoDB）", { skip: SKIP_WITHOUT_DB }, async (t) => {
  const app = await loadApp();
  const seed = await seeder(app);
  const parsed = { blueprint: { GameVersion: "0.10" }, buildings: [], items: [] };
  const rpc = stubRpc((call) => (call.path === "/blueprint/parse" ? ok(parsed) : ok()));
  t.after(async () => {
    rpc.restore();
    await seed.cleanup();
    await app.close();
  });
  const { saveBlueprint } = await app.load("services/blueprint-save.server.ts");
  const collectionApi = await app.load("routes/web-api.collection.$id.ts");
  const author = await seed.user();
  const fan = await seed.user();

  const save = async (bp: { id: string }, collections: string[], change: object) => {
    const row = await seed.prisma.blueprint.findUniqueOrThrow({ where: { id: bp.id } });
    rpc.calls.length = 0;
    const result = await saveBlueprint({
      request: new Request("http://site.test/zh-CN/create/blueprint"),
      user: { id: author.id },
      id: bp.id,
      input: {
        title: row.title,
        description: row.description,
        code: row.blueprint,
        pics: [],
        noLayout: true,
        collections,
        ...change,
      },
    });
    assert.equal(result.ok, true, JSON.stringify(result));
    return rpc.notified();
  };

  await t.test("改标题、说明或代码时，通知所有包含它的蓝图集，包括别人的", async () => {
    const bp = await seed.blueprint(author.id);
    const mine = await seed.collection(author.id, [bp.id]);
    const theirs = await seed.collection(fan.id, [bp.id]);
    const both = [mine.id, theirs.id].sort();
    assert.deepEqual(await save(bp, [mine.id], { title: "新标题" }), both);
    assert.deepEqual(await save(bp, [mine.id], { description: "新说明" }), both);
    assert.deepEqual(await save(bp, [mine.id], { code: "BLUEPRINT:new" }), both);
  });

  await t.test("下载包内容没变时不通知；移入移出的蓝图集只各通知一次", async () => {
    const bp = await seed.blueprint(author.id);
    const from = await seed.collection(author.id, [bp.id]);
    const to = await seed.collection(author.id);
    const theirs = await seed.collection(fan.id, [bp.id]);
    assert.deepEqual(await save(bp, [from.id], {}), []);
    assert.deepEqual(await save(bp, [to.id], {}), [from.id, to.id].sort());
    assert.deepEqual(
      await save(bp, [from.id], { title: "又改了" }),
      [from.id, to.id, theirs.id].sort()
    );
  });

  await t.test("删蓝图集并删除其中的蓝图时，通知这些蓝图所在的其他蓝图集", async () => {
    const kept = await seed.blueprint(fan.id);
    const gone = await seed.blueprint(author.id);
    const parent = await seed.collection(author.id);
    const target = await seed.collection(author.id, [gone.id, kept.id], { parent_id: parent.id });
    const theirs = await seed.collection(fan.id, [gone.id]);
    // 只收藏了没被删的蓝图，不用重新打包
    await seed.collection(fan.id, [kept.id]);
    rpc.calls.length = 0;
    const resp: Response = await collectionApi.action({
      request: post(`/web-api/collection/${target.id}?delete_blueprint=true`, "", { Cookie: author.cookie }, "DELETE"),
      params: { id: target.id },
    });
    assert.equal(resp.status, 200);
    assert.equal(await seed.prisma.blueprint.count({ where: { id: gone.id } }), 0);
    assert.equal(await seed.prisma.blueprint.count({ where: { id: kept.id } }), 1);
    assert.deepEqual(rpc.notified(), [parent.id, theirs.id].sort());
  });
});
