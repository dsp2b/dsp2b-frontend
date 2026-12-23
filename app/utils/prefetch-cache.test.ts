import assert from "node:assert/strict";
import { test } from "node:test";
import { setPrefetchCache } from "./prefetch-cache.ts";

const cacheOf = (
  requestHeaders: Record<string, string>,
  response = new Response("{}"),
  method = "GET"
) =>
  setPrefetchCache(
    new Request("http://localhost/zh-CN.data", { method, headers: requestHeaders }),
    response
  ).headers.get("cache-control");

test("setPrefetchCache：只有预取的数据允许浏览器短暂复用", () => {
  assert.equal(cacheOf({ "sec-purpose": "prefetch" }), "private, max-age=10");
  assert.equal(cacheOf({ purpose: "prefetch" }), "private, max-age=10");
  assert.equal(cacheOf({}), null);
});

test("setPrefetchCache：出错、写入请求、带 Cookie 或已指定缓存的响应不改", () => {
  const prefetch = { "sec-purpose": "prefetch" };
  assert.equal(cacheOf(prefetch, new Response("", { status: 500 })), null);
  assert.equal(cacheOf(prefetch, new Response("{}"), "POST"), null);
  assert.equal(cacheOf(prefetch, new Response("{}", { headers: { "set-cookie": "a=1" } })), null);
  assert.equal(
    cacheOf(prefetch, new Response("{}", { headers: { "cache-control": "no-store" } })),
    "no-store"
  );
});
