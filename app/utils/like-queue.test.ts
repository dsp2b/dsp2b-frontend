import test from "node:test";
import assert from "node:assert/strict";
import { createLikeQueue } from "./like-queue.ts";

// 每次请求都停在这里，由测试决定何时、怎样返回
function controlled() {
  const sent: boolean[] = [];
  const waiting: ((error: string | null) => void)[] = [];
  return {
    sent,
    send: (target: boolean) => {
      sent.push(target);
      return new Promise<string | null>((resolve) => waiting.push(resolve));
    },
    async answer(error: string | null) {
      waiting.shift()!(error);
      await new Promise((resolve) => setImmediate(resolve));
    },
  };
}

function make(liked: boolean, count: number) {
  const net = controlled();
  const shown: { liked: boolean; count: number }[] = [];
  const queue = createLikeQueue({ liked, count, send: net.send, onChange: (s) => shown.push(s) });
  return { net, shown, queue };
}

test("点一下立即显示结果，数字跟着变", async () => {
  const { net, shown, queue } = make(false, 5);
  const done = queue.toggle();
  assert.deepEqual(shown.at(-1), { liked: true, count: 6 });
  await net.answer(null);
  assert.equal(await done, null);
  assert.deepEqual(net.sent, [true]);
});

test("请求没返回时连点，只串行补发最终状态", async () => {
  const { net, shown, queue } = make(false, 5);
  void queue.toggle();
  void queue.toggle();
  void queue.toggle();
  void queue.toggle();
  assert.deepEqual(net.sent, [true]);
  await net.answer(null);
  assert.deepEqual(net.sent, [true, false]);
  await net.answer(null);
  assert.deepEqual(net.sent, [true, false]);
  assert.deepEqual(shown.at(-1), { liked: false, count: 5 });
});

test("失败时恢复到服务端已确认的状态，并返回原因", async () => {
  const { net, shown, queue } = make(true, 5);
  const done = queue.toggle();
  assert.deepEqual(shown.at(-1), { liked: false, count: 4 });
  await net.answer("请先登录");
  assert.equal(await done, "请先登录");
  assert.deepEqual(shown.at(-1), { liked: true, count: 5 });
});

test("登录后继续点赞：已经点过的不会被取消", async () => {
  const { net, queue } = make(false, 5);
  queue.sync(true, 6);
  assert.equal(await queue.like(), null);
  assert.deepEqual(net.sent, []);
});

test("请求途中页面数据刷新，不会把刚点的赞撤掉", async () => {
  const { net, shown, queue } = make(false, 5);
  void queue.toggle();
  queue.sync(false, 5);
  await net.answer(null);
  assert.deepEqual(net.sent, [true]);
  assert.deepEqual(shown.at(-1), { liked: true, count: 6 });
});
