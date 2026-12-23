import test from "node:test";
import assert from "node:assert/strict";
import bcrypt from "bcrypt";
import { SKIP_WITHOUT_DB, loadApp, post, seeder } from "../../test/load-app.ts";

test("登录和发验证码的次数限制（真实 MongoDB）", { skip: SKIP_WITHOUT_DB }, async (t) => {
  const app = await loadApp();
  const seed = await seeder(app);
  const ACTIONS = ["login_fail", "send_code"];
  // 每次运行用不同的地址，避免和上次的记录混在一起
  const net = `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
  const emails: string[] = [];
  t.after(async () => {
    await seed.prisma.email_verify_code.deleteMany({ where: { email: { in: emails } } });
    await seed.prisma.limit_record.deleteMany({ where: { action: { in: ACTIONS } } });
    await seed.cleanup();
    await app.close();
  });
  const { action } = await app.load("routes/web-api.auth.ts");
  const call = async (ip: string, body: object) => {
    const resp: Response = await action({
      request: post("/web-api/auth", { lng: "zh-CN", ...body }, { "X-Forwarded-For": `${ip}, 172.64.0.1` }),
    });
    return { status: resp.status, cookie: resp.headers.get("Set-Cookie"), body: await resp.json() };
  };
  const login = (ip: string, username: string, password: string) =>
    call(ip, { action: "login", username, password });
  const hash = await bcrypt.hash("right-pass-1", 4);

  await t.test("同一地址对同一用户名连续失败 10 次后拒绝，正确密码也不行；其他用户名和地址不受影响", async () => {
    const a = await seed.user(hash);
    const b = await seed.user(hash);
    for (let i = 0; i < 10; i++) {
      const r = await login(`${net}.1`, a.username, "wrong-pass-1");
      assert.equal(r.body.code, 1023, `第 ${i + 1} 次`);
    }
    const blocked = await login(`${net}.1`, a.username, "right-pass-1");
    assert.equal(blocked.status, 429);
    assert.equal(blocked.body.code, 1012);
    assert.equal(blocked.cookie, null);
    // 错误显示在密码框下，并说明多久后再试
    assert.match(blocked.body.fieldErrors.password, /15 分钟/);
    assert.equal((await login(`${net}.1`, b.username, "right-pass-1")).status, 200);
    assert.equal((await login(`${net}.2`, a.username, "right-pass-1")).status, 200);
  });

  await t.test("登录成功后重新计数，偶尔输错的人不会被攒到上限", async () => {
    const u = await seed.user(hash);
    for (let round = 0; round < 2; round++) {
      for (let i = 0; i < 9; i++) {
        assert.equal((await login(`${net}.3`, u.username, "wrong-pass-1")).body.code, 1023);
      }
      assert.equal((await login(`${net}.3`, u.username, "right-pass-1")).status, 200);
    }
  });

  await t.test("并发猜密码也越不过上限", async () => {
    const u = await seed.user(hash);
    const results = await Promise.all(
      Array.from({ length: 30 }, () => login(`${net}.4`, u.username, "wrong-pass-1"))
    );
    const tried = results.filter((r) => r.body.code === 1023).length;
    assert.ok(tried <= 10, `实际比对了 ${tried} 次`);
  });

  await t.test("不存在的用户名限制方式相同，不能用来判断用户是否存在", async () => {
    const name = `no${seed.mark}`;
    const codes = [];
    for (let i = 0; i < 11; i++) {
      codes.push((await login(`${net}.5`, name, "wrong-pass-1")).body.code);
    }
    assert.deepEqual(codes, [...Array(10).fill(1023), 1012]);
  });

  await t.test("同一地址 10 分钟内最多请求 20 次验证码，换邮箱也算；其他地址不受影响", async () => {
    const send = (ip: string, i: number) => {
      const email = `t${seed.mark}${i}@qq.com`;
      emails.push(email);
      return call(ip, { action: "sendCode", purpose: "reset", email });
    };
    for (let i = 0; i < 20; i++) {
      assert.equal((await send(`${net}.6`, i)).status, 200, `第 ${i + 1} 次`);
    }
    const blocked = await send(`${net}.6`, 20);
    assert.equal(blocked.status, 429);
    assert.equal(blocked.body.code, 1012);
    assert.match(blocked.body.fieldErrors.email, /10 分钟/);
    assert.equal((await send(`${net}.7`, 21)).status, 200);
  });

  await t.test("过期的记录不计数，并会被清掉", async () => {
    const u = await seed.user(hash);
    for (let i = 0; i < 10; i++) await login(`${net}.8`, u.username, "wrong-pass-1");
    assert.equal((await login(`${net}.8`, u.username, "right-pass-1")).status, 429);
    await seed.prisma.limit_record.updateMany({
      where: { action: "login_fail" },
      data: { createtime: new Date(Date.now() - 16 * 60 * 1000) },
    });
    assert.equal((await login(`${net}.8`, u.username, "right-pass-1")).status, 200);
    assert.equal(await seed.prisma.limit_record.count({ where: { action: "login_fail" } }), 0);
  });

  await t.test("比较密码时不阻塞其他请求", async () => {
    const { checkPassword } = await app.load("services/auth.server.ts");
    const slow = bcrypt.hashSync("right-pass-1", 11);
    let done = false;
    const result = Promise.resolve(checkPassword(slow, "right-pass-1")).finally(() => {
      done = true;
    });
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(done, false, "比较结束前，事件循环应该还能处理别的事");
    assert.equal(await result, true);
    assert.equal(await checkPassword(slow, "wrong"), false);
    assert.equal(await checkPassword(null, "x"), false);
    assert.equal(await checkPassword("not-a-hash", "x"), false);
  });
});
