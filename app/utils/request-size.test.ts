import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { createReadableStreamFromReadable } from "@react-router/node";
import { loadApp, newId, ok, post, stubRpc } from "../../test/load-app.ts";
import { MAX_CODE_BYTES } from "./blueprint-input.ts";
import { readJsonObject } from "./read-json.ts";

// 不带 Content-Length、边读边产生的请求体；记录服务端实际读走了多少
function streamed(path: string, totalBytes: number) {
  const chunk = new TextEncoder().encode("a".repeat(1024 * 1024));
  let sent = 0;
  const body = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        if (sent >= totalBytes) return controller.close();
        sent += chunk.length;
        controller.enqueue(chunk);
      },
    },
    // 默认会预读一块，关掉后 sent 才等于服务端真正读走的量
    { highWaterMark: 0 }
  );
  const request = new Request(`http://site.test${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
    duplex: "half",
  } as RequestInit);
  return { request, sent: () => sent };
}

test("解析和替换接口限制请求大小", async (t) => {
  const app = await loadApp();
  const rpc = stubRpc(() => ok({ buildings: [], items: [] }));
  t.after(async () => {
    rpc.restore();
    await app.close();
  });
  const parse = (await app.load("routes/web-api.blueprint.ts")).action;
  const single = (await app.load("routes/web-api.blueprint.$id.ts")).action;
  const id = newId();
  const PARSE = "/web-api/blueprint?action=parse";
  const targets = [
    ["parse", PARSE, (request: Request) => parse({ request })],
    ["replace", `/web-api/blueprint/${id}`, (request: Request) => single({ request, params: { id } })],
  ] as const;

  for (const [name, path, run] of targets) {
    await t.test(`${name}：声明的长度超限时不读请求体`, async () => {
      const { request, sent } = streamed(path, 1024 * 1024);
      request.headers.set("Content-Length", String(MAX_CODE_BYTES * 2));
      const resp: Response = await run(request);
      assert.equal(resp.status, 413);
      assert.equal((await resp.json()).code, 2014);
      assert.equal(sent(), 0);
    });

    await t.test(`${name}：没有声明长度时读到上限就停`, async () => {
      const { request, sent } = streamed(path, MAX_CODE_BYTES * 8);
      const resp: Response = await run(request);
      assert.equal(resp.status, 413);
      assert.ok(sent() < MAX_CODE_BYTES * 2, `读了 ${sent()} 字节`);
    });
  }

  await t.test("代码本身超过上限时不转给解析服务；没超过时照常解析", async () => {
    const huge: Response = await parse({
      request: post(PARSE, { blueprint: "a".repeat(MAX_CODE_BYTES + 1) }),
    });
    assert.equal(huge.status, 413);
    assert.equal(rpc.calls.length, 0);
    // 代码正好到上限，再加上说明，也不能被误拒
    const fits: Response = await parse({
      request: post(PARSE, {
        blueprint: "a".repeat(MAX_CODE_BYTES),
        title: "标题",
        description: "\n".repeat(100 * 1024),
      }),
    });
    assert.equal(fits.status, 200);
    assert.equal(rpc.calls.length, 1);
  });

  await t.test("不是 JSON 对象时仍是参数错误", async () => {
    for (const body of ["{", "[]", "null"]) {
      const resp: Response = await parse({ request: post(PARSE, body) });
      assert.equal(resp.status, 400, body);
    }
  });
});

test("真实连接上中途超限时，客户端能收到响应而不是断线", async (t) => {
  // 和生产一样，请求体是由 Node 的 req 转成的流
  const server = http.createServer(async (req, res) => {
    const request = new Request("http://site.test/", {
      method: "POST",
      body: createReadableStreamFromReadable(req),
      duplex: "half",
    } as RequestInit);
    const result = await readJsonObject(request, 1024 * 1024);
    res.statusCode = result.ok ? 200 : 413;
    res.end("done");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const status = await new Promise<number | undefined>((resolve, reject) => {
    // 不设 Content-Length，Node 会用分块传输
    const req = http.request(
      { port: (server.address() as AddressInfo).port, method: "POST", agent: false },
      (res) => {
        res.resume();
        res.on("end", () => resolve(res.statusCode));
      }
    );
    req.on("error", reject);
    const chunk = Buffer.alloc(1024 * 1024, "a");
    for (let i = 0; i < 20; i++) req.write(chunk);
    req.end();
  });
  assert.equal(status, 413);
});
