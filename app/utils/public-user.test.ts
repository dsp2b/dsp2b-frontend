import test from "node:test";
import assert from "node:assert/strict";
import {
  PUBLIC_USER_FIELDS,
  PUBLIC_USER_SELECT,
  toPublicUser,
} from "./public-user.ts";

const row = {
  id: "661f0a0b0c0d0e0f0a0b0c0d",
  username: "球友123456",
  avatar: "avatar/1.png",
  description: "hi",
  email: "someone@qq.com",
  password: "$2b$10$abcdefghijklmnopqrstuv",
  password_updated_at: new Date("2026-12-21T10:00:00.000Z"),
  createtime: new Date("2024-01-02T03:04:05.000Z"),
};

test("toPublicUser 只返回 id、username、avatar、description、createtime", () => {
  const u = toPublicUser(row);
  assert.deepEqual(u, {
    id: row.id,
    username: row.username,
    avatar: row.avatar,
    description: "hi",
    createtime: row.createtime,
  });
  const json = JSON.stringify(u);
  assert.ok(!json.includes(row.password), json);
  assert.ok(!json.includes(row.email), json);
  assert.ok(!json.includes("password"), json);
});

test("toPublicUser 的字段可以为空", () => {
  assert.deepEqual(toPublicUser({ ...row, avatar: null, description: null }), {
    id: row.id,
    username: row.username,
    avatar: null,
    description: null,
    createtime: row.createtime,
  });
});

test("查询用的 select 与公开字段一致，密码和邮箱不会被读出来", () => {
  const fields = ["avatar", "createtime", "description", "id", "username"];
  assert.deepEqual([...PUBLIC_USER_FIELDS].sort(), fields);
  assert.deepEqual(Object.keys(PUBLIC_USER_SELECT).sort(), fields);
  for (const value of Object.values(PUBLIC_USER_SELECT)) {
    assert.equal(value, true);
  }
  assert.ok(!("password" in PUBLIC_USER_SELECT));
  assert.ok(!("email" in PUBLIC_USER_SELECT));
});
