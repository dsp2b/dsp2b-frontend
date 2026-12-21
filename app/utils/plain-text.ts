const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ensp: " ",
  emsp: " ",
  thinsp: " ",
  copy: "©",
  reg: "®",
  trade: "™",
  hellip: "…",
  mdash: "—",
  ndash: "–",
  middot: "·",
  bull: "•",
  times: "×",
  divide: "÷",
  plusmn: "±",
  laquo: "«",
  raquo: "»",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
};

function decodeHtmlEntities(text: string): string {
  return text.replace(
    /&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z][a-zA-Z0-9]+);/g,
    (match, body: string) => {
      if (body.startsWith("#x") || body.startsWith("#X")) {
        const cp = Number.parseInt(body.slice(2), 16);
        if (
          Number.isFinite(cp) &&
          cp >= 0 &&
          cp <= 0x10ffff &&
          (cp < 0xd800 || cp > 0xdfff)
        ) {
          return String.fromCodePoint(cp);
        }
        return match;
      }
      if (body.startsWith("#")) {
        const cp = Number.parseInt(body.slice(1), 10);
        if (
          Number.isFinite(cp) &&
          cp >= 0 &&
          cp <= 0x10ffff &&
          (cp < 0xd800 || cp > 0xdfff)
        ) {
          return String.fromCodePoint(cp);
        }
        return match;
      }
      const mapped = NAMED_ENTITIES[body.toLowerCase()];
      return mapped !== undefined ? mapped : match;
    }
  );
}

/**
 * 去掉带括号配对的 Markdown 内联图片或链接，支持 URL 里含一层括号（如维基百科地址）。
 */
function stripMarkdownImagesAndLinks(text: string): string {
  // 先丢弃图片：![alt](url) 与 ![alt][ref]
  let out = text.replace(
    /!\[[^\]]*\]\((?:[^()\\]|\\.|(?:\([^()]*\)))*\)/g,
    " "
  );
  out = out.replace(/!\[[^\]]*\]\[[^\]]*\]/g, " ");

  // 再处理链接：[text](url) 与 [text][ref] -> 保留 text
  out = out.replace(
    /\[([^\]]*)\]\((?:[^()\\]|\\.|(?:\([^()]*\)))*\)/g,
    "$1"
  );
  out = out.replace(/\[([^\]]*)\]\[[^\]]*\]/g, "$1");
  return out;
}

/**
 * 在 maxLength 个 UTF-16 码元内截断，不拆断代理对，末尾附省略号。
 */
function truncateSafely(text: string, maxLength: number): string {
  if (maxLength <= 0) return "";
  if (text.length <= maxLength) return text;
  if (maxLength === 1) return "…";

  let cut = maxLength - 1;
  // 若切点前一个码元是高代理项，回退一位避免留下孤立半个字符
  const lastCode = text.charCodeAt(cut - 1);
  if (lastCode >= 0xd800 && lastCode <= 0xdbff) {
    cut -= 1;
  }
  return text.slice(0, cut).trimEnd() + "…";
}

/**
 * 将 Markdown / HTML 转为单行纯文本，用于蓝图集列表卡片的两行简介。
 * 结果始终按纯文本展示，不作 HTML 解释。
 */
export function markdownToPlainText(
  input: string | null | undefined,
  maxLength = 160
): string {
  if (!input) return "";

  let s = input.replace(/\r\n?/g, "\n");

  // 1. 去掉 HTML 注释与 script/style 块
  s = s.replace(/<!--[\s\S]*?-->/g, " ");
  s = s.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, " ");

  // 2. 自动链接 <https://...> / <mailto:...> 在去 HTML 标签前先保留地址
  s = s.replace(/<(https?:\/\/[^\s<>]+)>/gi, "$1");
  s = s.replace(/<mailto:([^\s<>]+)>/gi, "$1");

  // 3. 去掉其余 HTML 标签（图片标签也会一起丢弃）
  s = s.replace(/<\/?[a-zA-Z][^>]*>/g, " ");

  // 4. 去掉围栏代码块的起止标记行（保留代码正文）
  s = s.replace(/^[ \t]*(?:```+|~~~+)[^\n]*$/gm, " ");

  // 5. 去掉引用式链接/图片定义行 [id]: url "title"
  s = s.replace(/^[ \t]*\[[^\]]+\]:[ \t]+\S+(?:[ \t]+(?:"[^"]*"|'[^']*'|\([^)]*\)))?[ \t]*$/gm, " ");

  // 6. 去掉图片、保留链接文字（跑两遍处理 [![img](a)](b) 嵌套）
  s = stripMarkdownImagesAndLinks(s);
  s = stripMarkdownImagesAndLinks(s);

  // 7. 去掉行内代码反引号（支持多反引号包裹）
  s = s.replace(/(`+)([\s\S]*?)\1/g, "$2");

  // 8. 逐行处理块级语法：标题、引用、列表、任务项、分隔线、表格分隔行
  s = s
    .split("\n")
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed) return "";
      // 水平分隔线或 Setext 标题下划线
      if (/^([-*_])(?:\s*\1){2,}$/.test(trimmed) || /^=+$/.test(trimmed)) {
        return "";
      }
      // Markdown 表格分隔行（如 | --- | :---: |）
      if (/^\|?[\s:]*-{2,}[\s:]*(?:\|[\s:]*-{2,}[\s:]*)+\|?$/.test(trimmed)) {
        return "";
      }
      let cur = line;
      // 引用前缀
      cur = cur.replace(/^[ \t]*(?:>[ \t]*)+/, "");
      // ATX 标题
      cur = cur.replace(/^[ \t]*#{1,6}[ \t]+/, "");
      cur = cur.replace(/[ \t]+#+[ \t]*$/, "");
      // 任务列表与普通无序/有序列表
      cur = cur.replace(/^[ \t]*[-*+][ \t]+\[[ xX]\][ \t]+/, "");
      cur = cur.replace(/^[ \t]*[-*+][ \t]+/, "");
      cur = cur.replace(/^[ \t]*\d+[.)][ \t]+/, "");
      // 表格竖线替换为空格
      if (cur.includes("|")) {
        cur = cur.replace(/\|/g, " ");
      }
      return cur;
    })
    .join(" ");

  // 9. 去掉强调与删除线标记，同时保留标识符内部的下划线（如 snake_case_name）
  s = s.replace(/~~([^~]+)~~/g, "$1");
  s = s.replace(/\*\*\*([^*]+)\*\*\*/g, "$1");
  s = s.replace(/\*\*([^*]+)\*\*/g, "$1");
  s = s.replace(/\*([^*\n]+)\*/g, "$1");
  s = s.replace(/(^|[^\w])___([^_]+)___(?=$|[^\w])/g, "$1$2");
  s = s.replace(/(^|[^\w])__([^_]+)__(?=$|[^\w])/g, "$1$2");
  s = s.replace(/(^|[^\w])_([^_\n]+)_(?=$|[^\w])/g, "$1$2");

  // 10. 还原反斜杠转义字符
  s = s.replace(/\\([\\`*_{}[\]()#+\-.!~|>])/g, "$1");

  // 11. 解码 HTML 实体（放在去标签之后，避免 &lt;img&gt; 被误删）
  s = decodeHtmlEntities(s);

  // 12. 合并空白为单行并截断
  s = s.replace(/[\s\u00a0]+/g, " ").trim();
  return truncateSafely(s, maxLength);
}
