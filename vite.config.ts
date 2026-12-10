import { reactRouter } from "@react-router/dev/vite";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [reactRouter()],
  resolve: {
    tsconfigPaths: true,
  },
  ssr: {
    noExternal: [
      "react-lazy-load-image-component",
      "xss",
      "antd",
      /^@ant-design\//,
      /^rc-/,
      /^@rc-component\//,
      /^@emotion\//,
      /^@babel\/runtime\//,
    ],
  },
});
