import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { SKIP_WITHOUT_DB, loadApp, seeder, type App } from "../../test/load-app.ts";

async function setup(t: test.TestContext) {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), "dsp2b-dl-"));
  const old = process.env.STORAGE_ROOT;
  process.env.STORAGE_ROOT = root;
  const app = await loadApp();
  t.after(async () => {
    if (old === undefined) delete process.env.STORAGE_ROOT;
    else process.env.STORAGE_ROOT = old;
    await app.close();
    await fsp.rm(root, { recursive: true, force: true });
  });
  const write = async (key: string, data: string) => {
    const file = path.join(root, "dsp2b", key);
    await fsp.mkdir(path.dirname(file), { recursive: true });
    await fsp.writeFile(file, data);
    return file;
  };
  return { app, write };
}

async function getter(app: App) {
  const { loader } = await app.load("routes/dsp2b.$.tsx");
  return (key: string, init: RequestInit = {}): Promise<Response> =>
    loader({
      params: { "*": key },
      request: new Request(`http://site.test/dsp2b/${encodeURI(key)}`, init),
    });
}

test("蓝图集下载包每次都要重新验证，重新打包后拿到新内容；其他文件仍长期缓存", async (t) => {
  const { app, write } = await setup(t);
  const get = await getter(app);
  const zip = "blueprint/collection/65a000000000000000000001/我的 集#1.zip";
  const file = await write(zip, "v1");

  const first = await get(zip);
  assert.equal(first.status, 200);
  assert.equal(first.headers.get("cache-control"), "no-cache");
  const etag = first.headers.get("etag");
  assert.ok(etag);
  assert.equal(await first.text(), "v1");

  const same = await get(zip, { headers: { "If-None-Match": etag } });
  assert.equal(same.status, 304);
  assert.equal(same.headers.get("cache-control"), "no-cache");
  // CDN 可能把 ETag 改成弱校验
  assert.equal((await get(zip, { headers: { "If-None-Match": `W/${etag}` } })).status, 304);

  await fsp.writeFile(file, "v2");
  await fsp.utimes(file, new Date(), new Date(Date.now() + 5000));
  const next = await get(zip, { headers: { "If-None-Match": etag } });
  assert.equal(next.status, 200);
  assert.equal(await next.text(), "v2");

  await write("images/blueprint/a.png", "png");
  const image = await get("images/blueprint/a.png");
  assert.equal(image.headers.get("cache-control"), "public, max-age=31536000, immutable");
  await image.body?.cancel();
});

test("HEAD 请求返回完整的头但不打开文件", async (t) => {
  const { app, write } = await setup(t);
  const get = await getter(app);
  await write("images/blueprint/b.png", "12345");
  const opened: string[] = [];
  const original = fs.createReadStream;
  fs.createReadStream = ((...args: Parameters<typeof original>) => {
    opened.push(String(args[0]));
    return original(...args);
  }) as typeof original;
  t.after(() => {
    fs.createReadStream = original;
  });

  const head = await get("images/blueprint/b.png", { method: "HEAD" });
  assert.equal(head.status, 200);
  assert.equal(head.headers.get("content-length"), "5");
  assert.equal(head.headers.get("content-type"), "image/png");
  assert.ok(head.headers.get("etag"));
  assert.equal(head.body, null);
  assert.deepEqual(opened, []);

  // 确认上面的计数方式有效：GET 会打开文件
  assert.equal(await (await get("images/blueprint/b.png")).text(), "12345");
  assert.equal(opened.length, 1);
});

test("蓝图集页给出的下载地址带版本参数，重新打包后地址变化", { skip: SKIP_WITHOUT_DB }, async (t) => {
  const { app, write } = await setup(t);
  const seed = await seeder(app);
  t.after(() => seed.cleanup());
  const { loader } = await app.load("routes/$lng.collection_.$id.tsx");
  const owner = await seed.user();
  const col = await seed.collection(owner.id);
  const key = `blueprint/collection/${col.id}/我的 集#1.zip`;
  const downloadFile = async (): Promise<string> => {
    const resp: Response = await loader({
      params: { lng: "zh-CN", id: col.id },
      request: new Request(`http://site.test/zh-CN/collection/${col.id}`),
    });
    return (await resp.json()).collection.download_file;
  };

  assert.equal(await downloadFile(), "", "还没打包过");
  await seed.prisma.collection.update({ where: { id: col.id }, data: { download_file: key } });
  assert.equal(await downloadFile(), "", "文件不在，仍显示正在打包");

  const file = await write(key, "v1");
  const first = new URL(await downloadFile(), "http://site.test");
  assert.equal(decodeURIComponent(first.pathname), `/dsp2b/${key}`);
  assert.ok(first.searchParams.get("v"));
  await fsp.utimes(file, new Date(), new Date(Date.now() + 5000));
  const second = new URL(await downloadFile(), "http://site.test");
  assert.equal(second.pathname, first.pathname);
  assert.notEqual(second.searchParams.get("v"), first.searchParams.get("v"));
});
