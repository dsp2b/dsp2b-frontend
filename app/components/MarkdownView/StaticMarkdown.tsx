import type React from "react";

/**
 * 渲染服务端已生成的安全 HTML（不把 marked 与 xss 打进客户端包）。
 */
export const StaticMarkdown: React.FC<{ id?: string; html: string }> = ({
  html,
}) => {
  return (
    <div
      className="viewer markdown-body"
      data-prismjs-copy="copy"
      data-prismjs-copy-error="error"
      data-prismjs-copy-success="success"
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
};
