import { reactRouter } from "@react-router/dev/vite";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [tailwindcss(), reactRouter()],
  resolve: {
    tsconfigPaths: true,
  },
  ssr: {
    // xss 是纯 CJS 包，SSR 模块执行器按 ESM 求值，需预打包为 ESM 并内联
    optimizeDeps: {
      include: ["xss"],
    },
    noExternal: ["xss"],
  },
});
