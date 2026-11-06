import { describe, expect, it } from "vitest";
import html from "../index.html?raw";
import config from "../src-tauri/tauri.conf.json?raw";

describe("打包后的 CSP", () => {
  it("index.html 里不能有内联 style 标签：打包时 Tauri 会给它加 nonce，unsafe-inline 失效，CodeMirror 插入的样式全被拦掉", () => {
    expect(JSON.parse(config).app.security.csp).toContain("style-src 'self' 'unsafe-inline'");
    // 去掉注释再看：开发模式不走这条路，只有打包后才看得出来
    expect(html.replace(/<!--[\s\S]*?-->/g, "")).not.toMatch(/<style\b/);
  });
});
