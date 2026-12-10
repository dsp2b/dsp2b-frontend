import React, { useRef } from "react";
import type { LinksFunction } from "react-router";
import githubCss from "~/styles/github-markdown-css.css?url";
import { renderMarkdown } from "~/utils/markdown";

export const markdownViewLinks: LinksFunction = () => [
  { rel: "stylesheet", href: githubCss },
];

const MarkdownView: React.FC<{ id: string; content: string }> = ({
  content,
}) => {
  const ref = useRef<HTMLDivElement>(null);
  return (
    <div
      className="viewer markdown-body"
      data-prismjs-copy="copy"
      data-prismjs-copy-error="error"
      data-prismjs-copy-success="success"
      dangerouslySetInnerHTML={{
        __html: renderMarkdown(content),
      }}
      ref={ref}
    ></div>
  );
};

export default MarkdownView;
