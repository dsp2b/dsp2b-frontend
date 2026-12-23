import test from "node:test";
import assert from "node:assert/strict";
import { SKIP_WITHOUT_DB, loadApp, ok, post, seeder, stubRpc } from "../../test/load-app.ts";

test("保存与复制计数接口（真实 MongoDB）", { skip: SKIP_WITHOUT_DB }, async (t) => {
  const app = await loadApp();
  const seed = await seeder(app);
  const rpc = stubRpc((call) => {
    if (call.path === "/blueprint/parse") {
      return ok({ blueprint: { GameVersion: "0.10" }, buildings: [], items: [] });
    }
    if (call.path.endsWith("/replace")) return ok({ blueprint: "BLUEPRINT:replaced" });
    return ok();
  });
  t.after(async () => {
    rpc.restore();
    await seed.cleanup();
    await app.close();
  });
  const collections = await app.load("routes/web-api.collection.ts");
  const collection = await app.load("routes/web-api.collection.$id.ts");
  const blueprints = await app.load("routes/web-api.blueprint.ts");
  const blueprint = await app.load("routes/web-api.blueprint.$id.ts");
  const read = async (resp: Response) => ({ status: resp.status, body: await resp.json() });
  const author = await seed.user();
  const other = await seed.user();
  const as = (who: { cookie: string }) => ({ Cookie: who.cookie });

  await t.test("新建和修改蓝图集返回 JSON；别人不能改", async () => {
    const title = `新集${seed.mark}`;
    const made = await read(
      await collections.action({ request: post("/web-api/collection", { title, public: 2 }, as(author)), params: {} })
    );
    assert.equal(made.body.code, 0, JSON.stringify(made));
    const id = made.body.data;
    const put = (who: { cookie: string }, body: object) =>
      collection.action({ request: post(`/web-api/collection/${id}`, body, as(who), "PUT"), params: { id } }).then(read);
    assert.equal((await put(author, { title: `${title}2` })).body.data, id);
    const row = await seed.prisma.collection.findUniqueOrThrow({ where: { id } });
    assert.equal(row.title, `${title}2`);
    assert.equal(row.public, 2, "只改标题不会变公开");
    assert.equal((await put(other, { title: "x别人改" })).status, 404);
    assert.equal((await put(author, { title: "短" })).body.code, 3001);
    const anonymous = await read(
      await collections.action({ request: post("/web-api/collection", { title: "未登录" }), params: {} })
    );
    assert.equal(anonymous.body.code, 1014);
  });

  await t.test("已删除（status 不为 1）的蓝图和蓝图集不能再保存、点赞或复制", async () => {
    const bp = await seed.blueprint(author.id, { status: 2 });
    const col = await seed.collection(author.id, [], { status: 2 });
    const run = async (mod: any, path: string, id: string, body: object, method = "POST") =>
      (await mod.action({ request: post(path, body, as(author), method), params: { id } })).status;
    const bpPath = `/web-api/blueprint/${bp.id}`;
    const colPath = `/web-api/collection/${col.id}`;
    const saved = { title: "标题", description: "", code: "BLUEPRINT:old", pics: [], collections: [] };
    assert.equal(await run(blueprint, bpPath, bp.id, saved, "PUT"), 404);
    assert.equal(await run(blueprint, bpPath, bp.id, { action: "copy" }), 404);
    assert.equal(await run(blueprint, bpPath, bp.id, {}, "DELETE"), 404);
    assert.equal(await run(collection, colPath, col.id, { title: "新标题" }, "PUT"), 404);
    assert.equal(await run(collection, colPath, col.id, { action: "like", like: true }), 404);
    assert.equal(await run(collection, colPath, col.id, {}, "DELETE"), 404);
    const loaded: Response = await blueprint.loader({
      request: new Request(`http://site.test${bpPath}?action=copy`),
      params: { id: bp.id },
    });
    assert.equal(loaded.status, 404);

    // 详情页、代码接口、编辑页和范围查询同样按不存在处理
    const page = async (file: string, path: string, id: string) => {
      const { loader } = await app.load(file);
      try {
        const resp: Response = await loader({
          request: new Request(`http://site.test${path}`, { headers: as(author) }),
          params: { lng: "zh-CN", id },
          url: new URL(path, "http://site.test"),
        });
        return resp.status;
      } catch (thrown) {
        return (thrown as Response).status;
      }
    };
    assert.equal(await page("routes/$lng.blueprint.$id.tsx", `/zh-CN/blueprint/${bp.id}`, bp.id), 404);
    assert.equal(await page("routes/open-api.blueprint.$id.ts", `/open-api/blueprint/${bp.id}`, bp.id), 404);
    assert.equal(await page("routes/$lng.create.blueprint.$(id).tsx", `/zh-CN/create/blueprint/${bp.id}`, bp.id), 404);
    assert.equal(await page("routes/$lng.collection_.$id.tsx", `/zh-CN/collection/${col.id}`, col.id), 404);
    assert.equal(await page("routes/$lng.create.collection.$(id).tsx", `/zh-CN/create/collection/${col.id}`, col.id), 404);
  });

  await t.test("发布和更新蓝图返回 JSON；别人不能改", async () => {
    const input = { title: "标题", description: "", code: "BLUEPRINT:new", pics: [], noLayout: true, collections: [] };
    const made = await read(
      await blueprints.action({ request: post("/web-api/blueprint?action=save", input, as(author)), params: {} })
    );
    assert.equal(made.body.ok, true, JSON.stringify(made));
    const id = made.body.id;
    const put = (who: { cookie: string }, body: object) =>
      blueprint.action({ request: post(`/web-api/blueprint/${id}`, body, as(who), "PUT"), params: { id } }).then(read);
    assert.equal((await put(author, { ...input, title: "改过" })).body.ok, true);
    assert.equal((await seed.prisma.blueprint.findUniqueOrThrow({ where: { id } })).title, "改过");
    assert.equal((await put(other, input)).status, 404);
    assert.ok((await put(author, { ...input, title: "" })).body.fieldErrors.title);
  });

  await t.test("替换只生成代码不计数，前端复制成功后上报 copy 才加一次", async () => {
    const bp = await seed.blueprint(author.id);
    const send = (body: object) =>
      blueprint.action({ request: post(`/web-api/blueprint/${bp.id}`, body), params: { id: bp.id } }).then(read);
    const count = async () =>
      (await seed.prisma.blueprint.findUniqueOrThrow({ where: { id: bp.id } })).copy_count;
    const item = (id: number) => ({ id, item_id: id, name: "", icon_path: "" });
    const replaced = await send({ action: "replace", building: [{ source: item(2001), target: item(2002) }], recipe: [] });
    assert.equal(replaced.body.data.blueprint, "BLUEPRINT:replaced");
    assert.equal(await count(), 0);
    assert.equal((await send({ action: "copy" })).body.code, 0);
    assert.equal(await count(), 1);
  });
});
