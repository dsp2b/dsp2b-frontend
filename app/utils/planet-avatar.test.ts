import test from "node:test";
import assert from "node:assert/strict";
import { planetAvatar, type PlanetAvatar } from "./planet-avatar.ts";

const HEX = /^#[0-9A-Fa-f]{6}$/;

function assertComplete(p: PlanetAvatar) {
  assert.equal(typeof p.hash, "number");
  assert.ok(Number.isInteger(p.hash) && p.hash >= 0 && p.hash <= 0xffffffff);
  assert.ok(Number.isInteger(p.palette) && p.palette >= 0 && p.palette < 8);
  assert.equal(p.colors.length, 3);
  for (const c of p.colors) assert.match(c, HEX);
  assert.ok(Number.isInteger(p.texture) && p.texture >= 0 && p.texture < 4);
  assert.ok(Number.isFinite(p.rotate) && p.rotate >= -30 && p.rotate < 30);
  assert.equal(typeof p.ring, "boolean");
  assert.match(p.background, HEX);
  assert.equal(p.clipRadius, p.ring ? 25 : 30);
  assert.ok(Number.isInteger(p.y) && p.y >= 0 && p.y < 9);
  const json = JSON.stringify(p);
  assert.ok(!/undefined|NaN|null/.test(json), json);
}

test("同一 ID 得到完全相同的图形参数", () => {
  const id = "661f0a0b0c0d0e0f0a0b0c0d";
  assert.deepEqual(planetAvatar(id), planetAvatar(id));
  const other = planetAvatar("661f0a0b0c0d0e0f0a0b0c0e");
  assert.notDeepEqual(planetAvatar(id), other);
});

test("与 mockup 的 av() 算法一致，最高位为 1 的哈希也按无符号移位", () => {
  assert.deepEqual(planetAvatar("434756"), {
    hash: 3829139954,
    palette: 2,
    colors: ["#61A5D7", "#36709F", "#A9D3F0"],
    texture: 2,
    rotate: 13,
    ring: true,
    background: "#13233A",
    clipRadius: 25,
    y: 0,
  });
  assert.deepEqual(planetAvatar("").hash, 4261097152);
});

test("5000 个不同 ID 都得到完整图形，八种配色、四种纹理、有环和无环都出现", () => {
  const palettes = new Set<number>();
  const textures = new Set<number>();
  const rings = new Set<boolean>();
  for (let i = 0; i < 5000; i++) {
    const id = i.toString(16).padStart(24, "0");
    const p = planetAvatar(id);
    assertComplete(p);
    palettes.add(p.palette);
    textures.add(p.texture);
    rings.add(p.ring);
  }
  assert.deepEqual([...palettes].sort((a, b) => a - b), [0, 1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual([...textures].sort((a, b) => a - b), [0, 1, 2, 3]);
  assert.deepEqual([...rings].sort(), [false, true]);
});

test("空字符串和中文 ID 不抛错且图形完整", () => {
  const empty = planetAvatar("");
  assertComplete(empty);
  assert.deepEqual(planetAvatar(""), empty);
  const zh = planetAvatar("一格电力塔");
  assertComplete(zh);
  assert.deepEqual(planetAvatar("一格电力塔"), zh);
  assert.notDeepEqual(zh, planetAvatar("测试"));
  assertComplete(planetAvatar("星球🌕"));
});
