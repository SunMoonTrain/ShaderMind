import { describe, expect, it } from "vitest";
import { FRAGMENT_HEADER, buildFragmentSource } from "./glsl";

describe("拼完整的片段着色器", () => {
  const user = "void mainImage(out vec4 fragColor, in vec2 fragCoord) { fragColor = vec4(1.0, 0.0, 0.0, 0.5); }";

  it("默认把 mainImage 写出的 alpha 固定成 1，和 Shadertoy 一样", () => {
    const source = buildFragmentSource(user);
    expect(source.startsWith(FRAGMENT_HEADER)).toBe(true);
    expect(source).toContain("fragColor = vec4(color.rgb, 1.0);");
  });

  it("课程里保留透明度的节：判定时原样保留 alpha，预览铺在棋盘格上", () => {
    expect(buildFragmentSource(user, "keep")).toContain("fragColor = color;");
    const checker = buildFragmentSource(user, "checker");
    expect(checker).toContain("floor(gl_FragCoord.xy / 8.0)");
    expect(checker).toContain("mix(board, clamp(color.rgb, 0.0, 1.0), clamp(color.a, 0.0, 1.0))");
  });

  it("自己写 main() 的不加入口，alpha 怎么处理由代码自己定", () => {
    const own = "void main() { fragColor = vec4(1.0); }";
    expect(buildFragmentSource(own, "checker")).toBe(FRAGMENT_HEADER + own);
  });
});
