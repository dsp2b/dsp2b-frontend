import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  INLINE_CODE_MAX_BYTES,
  LARGE_CODE_BYTES,
  SLOW_HINT_DELAY_MS,
  blueprintCodeCacheControl,
  blueprintCodeUrl,
  blueprintCodeVersion,
  createKeyedCodeLoader,
  executeCopyBlueprint,
  formatCodeSize,
  sanitizeBlueprintFilename,
  shouldPrefetchCode,
  shouldShowSlowHint,
  type CopyDeps,
} from "./copy-code.ts";

test("shouldPrefetchCode: 100KB 及以下或已有代码时不预取", () => {
  assert.equal(
    shouldPrefetchCode({ codeBytes: 68 * 1024, hasCode: true, viewportWidth: 1440 }),
    false
  );
  assert.equal(
    shouldPrefetchCode({ codeBytes: INLINE_CODE_MAX_BYTES, hasCode: false, viewportWidth: 1440 }),
    false
  );
  assert.equal(
    shouldPrefetchCode({ codeBytes: 300 * 1024, hasCode: true, viewportWidth: 1440 }),
    false
  );
});

test("shouldPrefetchCode: 100KB 以上桌面预取，手机（<821px）或省流量超过 1MB 不预取", () => {
  // 300KB：桌面和手机都预取
  assert.equal(
    shouldPrefetchCode({ codeBytes: 300 * 1024, hasCode: false, viewportWidth: 1440 }),
    true
  );
  assert.equal(
    shouldPrefetchCode({ codeBytes: 300 * 1024, hasCode: false, viewportWidth: 390 }),
    true
  );
  assert.equal(
    shouldPrefetchCode({ codeBytes: LARGE_CODE_BYTES, hasCode: false, viewportWidth: 390 }),
    true
  );

  // 超过 1MB：桌面 (>=821px) 预取，手机 (<821px) 不预取，省流量不预取
  const large = 2.6 * 1024 * 1024;
  assert.equal(
    shouldPrefetchCode({ codeBytes: large, hasCode: false, viewportWidth: 821 }),
    true
  );
  assert.equal(
    shouldPrefetchCode({ codeBytes: large, hasCode: false, viewportWidth: 820 }),
    false
  );
  assert.equal(
    shouldPrefetchCode({ codeBytes: large, hasCode: false, viewportWidth: 390 }),
    false
  );
  assert.equal(
    shouldPrefetchCode({ codeBytes: large, hasCode: false, viewportWidth: 1440, saveData: true }),
    false
  );
  assert.equal(
    shouldPrefetchCode({ codeBytes: large, hasCode: false, isMobile: true }),
    false
  );
});

test("shouldShowSlowHint: 需要下载且超过 1MB 且超过 3 秒时提示", () => {
  assert.equal(
    shouldShowSlowHint({
      codeBytes: 2.6 * 1024 * 1024,
      needsDownload: true,
      elapsedMs: SLOW_HINT_DELAY_MS,
    }),
    true
  );
  assert.equal(
    shouldShowSlowHint({
      codeBytes: 2.6 * 1024 * 1024,
      needsDownload: true,
      elapsedMs: SLOW_HINT_DELAY_MS - 1,
    }),
    false
  );
  assert.equal(
    shouldShowSlowHint({
      codeBytes: LARGE_CODE_BYTES,
      needsDownload: true,
      elapsedMs: 5000,
    }),
    false
  );
  assert.equal(
    shouldShowSlowHint({
      codeBytes: 2.6 * 1024 * 1024,
      needsDownload: false,
      elapsedMs: 5000,
    }),
    false
  );
});

test("formatCodeSize: 格式化字节数为人类可读大小", () => {
  assert.equal(formatCodeSize(512), "512 B");
  assert.equal(formatCodeSize(68 * 1024), "68 KB");
  assert.equal(formatCodeSize(300 * 1024), "300 KB");
  assert.equal(formatCodeSize(Math.round(2.6 * 1024 * 1024)), "2.6 MB");
});

