import test from "node:test";
import assert from "node:assert/strict";
import { markdownToPlainText } from "./plain-text.ts";

test("空值、空字符串和纯空白返回空字符串", () => {
  assert.equal(markdownToPlainText(null), "");
  assert.equal(markdownToPlainText(undefined), "");
  assert.equal(markdownToPlainText(""), "");
  assert.equal(markdownToPlainText("   \n\t  "), "");
});

test("去除标题、列表、引用和分隔线标记，并合并成单行", () => {
  const md = [
    "# 一级标题",
    "## 二级标题 ##",
    "> 引用内容",
    "- 第一项",
    "* [x] 已完成任务",
    "1. 编号项",
    "---",
    "正文收尾",
  ].join("\n");
  assert.equal(
    markdownToPlainText(md),
    "一级标题 二级标题 引用内容 第一项 已完成任务 编号项 正文收尾"
  );
});

test("链接保留文字，图片整张丢弃（含带链接的图片与引用式定义）", () => {
  const md = [
    "看看 [戴森球百科](https://example.com/wiki_(dsp) \"标题\") 和 [参考][ref]。",
    "![封面截图](https://img.example.com/a.png)",
    "[![徽章](https://img.example.com/b.svg)](https://example.com)",
    "自动链接 <https://dsp2b.com> 也保留。",
    "[ref]: https://example.com/ref \"参考\"",
  ].join("\n");
  assert.equal(
    markdownToPlainText(md),
    "看看 戴森球百科 和 参考。 自动链接 https://dsp2b.com 也保留。"
  );
});

test("去除代码块围栏与行内代码反引号、表格分隔线与竖线、强调和删除线", () => {
  const md = [
    "这是 **加粗**、*斜体*、__下划线__、~~删除~~ 和 `inline_code`。",
    "保留 snake_case_name 里的下划线。",
    "```ts",
    "const x = 1;",
    "```",
    "| 产物 | 产量 |",
    "| --- | :---: |",
    "| 铁块 | 120/分 |",
  ].join("\n");
  assert.equal(
    markdownToPlainText(md),
    "这是 加粗、斜体、下划线、删除 和 inline_code。 保留 snake_case_name 里的下划线。 const x = 1; 产物 产量 铁块 120/分"
  );
});

test("去除 HTML 标签与 script/style/注释，解码常见命名与数字实体", () => {
  const html =
    "<!-- 注释 --><style>.a{color:red}</style><script>alert(1)</script>" +
    "<p>第一段 &amp; <b>重点</b></p><img src=\"x.png\" alt=\"图\" /><br/>" +
    "<div>3 &lt; 5 &nbsp; &#x1F680; &#65; &quot;OK&quot;</div>";
  assert.equal(
    markdownToPlainText(html),
    '第一段 & 重点 3 < 5 🚀 A "OK"'
  );
});

test("超长文本在约 160 字处截断，且不拆断代理对（emoji 等增补平面字符）", () => {
  const plain = "甲".repeat(200);
  const cut = markdownToPlainText(plain);
  assert.ok(cut.length <= 160, `期望长度 <= 160，实际 ${cut.length}`);
  assert.ok(cut.endsWith("…"));
  assert.equal(cut.includes("\n"), false);

  // 让第 159-160 个 UTF-16 码元正好落在一个代理对（🚀 = \uD83D\uDE80）中间
  const withEmojiAtBoundary = "a".repeat(158) + "🚀" + "尾巴";
  const cutEmoji = markdownToPlainText(withEmojiAtBoundary, 160);
  // 不能出现孤立的高代理项（0xD800-0xDBFF）或低代理项（0xDC00-0xDFFF）
  for (let i = 0; i < cutEmoji.length; i++) {
    const code = cutEmoji.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = cutEmoji.charCodeAt(i + 1);
      assert.ok(
        next >= 0xdc00 && next <= 0xdfff,
        `位置 ${i} 出现孤立高代理项`
      );
      i++;
    } else {
      assert.ok(
        code < 0xdc00 || code > 0xdfff,
        `位置 ${i} 出现孤立低代理项`
      );
    }
  }
  assert.ok(cutEmoji.length <= 160);
  assert.ok(cutEmoji.endsWith("…"));
  assert.equal(cutEmoji, "a".repeat(158) + "…");
});

test("转义的反斜杠符号保留原字符且实体解码在去标签之后（不把实体当标签吞掉）", () => {
  assert.equal(markdownToPlainText("a \\* b \\[c\\]"), "a * b [c]");
  assert.equal(
    markdownToPlainText("显示 &lt;img src=x&gt; 字样"),
    "显示 <img src=x> 字样"
  );
});
