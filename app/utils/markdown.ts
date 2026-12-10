import { marked, type Tokens } from "marked";
import xss, { type IWhiteList } from "xss";

class MarkdownRenderer extends marked.Renderer {
  override link({ href, title, tokens }: Tokens.Link): string {
    const text = this.parser.parseInline(tokens);
    let normalizedHref = href || "";
    if (
      !(
        normalizedHref.startsWith("http://") ||
        normalizedHref.startsWith("https://")
      )
    ) {
      if (normalizedHref.startsWith(".")) {
        normalizedHref = normalizedHref.substring(1);
      } else if (
        normalizedHref.startsWith("/") ||
        normalizedHref.startsWith("#") ||
        normalizedHref.startsWith("?")
      ) {
        // keep as-is
      } else {
        normalizedHref = "/" + normalizedHref;
      }
    }
    return (
      '<a href="' +
      normalizedHref +
      '"' +
      (title ? ' title="' + title + '"' : "") +
      ">" +
      text +
      "</a>"
    );
  }

  override html({ text }: Tokens.HTML | Tokens.Tag): string {
    if (text.startsWith("<video") && !text.includes('controls="controls"')) {
      return text.replace("<video", '<video controls="controls"');
    }
    return text;
  }
}

export function renderMarkdown(content: string): string {
  const html = marked.parse(content, {
    gfm: true,
    renderer: new MarkdownRenderer(),
    breaks: true,
  }) as string;
  const baseWhiteList: IWhiteList = (
    xss as unknown as { getDefaultWhiteList: () => IWhiteList }
  ).getDefaultWhiteList();
  const whiteList: IWhiteList = {
    ...baseWhiteList,
    input: ["type", "checked", "disabled"],
    code: ["class"],
    h1: ["id"],
    h2: ["id"],
    h3: ["id"],
    h4: ["id"],
    h5: ["id"],
    h6: ["id"],
  };
  return xss(html, { whiteList });
}
