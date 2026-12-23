import test from "node:test";
import assert from "node:assert/strict";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { coverSources, isLayoutTooSparse } from "./cover.ts";
import {
  formatLayoutUrl,
  layoutKey,
  layoutUrl,
  layoutUrls,
  putObject,
  removeObject,
  statObject,
} from "./storage.server.ts";

const SAMPLE_ICONS = JSON.stringify({
  Layout: 10,
  Icon0: { ItemID: 1101, Name: "铁块", IconPath: "icons/item_recipe/iron-plate" },
});

test("coverSources：四级顺序完整返回并以 empty 结尾", () => {
  const sources = coverSources({
    pics: ["/dsp2b/upload-1.png", "/dsp2b/upload-2.png"],
    layoutUrl: "/dsp2b/layout/ab/0123456789abcdef012345ab.webp?v=1",
    noLayout: false,
    icons: SAMPLE_ICONS,
    buildings: [
      { item_id: 2003, count: 500 },
      { item_id: 2303, count: 12, icon_path: "icons/item_recipe/assembling-machine-1" },
    ],
  });

  assert.deepEqual(
    sources.map((s) => (s.kind === "image" ? `${s.kind}:${s.source}` : s.kind)),
    ["image:upload", "image:layout", "icons", "building", "empty"]
  );
  assert.deepEqual(sources[0], {
    kind: "image",
    url: "/dsp2b/upload-1.png",
    source: "upload",
  });
  assert.deepEqual(sources[1], {
    kind: "image",
    url: "/dsp2b/layout/ab/0123456789abcdef012345ab.webp?v=1",
    source: "layout",
  });
  assert.equal(sources[2].kind, "icons");
  assert.equal(sources[2].icons.Layout, 10);
  assert.deepEqual(sources[3], {
    kind: "building",
    item_id: 2303,
    icon_path: "icons/item_recipe/assembling-machine-1",
  });
  assert.deepEqual(sources[4], { kind: "empty" });
});

test("coverSources：noLayout 为 true 时跳过布局图", () => {
  const sources = coverSources({
    pics: [],
    layoutUrl: "/dsp2b/layout/ab/0123456789abcdef012345ab.webp?v=1",
    noLayout: true,
    icons: SAMPLE_ICONS,
    buildings: [{ item_id: 2303, count: 4 }],
  });

  assert.deepEqual(
    sources.map((s) => s.kind),
    ["icons", "building", "empty"]
  );
});

test("coverSources：空 pics 数组与空白字符串不产生上传图", () => {
  const sources = coverSources({
    pics: ["", "   "],
    layoutUrl: "/dsp2b/layout/ab/0123456789abcdef012345ab.webp?v=1",
  });

  assert.deepEqual(sources, [
    {
      kind: "image",
      url: "/dsp2b/layout/ab/0123456789abcdef012345ab.webp?v=1",
      source: "layout",
    },
    { kind: "empty" },
  ]);
});

test("coverSources：损坏的 icons JSON、Layout 为 0 或非对象不抛错并跳过", () => {
  for (const bad of ["{broken", "", "null", "123", "[]", JSON.stringify({ Layout: 0 })]) {
    const sources = coverSources({
      icons: bad,
      buildings: [{ item_id: 2303, count: 3 }],
    });
    assert.deepEqual(sources, [
      { kind: "building", item_id: 2303 },
      { kind: "empty" },
    ]);
  }
});

test("coverSources：主要建筑忽略辅助建筑，只剩传送带时退回全部中最多", () => {
  const ignoredIds = [
    2001, 2002, 2003,
    2011, 2012, 2013, 2014,
    1131,
    2201, 2202, 2212,
    2313,
    2020, 2030, 2040,
  ];
  const withReal = coverSources({
    buildings: [
      ...ignoredIds.map((id) => ({ item_id: id, count: 100 })),
      { item_id: 2305, count: 2 },
      { item_id: 2303, count: 5 },
    ],
  });
  assert.deepEqual(withReal, [
    { kind: "building", item_id: 2303 },
    { kind: "empty" },
  ]);

  const onlyBelts = coverSources({
    buildings: [
      { item_id: 2001, count: 10 },
      { item_id: 2003, count: 80 },
      { item_id: 2013, count: 40 },
    ],
  });
  assert.deepEqual(onlyBelts, [
    { kind: "building", item_id: 2003 },
    { kind: "empty" },
  ]);

  // 损坏的 buildings JSON 不抛错，且列表永不为空
  assert.deepEqual(coverSources({ buildings: "{bad" }), [{ kind: "empty" }]);
  assert.deepEqual(coverSources({}), [{ kind: "empty" }]);
});

