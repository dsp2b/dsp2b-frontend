import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import http from "node:http";
import path from "node:path";
// @ts-expect-error express has no @types/express installed in this project
import express from "express";
import routes from "../routes.ts";
import { checkSameOrigin } from "./csrf.server.ts";

test("checkSameOrigin 允许同源写请求和 GET 请求，拒绝跨源或 null Origin", () => {
  const getCrossOrigin = new Request("https://www.dsp2b.com/web-api/blueprint", {
    method: "GET",
    headers: { origin: "https://evil.example" },
  });
  assert.equal(checkSameOrigin(getCrossOrigin), null);

  const postSameOrigin = new Request("https://www.dsp2b.com/web-api/blueprint", {
    method: "POST",
    headers: { origin: "https://www.dsp2b.com" },
  });
  assert.equal(checkSameOrigin(postSameOrigin), null);

  const postNoOrigin = new Request("https://www.dsp2b.com/web-api/blueprint", {
    method: "POST",
  });
  assert.equal(checkSameOrigin(postNoOrigin), null);

  const postCrossOrigin = new Request("https://www.dsp2b.com/web-api/blueprint", {
    method: "POST",
    headers: { origin: "https://evil.example" },
  });
  assert.equal(checkSameOrigin(postCrossOrigin)?.status, 403);

  const postSchemeMismatch = new Request("http://www.dsp2b.com/web-api/blueprint", {
    method: "POST",
    headers: { origin: "https://www.dsp2b.com" },
  });
  assert.equal(checkSameOrigin(postSchemeMismatch)?.status, 403);

  const deleteNullOrigin = new Request("https://www.dsp2b.com/web-api/blueprint/1", {
    method: "DELETE",
    headers: { origin: "null" },
  });
  assert.equal(checkSameOrigin(deleteNullOrigin)?.status, 403);
});

test("server.mjs 开启 trust proxy 且 Express 能正确还原反向代理后的 https 协议", async () => {
  const serverSource = readFileSync(path.resolve("server.mjs"), "utf8");
  assert.match(serverSource, /app\.set\(["']trust proxy["'],\s*1\)/);

  const app = express();
  app.set("trust proxy", 1);
  app.post("/test-origin", (req: any, res: any) => {
    const trustProxy = req.app.get("trust proxy fn");
    const forwardedHost = req.get("X-Forwarded-Host");
    const host =
      forwardedHost && trustProxy?.(req.socket?.remoteAddress, 0)
        ? forwardedHost.split(",")[0].trimEnd()
        : req.get("Host") || "";
    const reqUrl = `${req.protocol}://${host}${req.originalUrl}`;
    const webReq = new Request(reqUrl, {
      method: req.method,
      headers: { origin: req.get("Origin") || "" },
    });
    const csrfErr = checkSameOrigin(webReq);
    res.status(csrfErr ? csrfErr.status : 200).json({
      protocol: req.protocol,
      url: reqUrl,
    });
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address === "object");

  try {
    const okResp = await fetch(`http://127.0.0.1:${address.port}/test-origin`, {
      method: "POST",
      headers: {
        Host: "www.dsp2b.com",
        "X-Forwarded-Proto": "https",
        "X-Forwarded-Host": "www.dsp2b.com",
        Origin: "https://www.dsp2b.com",
      },
    });
    assert.equal(okResp.status, 200);
    const okBody = (await okResp.json()) as { protocol: string; url: string };
    assert.equal(okBody.protocol, "https");
    assert.equal(okBody.url, "https://www.dsp2b.com/test-origin");

    const badResp = await fetch(`http://127.0.0.1:${address.port}/test-origin`, {
      method: "POST",
      headers: {
        Host: "www.dsp2b.com",
        "X-Forwarded-Proto": "https",
        "X-Forwarded-Host": "www.dsp2b.com",
        Origin: "https://evil.example",
      },
    });
    assert.equal(badResp.status, 403);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
  }
});

test("web-api 路由均为无 default 导出的 Resource Route 且不残留 ?_data=", () => {
  const webApiRoutes = routes.filter((r) => r.path?.startsWith("web-api/"));
  assert.ok(webApiRoutes.length >= 4);
  for (const r of webApiRoutes) {
    const src = readFileSync(path.resolve("app", r.file), "utf8");
    assert.doesNotMatch(
      src,
      /\bexport\s+default\b/,
      `Resource route ${r.file} must not have a default export`
    );
  }

  for (const file of ["app/utils/api.ts"]) {
    const src = readFileSync(path.resolve(file), "utf8");
    assert.doesNotMatch(src, /\?_data=/, `${file} must not use Remix v2 ?_data=`);
  }
});

test("所有带 action 的路由均校验同源（checkSameOrigin）", () => {
  const missing: string[] = [];
  const checkRoute = (routeFile: string) => {
    const src = readFileSync(path.resolve("app", routeFile), "utf8");
    if (/\bexport\s+(?:async\s+)?(?:function|const)\s+action\b/.test(src)) {
      if (!/\bcheckSameOrigin\s*\(/.test(src)) {
        missing.push(routeFile);
      }
    }
  };
  const walk = (list: typeof routes) => {
    for (const r of list) {
      if (r.file) checkRoute(r.file);
      if (r.children) walk(r.children as typeof routes);
    }
  };
  walk(routes);
  assert.deepEqual(missing, [], `以下路由 action 缺少 checkSameOrigin：${missing.join(", ")}`);
});

test("单条蓝图与蓝图集接口及编辑页均拒绝已软删记录（status !== 1）", () => {
  const checks: Array<{ file: string; pattern: RegExp; minMatches: number }> = [
    {
      file: "app/routes/web-api.blueprint.$id.ts",
      pattern: /blueprint\.status\s*!==\s*1/g,
      minMatches: 3,
    },
    {
      file: "app/routes/web-api.collection.$id.ts",
      pattern: /(?:oldCollection|collection)\.status\s*!==\s*1/g,
      minMatches: 2,
    },
    {
      file: "app/routes/$lng.create.blueprint.$(id).tsx",
      pattern: /bp\.status\s*!==\s*1/g,
      minMatches: 1,
    },
    {
      file: "app/services/blueprint-save.server.ts",
      pattern: /oldBlueprint\.status\s*!==\s*1/g,
      minMatches: 1,
    },
    {
      file: "app/routes/$lng.create.collection.$(id).tsx",
      pattern: /(?:oldCollection|collection)\.status\s*!==\s*1/g,
      minMatches: 2,
    },
  ];
  for (const { file, pattern, minMatches } of checks) {
    const src = readFileSync(path.resolve(file), "utf8");
    const count = (src.match(pattern) ?? []).length;
    assert.ok(
      count >= minMatches,
      `${file} 缺少 status !== 1 校验（期望至少 ${minMatches} 处，实际 ${count} 处）`
    );
  }
});
