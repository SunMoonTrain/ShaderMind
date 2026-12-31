import { describe, expect, it } from "vitest";
import { MODEL_MODE, headerLines } from "../glsl";
import { buildVertexSource } from "./vertex";

const SURFACE = "void mainSurface(out vec4 c, in vec3 p, in vec3 n, in vec2 uv) {\n  if (p.x > 0.0) { discard; }\n  c = texture(iChannel0, uv, -1.0);\n}\n";
const VERTEX = "void mainVertex(inout vec3 p, inout vec3 n, in vec2 uv) { p += n * bump(p); }\n";
const HELPER = "float bump(vec3 p) { if (p.x > 9.0) discard; return fwidth(p.x) + gl_FragCoord.x + texture(iChannel0, p.xy, -1.0).x; }\n";

describe("mainVertex 的顶点着色器", () => {
  it("没写、写在注释里都用公用的那份", () => {
    expect(buildVertexSource(SURFACE)).toBeNull();
    expect(buildVertexSource(`// ${VERTEX}${SURFACE}`)).toBeNull();
    expect(buildVertexSource(`float mainVertexCount;\n${SURFACE}`)).toBeNull();
  });

  it("行号和片段着色器一样：用户代码的第一行在头部后面", () => {
    const source = buildVertexSource(`#version 300 es\n/* 两\n行 */\n${HELPER}${VERTEX}${SURFACE}`)!;
    const lines = source.split("\n");
    expect(lines[headerLines(MODEL_MODE) + 3]).toContain("float bump(vec3 p)");
    expect(source.match(/#version/g)).toHaveLength(1);
  });

  it("去掉片段着色器的入口（公式视图生成的 main 也是），换掉顶点着色器里没有的名字", () => {
    const source = buildVertexSource(`${HELPER}${VERTEX}${SURFACE}void main() { fragColor = vec4(1.0); }\n`)!;
    expect(source).not.toMatch(/mainSurface|discard|fwidth|gl_FragCoord|\btexture\(/);
    expect(source).toContain("sm_texture(iChannel0, p.xy, -1.0)");
    expect(source.match(/void main\(/g)).toHaveLength(1);
    expect(source).toContain("sm_zero(p.x) + sm_fragCoord.x");
    expect(source).toContain("mainVertex(position, normal, sm_inUV);");
  });
});
