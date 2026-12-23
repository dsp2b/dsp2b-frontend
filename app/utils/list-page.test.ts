import test from "node:test";
import assert from "node:assert/strict";
import { SKIP_WITHOUT_DB, loadApp, seeder } from "../../test/load-app.ts";

test("每页数量能被一行的张数整除，最后一行不留空位", async (t) => {
  const app = await loadApp();
  t.after(() => app.close());
  const { PAGE_SIZE } = await app.load("services/blueprint.server.ts");
  const { COLLECTION_PAGE_SIZE } = await app.load("services/collection.server.ts");
  for (const columns of [1, 2, 3, 4]) assert.equal(PAGE_SIZE % columns, 0, `蓝图一行 ${columns} 张`);
  for (const columns of [1, 2, 3]) assert.equal(COLLECTION_PAGE_SIZE % columns, 0, `蓝图集一行 ${columns} 张`);
});

test("蓝图和蓝图集列表的封面用缩略图，不下载原图（真实 MongoDB）", { skip: SKIP_WITHOUT_DB }, async (t) => {
  const app = await loadApp();
  const seed = await seeder(app);
  t.after(async () => {
    await seed.cleanup();
    await app.close();
  });
  const author = await seed.user();
  const pic = "images/blueprint/0b0f3c3e-6f0e-4d3e-9f2e-3f1b6f0f8a11.png";
  const bp = await seed.blueprint(author.id, { pic_list: [pic] });
  const col = await seed.collection(author.id, [bp.id], { public: 1 });
  const expected = { kind: "image", url: `/api/v1/image/thumbnail/480/320/${pic}`, source: "upload" };
  const { queryBlueprintPage } = await app.load("services/blueprint.server.ts");
  const { parseListQuery } = await app.load("utils/list-query.ts");
  const page = await queryBlueprintPage({
    where: { user_id: author.id },
    query: parseListQuery(new URLSearchParams(), "user"),
  });
  assert.deepEqual(page.list[0].cover_sources[0], expected);

  const { collectionList } = await app.load("services/collection.server.ts");
  const collections = await collectionList(
    new Request(`http://site.test/zh-CN/collection?keyword=${col.title}`)
  );
  assert.deepEqual(collections.list[0].covers[0].sources[0], expected);
});
