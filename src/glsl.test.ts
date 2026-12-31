import { describe, expect, it } from "vitest";
import { FRAGMENT_HEADER, HEADER_LINES, MODEL_MODE, SURFACE_HEADER, buildFragmentSource, entryOf, headerLines, modelOnly, shaderMode } from "./glsl";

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

describe("mainSurface", () => {
  const surface = "void mainSurface(out vec4 c, in vec3 p, in vec3 n, in vec2 uv) { c = vec4(n, 1.0); }";
  const image = "void mainImage(out vec4 c, in vec2 p) { c = vec4(1.0); }";

  it("只定义它：头部多两行，补上模型的入口", () => {
    const mode = shaderMode(surface);
    expect(mode).toEqual({ surface: true, model: true, rival: null });
    expect(headerLines(mode)).toBe(HEADER_LINES + 2);
    const source = buildFragmentSource(surface);
    expect(source.startsWith(FRAGMENT_HEADER + SURFACE_HEADER + surface)).toBe(true);
    expect(source.split("\n")[headerLines(mode)]).toBe(surface);
    expect(source).toContain("mainSurface(color, sm_position, normalize(sm_normal), vUV);");
  });

  it("另有 mainImage 或 main：头部照样多两行，按那个入口画", () => {
    expect(shaderMode(`${image}\n${surface}`)).toEqual({ surface: true, model: false, rival: "mainImage" });
    expect(shaderMode(`void main() {}\n${surface}`)).toEqual({ surface: true, model: false, rival: "main" });
    const source = buildFragmentSource(`${image}\n${surface}`);
    expect(source).toContain("uniform vec3  iCameraPos;");
    expect(source).toContain("mainImage(color, gl_FragCoord.xy);");
    expect(source).not.toContain("mainSurface(color,");
  });

  it("写在注释里、只是名字的一部分都不算：拼出来的代码和原来逐字一样", () => {
    for (const code of [`// mainSurface\n${image}`, `/* ${surface} */${image}`, `float mainSurfaceArea;\n${image}`]) {
      expect(shaderMode(code).surface).toBe(false);
      expect(buildFragmentSource(code)).toBe(`${FRAGMENT_HEADER}${code}${buildFragmentSource(image).slice(FRAGMENT_HEADER.length + image.length)}`);
    }
  });

  it("名字、括号删掉一半：不是模型，但编辑器里仍按模型模式的代码算", () => {
    const half = "void mainSurface";
    expect(shaderMode(half)).toEqual({ surface: true, model: false, rival: null });
    expect(modelOnly(half)).toBe(true);
    expect(modelOnly(`${image}\n${surface}`)).toBe(false);
    expect(modelOnly(image)).toBe(false);
  });

  it("公式视图生成的代码自带 main()：照样用模型的头部，要的输入不多占行数", () => {
    const code = `${surface}\nvoid main() {}\n`;
    const source = buildFragmentSource(code, "opaque", MODEL_MODE);
    expect(source.endsWith(`\n${code}`)).toBe(true);
    expect(source.split("\n").length - code.split("\n").length).toBe(headerLines(MODEL_MODE));
    expect(source).toMatch(/in vec3 sm_normal;.*sm_cell/);
    expect(buildFragmentSource(surface)).not.toContain("sm_cell");
  });

  it("从哪个函数开始看", () => {
    expect([surface, image, `${image}\n${surface}`, "void mainSurface"].map(entryOf)).toEqual(["mainSurface", "mainImage", "mainImage", "mainImage"]);
  });

  it("课程模式不支持：当作没有入口", () => {
    const mode = shaderMode(surface, false);
    expect(mode.surface).toBe(false);
    expect(buildFragmentSource(surface, "opaque", mode)).toBe(FRAGMENT_HEADER + surface);
  });
});
