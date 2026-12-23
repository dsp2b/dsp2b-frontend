import test from "node:test";
import assert from "node:assert/strict";
import { sendJson } from "./send-json.ts";

async function reply(respond: () => Response | Promise<Response>) {
  const original = globalThis.fetch;
  const seen: { url: string; init: RequestInit }[] = [];
  globalThis.fetch = (async (url: any, init: any) => {
    seen.push({ url: String(url), init });
    return respond();
  }) as typeof fetch;
  try {
    return { body: await sendJson<any>("/web-api/collection", "POST", { title: "a" }), seen };
  } finally {
    globalThis.fetch = original;
  }
}

test("sendJson：断网、网关返回 502 页面或空响应时返回 null，不抛错", async () => {
  const cases: (() => Response | Promise<Response>)[] = [
    () => Promise.reject(new TypeError("Failed to fetch")),
    () => new Response("<html>502 Bad Gateway</html>", { status: 502 }),
    () => new Response(null, { status: 204 }),
    () => new Response("null", { status: 200 }),
  ];
  for (const respond of cases) {
    assert.equal((await reply(respond)).body, null);
  }
});

test("sendJson：服务端拒绝时原样返回错误说明，成功时返回结果", async () => {
  const refused = { code: 3005, msg: "集名已存在" };
  assert.deepEqual((await reply(() => Response.json(refused, { status: 400 }))).body, refused);
  const { body, seen } = await reply(() => Response.json({ code: 0, data: "id" }));
  assert.deepEqual(body, { code: 0, data: "id" });
  assert.equal(seen[0].init.method, "POST");
  assert.equal(seen[0].init.body, '{"title":"a"}');
});