test("isLayoutTooSparse：1% 阈值边界", () => {
  assert.equal(isLayoutTooSparse(0), true);
  assert.equal(isLayoutTooSparse(0.0001), true);
  assert.equal(isLayoutTooSparse(0.00999), true);
  assert.equal(isLayoutTooSparse(-0.1), true);
  assert.equal(isLayoutTooSparse(Number.NaN), true);
  assert.equal(isLayoutTooSparse(0.01), false);
  assert.equal(isLayoutTooSparse(0.0214), false);
  assert.equal(isLayoutTooSparse(0.5), false);
});

test("layoutKey：合法 24 位十六进制 ID 与非法 ID 拒绝", () => {
  const id = "65f1a2b3c4d5e6f708192a3b";
  assert.equal(layoutKey(id), `layout/3b/${id}.webp`);

  for (const bad of [
    "",
    "1234",
    "65f1a2b3c4d5e6f708192a3", // 23 位
    "65f1a2b3c4d5e6f708192a3bc", // 25 位
    "65f1a2b3c4d5e6f708192a3g", // 非十六进制
    "../65f1a2b3c4d5e6f708192a",
    "65f1a2b3/4d5e6f708192a3b",
  ]) {
    assert.throws(() => layoutKey(bad));
  }
});

test("layoutUrl / layoutUrls / removeObject：mtime 变化时版本变化且删除不存在文件不报错", async () => {
  const tmpRoot = await fsp.mkdtemp(path.join(os.tmpdir(), "dsp2b-cover-"));
  try {
    const id1 = "65f1a2b3c4d5e6f708192a3b";
    const id2 = "65f1a2b3c4d5e6f708192a4c";
    const key1 = layoutKey(id1);

    assert.equal(formatLayoutUrl(key1, 1700000000000), `/dsp2b/${key1}?v=${(1700000000000).toString(36)}`);
    assert.equal(await layoutUrl(id1, tmpRoot), null);

    // 删除不存在的文件应成功
    await removeObject(key1, tmpRoot);

    await putObject(key1, Buffer.from("webp-v1"), tmpRoot);
    const file1 = path.join(tmpRoot, "dsp2b", key1);
    const t1 = new Date(1700000000000);
    await fsp.utimes(file1, t1, t1);
    const url1 = await layoutUrl(id1, tmpRoot);
    assert.equal(url1, `/dsp2b/${key1}?v=${t1.getTime().toString(36)}`);

    // 重新生成后 mtime 变化 -> URL 版本变化
    const t2 = new Date(1700000060000);
    await fsp.utimes(file1, t2, t2);
    const url2 = await layoutUrl(id1, tmpRoot);
    assert.equal(url2, `/dsp2b/${key1}?v=${t2.getTime().toString(36)}`);
    assert.notEqual(url1, url2);

    // 批量查询
    const urls = await layoutUrls([id1, id2, id1], { root: tmpRoot, concurrency: 2 });
    assert.equal(urls.get(id1), url2);
    assert.equal(urls.get(id2), null);

    // 删除已存在文件后 statObject 和 layoutUrl 返回 null
    await removeObject(key1, tmpRoot);
    assert.equal(await statObject(key1, tmpRoot), null);
    assert.equal(await layoutUrl(id1, tmpRoot), null);
  } finally {
    await fsp.rm(tmpRoot, { recursive: true, force: true });
  }
});

test("storage.server 默认遵循 STORAGE_ROOT 环境变量，并发 putObject 不互相覆盖临时文件", async () => {
  const tmpRoot = await fsp.mkdtemp(path.join(os.tmpdir(), "dsp2b-storage-env-"));
  const prevRoot = process.env.STORAGE_ROOT;
  process.env.STORAGE_ROOT = tmpRoot;
  try {
    const id = "65f1a2b3c4d5e6f708192a5d";
    const key = layoutKey(id);
    await Promise.all(
      Array.from({ length: 8 }, (_, i) => putObject(key, Buffer.from(`v-${i}`)))
    );
    const url = await layoutUrl(id);
    assert.ok(url && url.startsWith(`/dsp2b/${key}?v=`));
    const map = await layoutUrls([id]);
    assert.equal(map.get(id), url);
    await removeObject(key);
    assert.equal(await statObject(key), null);
  } finally {
    if (prevRoot === undefined) {
      delete process.env.STORAGE_ROOT;
    } else {
      process.env.STORAGE_ROOT = prevRoot;
    }
    await fsp.rm(tmpRoot, { recursive: true, force: true });
  }
});