test("sanitizeBlueprintFilename: 去掉非法字符、空标题用 ID、保留中英文", () => {
  assert.equal(
    sanitizeBlueprintFilename("白糖黑盒 1800/min", "abc123"),
    "白糖黑盒 1800min.txt"
  );
  assert.equal(
    sanitizeBlueprintFilename("White Matrix: Mk.III <v2> | test?", "abc123"),
    "White Matrix Mk.III v2 test.txt"
  );
  assert.equal(sanitizeBlueprintFilename("", "6b24dae95dbebe69296afbb0"), "6b24dae95dbebe69296afbb0.txt");
  assert.equal(sanitizeBlueprintFilename("   ", "6b24dae95dbebe69296afbb0"), "6b24dae95dbebe69296afbb0.txt");
  assert.equal(sanitizeBlueprintFilename("///:::***", "bp001"), "bp001.txt");
  assert.equal(sanitizeBlueprintFilename("...my blueprint...", "bp001"), "my blueprint.txt");
  assert.equal(sanitizeBlueprintFilename("CON", "bp001"), "bp001.txt");
});

test("版本化代码接口 URL 与长期缓存策略", () => {
  const ts = new Date("2026-12-20T10:00:00.000Z");
  const ver = blueprintCodeVersion(ts);
  assert.equal(ver, String(ts.getTime()));
  assert.equal(
    blueprintCodeUrl("bp1", ts),
    `/open-api/blueprint/bp1?v=${ts.getTime()}`
  );
  // executeCopyBlueprint 会把已格式化的数字字符串版本号再传给 fetchBlueprintCode -> blueprintCodeUrl
  assert.equal(blueprintCodeVersion(ver), ver);
  assert.equal(
    blueprintCodeUrl("bp1", ver),
    `/open-api/blueprint/bp1?v=${ts.getTime()}`
  );
  assert.equal(blueprintCodeUrl("bp1"), "/open-api/blueprint/bp1");
  assert.equal(
    blueprintCodeCacheControl(ver, ver),
    "public, max-age=31536000, immutable"
  );
  assert.equal(
    blueprintCodeCacheControl(null, ver),
    "public, max-age=300"
  );
  assert.equal(
    blueprintCodeCacheControl("old-version", ver),
    "public, max-age=300"
  );
});

function makeDeps(overrides: Partial<CopyDeps> = {}) {
  let fetchCalls = 0;
  let recordCalls = 0;
  const written: string[] = [];
  const deps: CopyDeps = {
    fetchCode: async () => {
      fetchCalls++;
      return "BLUEPRINT:fetched";
    },
    writeText: async (code) => {
      written.push(code);
      return true;
    },
    fallbackCopy: () => false,
    recordCopy: async () => {
      recordCalls++;
    },
    ...overrides,
  };
  return {
    deps,
    getFetchCalls: () => fetchCalls,
    getRecordCalls: () => recordCalls,
    written,
  };
}

test("executeCopyBlueprint: 页面已有代码时不发起网络请求，成功才计数一次", async () => {
  const ctx = makeDeps();
  const res = await executeCopyBlueprint({
    id: "bp1",
    existingCode: "BLUEPRINT:inline",
    deps: ctx.deps,
  });
  assert.deepEqual(res, { ok: true, code: "BLUEPRINT:inline" });
  assert.equal(ctx.getFetchCalls(), 0);
  assert.equal(ctx.getRecordCalls(), 1);
  assert.deepEqual(ctx.written, ["BLUEPRINT:inline"]);
});

test("executeCopyBlueprint: 剪贴板写入失败时返回代码供对话框复用且不计数", async () => {
  const ctx = makeDeps({
    writeText: async () => false,
    fallbackCopy: () => false,
  });
  const res = await executeCopyBlueprint({
    id: "bp2",
    deps: ctx.deps,
  });
  assert.deepEqual(res, {
    ok: false,
    reason: "clipboard",
    code: "BLUEPRINT:fetched",
  });
  assert.equal(ctx.getFetchCalls(), 1);
  assert.equal(ctx.getRecordCalls(), 0);

  // 对话框里「再复制一次」复用已取到的代码，不重新请求，成功后计数 +1
  const retryCtx = makeDeps({
    writeText: async () => true,
  });
  const retryRes = await executeCopyBlueprint({
    id: "bp2",
    existingCode: res.ok ? "" : res.reason === "clipboard" ? res.code : "",
    deps: retryCtx.deps,
  });
  assert.deepEqual(retryRes, { ok: true, code: "BLUEPRINT:fetched" });
  assert.equal(retryCtx.getFetchCalls(), 0);
  assert.equal(retryCtx.getRecordCalls(), 1);
});

