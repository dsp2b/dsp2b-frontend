import { reactRouter } from "@react-router/dev/vite";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [tailwindcss(), reactRouter()],
  resolve: {
    tsconfigPaths: true,
    alias: [
      // `antd/locale/*.js` are CJS (`module.exports = require('../lib/locale/*')`).
      // Vite's SSR module runner treats them as ESM and throws `module is not defined`.
      // Point them at the ESM twins in `antd/es/locale/*` instead.
      {
        find: /^antd\/locale\/(.*)$/,
        replacement: "antd/es/locale/$1",
      },
      // Vite's SSR resolution takes the `node` export condition, which maps
      // `@ant-design/icons` to `index.mjs` → that re-exports its CJS build
      // (`lib/index.js`) and the SSR module runner evals it as ESM
      // (`exports is not defined`). Point at the pure-ESM `./es` export instead.
      {
        find: /^@ant-design\/icons$/,
        replacement: "@ant-design/icons/es",
      },
    ],
  },
  ssr: {
    // CJS-only packages that are force-inlined above: the SSR module runner
    // evaluates inlined code as ESM, so CJS (`require is not defined`) and
    // UMD builds have to be pre-bundled to ESM first. Enabling the experimental
    // SSR dep optimizer is what makes `noExternal` work for those two.
    optimizeDeps: {
      include: ["react-lazy-load-image-component", "xss"],
    },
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
