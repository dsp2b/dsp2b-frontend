import { reactRouter } from "@react-router/dev/vite";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [tailwindcss(), reactRouter()],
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
