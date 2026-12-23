import { reactRouter } from "@react-router/dev/vite";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig, loadEnv } from "vite";

export default defineConfig(({ mode }) => {
  // 缩略图由 Go 服务提供：线上由网关把 /api 转过去，本地开发时转到 RPC_URL 所在的服务
  const rpcUrl = loadEnv(mode, process.cwd(), "").RPC_URL;
  return {
    server: { proxy: rpcUrl ? { "/api": new URL(rpcUrl).origin } : undefined },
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
  };
});
