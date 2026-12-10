import test from "node:test";
import assert from "node:assert/strict";
import { renderMarkdown } from "./markdown.ts";

test("renderMarkdown 保持外链、相对路径、锚点与 XSS 过滤行为", () => {
  const md = [
    '[ext](https://dsp2b.com "DSP2B")',
    "[rel](blueprint/123)",
    "[dot](./tools)",
    "[hash](#section)",
    "<script>alert(1)</script>",
  ].join("\n");
  const html = renderMarkdown(md);
  assert.match(html, /href="https:\/\/dsp2b\.com" title="DSP2B">ext<\/a>/);
  assert.match(html, /href="\/blueprint\/123">rel<\/a>/);
  assert.match(html, /href="\/tools">dot<\/a>/);
  assert.match(html, /href="#section">hash<\/a>/);
  assert.doesNotMatch(html, /<script>/);
});

test("renderMarkdown 为 video 标签补齐 controls 属性", () => {
  const html = renderMarkdown('<video src="https://example.com/a.mp4"></video>');
  assert.match(html, /<video[^>]*controls/);
});
