import test from "node:test";
import assert from "node:assert/strict";
import { SKIP_WITHOUT_DB, loadApp, seeder } from "../../test/load-app.ts";
import { blueprintCodeUrl } from "./copy-code.ts";
import { parseListQuery } from "./list-query.ts";

test("蓝图列表查询（真实 MongoDB）", { skip: SKIP_WITHOUT_DB }, async (t) => {
  const app = await loadApp();
  const seed = await seeder(app);
  t.after(async () => {
    await seed.cleanup();
    await app.close();
  });
  const { queryBlueprintPage } = await app.load("services/blueprint.server.ts");
  const author = await seed.user();
  const list = async (search: string, pageSize?: number) =>
    (
      await queryBlueprintPage({
        where: { user_id: author.id },
        query: parseListQuery(search, "user"),
        pageSize,
      })
    ).list as { id: string; title: string; updatetime: string }[];

  await t.test("产量排序只看主产物、副产和没有类型的旧数据，原料和中间余量不算", async () => {
    const add = async (title: string, product: { count: number; role?: string; rate?: number }) => {
      const bp = await seed.blueprint(author.id, { title, tags_id: [1101] });
      // role、rate 不传时文档里没有这个字段，和旧数据一样
      await seed.prisma.blueprint_product.create({
        data: { blueprint_id: bp.id, item_id: 1101, ...product },
      });
    };
    await add("主产物 60", { count: 60, role: "main", rate: 60 });
    await add("中间余量 999", { count: 999, role: "surplus", rate: 999 });
    await add("旧数据 90", { count: 90 });
    await add("原料 -888", { count: -888, role: "input", rate: 888 });
    await add("副产 30", { count: 30, role: "byproduct", rate: 30 });
    const titles = (await list("tags=1101&sort=product_sort")).map((bp) => bp.title);
    assert.deepEqual(titles.slice(0, 3), ["旧数据 90", "主产物 60", "副产 30"]);
    assert.deepEqual(new Set(titles.slice(3)), new Set(["中间余量 999", "原料 -888"]));
  });

  await t.test("创建时间相同的蓝图翻页时不重复、不遗漏", async () => {
    const createtime = new Date("2020-01-01T00:00:00Z");
    const ids: string[] = [];
    for (let i = 0; i < 7; i++) {
      ids.push((await seed.blueprint(author.id, { title: "同一秒", createtime, updatetime: createtime })).id);
    }
    const expected = [...ids].sort().reverse();
    for (const sort of ["latest", "copy", "like", "collection", "title", "latest_update"]) {
      const seen: string[] = [];
      for (let page = 1; page <= 10; page++) {
        const rows = await list(`sort=${sort}&page=${page}`, 2);
        seen.push(...rows.filter((bp) => ids.includes(bp.id)).map((bp) => bp.id));
      }
      assert.deepEqual(seen, expected, sort);
    }
  });

  await t.test("列表带更新时间，换过代码后复制用的地址跟着变，不会拿到旧缓存", async () => {
    const bp = await seed.blueprint(author.id, { title: "换代码" });
    const url = async () => {
      const row = (await list(""))[0];
      return blueprintCodeUrl(row.id, row.updatetime);
    };
    const before = await url();
    assert.match(before, new RegExp(`^/open-api/blueprint/${bp.id}\\?`));
    await seed.prisma.blueprint.update({
      where: { id: bp.id },
      data: { blueprint: "BLUEPRINT:new", updatetime: new Date(Date.now() + 60_000) },
    });
    assert.notEqual(await url(), before);
  });
});
