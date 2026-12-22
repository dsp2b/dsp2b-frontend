import type { LinksFunction } from "react-router";
import githubCss from "~/styles/github-markdown-css.css?url";

export const markdownViewLinks: LinksFunction = () => [
  { rel: "stylesheet", href: githubCss },
];