test("executeCopyBlueprint: 下载失败时返回 not_found/network 且不计数", async () => {
  const notFoundErr = Object.assign(new Error("not_found"), {
    reason: "not_found" as const,
  });
  const ctx = makeDeps({
    fetchCode: async () => {
      throw notFoundErr;
    },
  });
  const res = await executeCopyBlueprint({ id: "missing", deps: ctx.deps });
  assert.deepEqual(res, { ok: false, reason: "not_found" });
  assert.equal(ctx.getRecordCalls(), 0);
});

test("executeCopyBlueprint: 复用进行中的预取 Promise，不重复请求", async () => {
  const ctx = makeDeps();
  const pending = Promise.resolve("BLUEPRINT:prefetched");
  const res = await executeCopyBlueprint({
    id: "bp3",
    pendingCodePromise: pending,
    deps: ctx.deps,
  });
  assert.deepEqual(res, { ok: true, code: "BLUEPRINT:prefetched" });
  assert.equal(ctx.getFetchCalls(), 0);
  assert.equal(ctx.getRecordCalls(), 1);
  assert.deepEqual(ctx.written, ["BLUEPRINT:prefetched"]);
});

test("列表卡片与对比视图复制时携带蓝图更新时间版本，换码后不命中旧缓存", () => {
  const card = readFileSync("app/components/BlueprintCard/index.tsx", "utf8");
  const compare = readFileSync(
    "app/components/BlueprintList/BlueprintCompareTable.tsx",
    "utf8"
  );
  const service = readFileSync("app/services/blueprint.server.ts", "utf8");
  assert.match(service, /\bupdatetime:\s*true\b/);
  assert.match(card, /copyBlueprintCode\(\s*id\s*,\s*\{\s*version:/);
  assert.match(
    compare,
    /copyBlueprintCode\(\s*bp\.id\s*,\s*\{\s*version:\s*bp\.updatetime\s*\}\s*\)/
  );
});

test("createKeyedCodeLoader: 切换蓝图后忽略旧预取结果，且不复用旧蓝图的在途请求", async () => {
  let resolveA!: (v: string) => void;
  let resolveB!: (v: string) => void;
  const calls: string[] = [];
  const loaded: Array<{ key: string; code: string }> = [];

  const loader = createKeyedCodeLoader({
    fetcher: (key) => {
      calls.push(key);
      return new Promise<string>((resolve) => {
        if (key === "bpA:1") resolveA = resolve;
        else resolveB = resolve;
      });
    },
    onLoaded: (key, code) => {
      loaded.push({ key, code });
    },
  });

  // 同一蓝图并发调用复用同一个在途 Promise
  loader.setActiveKey("bpA:1");
  const pA1 = loader.load("bpA:1");
  const pA2 = loader.load("bpA:1");
  assert.equal(pA1, pA2);
  assert.deepEqual(calls, ["bpA:1"]);

  // 导航到蓝图 B：不应复用 A 的在途请求，应发起 B 的请求
  loader.setActiveKey("bpB:1");
  const pB = loader.load("bpB:1");
  assert.notEqual(pB, pA1);
  assert.deepEqual(calls, ["bpA:1", "bpB:1"]);

  // A 晚于切换才返回：不得触发 onLoaded 覆盖 B 的状态
  resolveA("BLUEPRINT:A");
  assert.equal(await pA1, "BLUEPRINT:A");
  assert.deepEqual(loaded, []);

  // B 返回：正常触发 onLoaded
  resolveB("BLUEPRINT:B");
  assert.equal(await pB, "BLUEPRINT:B");
  assert.deepEqual(loaded, [{ key: "bpB:1", code: "BLUEPRINT:B" }]);

  // 详情页使用按 key 隔离的加载器保护跨蓝图切换
  const detail = readFileSync("app/routes/$lng.blueprint.$id.tsx", "utf8");
  assert.match(detail, /createKeyedCodeLoader/);
});
