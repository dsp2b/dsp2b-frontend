import test from "node:test";
import assert from "node:assert/strict";
import { Writable } from "node:stream";
import { createElement as h, Suspense } from "react";
import { renderToPipeableStream } from "react-dom/server";
import { SSR_STREAM_OPTIONS } from "./ssr-stream.ts";

function render(node: ReturnType<typeof h>): Promise<string> {
  return new Promise((resolve, reject) => {
    let html = "";
    const out = new Writable({
      write(chunk, _enc, cb) {
        html += chunk;
        cb();
      },
    });
    out.on("finish", () => resolve(html));
    const { pipe } = renderToPipeableStream(node, {
      ...SSR_STREAM_OPTIONS,
      onShellReady: () => pipe(out),
      onError: reject,
    });
  });
}

test("分批渲染的卡片按原顺序直出：不放进隐藏块，分页在全部卡片之后", async () => {
  const batch = (n: number) =>
    h(
      Suspense,
      { key: n, fallback: null },
      h("article", { id: `card-${n}` }, "蓝图".repeat(3000))
    );
  const html = await render(
    h(
      "main",
      null,
      Array.from({ length: 7 }, (_, n) => batch(n)),
      h("nav", { id: "pager" })
    )
  );
  assert.doesNotMatch(html, /<div hidden="" id="S:|<div hidden id="S:/);
  assert.doesNotMatch(html, /<template id="B:/);
  assert.ok(html.indexOf('id="pager"') > html.indexOf('id="card-6"'));
});
