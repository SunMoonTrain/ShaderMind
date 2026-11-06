import { defineConfig } from "vite";

// Tauri 在开发时会连接固定端口，所以这里用 strictPort。
export default defineConfig({
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    watch: { ignored: ["**/src-tauri/**"] },
  },
  envPrefix: ["VITE_", "TAURI_"],
  // 公式视图的依赖是动态加载的：不提前打包的话，开发时第一次打开开关，Vite 发现新依赖会把页面整个刷新一次
  optimizeDeps: { include: ["katex", "@shaderfrog/glsl-parser"] },
  build: {
    target: "esnext",
    minify: "esbuild",
    sourcemap: false,
    // 桌面应用从本地加载，单个 ~500KB 的包不影响启动，不必拆分
    chunkSizeWarningLimit: 800,
    // KaTeX 的字体不内联成 data: 地址：CSP 的 font-src 只放行 'self'，内联的会被拦掉（有一个字体小于默认的 4 KB 门槛）
    assetsInlineLimit: (file) => (/KaTeX_.*\.(woff2?|ttf)$/.test(file) ? false : undefined),
  },
});
