import React, { useRef } from "react";
import { renderMarkdown } from "~/utils/markdown";
export { markdownViewLinks } from "./links";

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
