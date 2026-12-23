import test from "node:test";
import assert from "node:assert/strict";
import { clientIp } from "./client-ip.ts";

const ip = (xff?: string, extra: Record<string, string> = {}) =>
  clientIp(
    new Request("http://site.test/", {
      headers: { ...(xff === undefined ? {} : { "X-Forwarded-For": xff }), ...extra },
    })
  );

test("经过 Cloudflare：取 Cloudflare 写入的访客地址，不取 Cloudflare 节点或访客自己写的", () => {
  assert.equal(ip("203.0.113.7, 172.64.0.1"), "203.0.113.7");
  // 访客伪造的 X-Forwarded-For 只会排在最前面
  assert.equal(ip("1.2.3.4, 5.6.7.8, 203.0.113.7, 172.64.0.1"), "203.0.113.7");
});

test("绕过 Cloudflare 直连网关：网关已改写成连接地址，CF-Connecting-IP 可以伪造所以不看", () => {
  assert.equal(ip("198.51.100.9"), "198.51.100.9");
  assert.equal(ip("198.51.100.9", { "CF-Connecting-IP": "1.1.1.1" }), "198.51.100.9");
});

test("IPv6 按 /64 归并：一台机器能随意换后 64 位", () => {
  const a = ip("2001:db8:1:2:aaaa::1, 172.64.0.1");
  assert.equal(a, ip("2001:0DB8:1:2:ffff:1:2:3, 172.64.0.1"));
  assert.notEqual(a, ip("2001:db8:1:3::1, 172.64.0.1"));
  assert.equal(ip("::ffff:203.0.113.7, 172.64.0.1"), "203.0.113.7");
});

test("没有或不是有效地址时返回 null", () => {
  assert.equal(ip(), null);
  assert.equal(ip(""), null);
  assert.equal(ip("unknown"), null);
});
